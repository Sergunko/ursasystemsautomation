import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulationStore, stepSimulation, wiringSafeToTouch, hasActiveForces } from '../lab/js/core/store.js';
import { buildCrossReference, evalProgram, prescanProgram, getNumericTag } from '../lab/js/core/ladder.js';
import { evaluateNetwork, runPing, assignBootpIp } from '../lab/js/core/network.js';
import { probeTestPoint } from '../lab/js/core/electrical.js';
import { MISSIONS } from '../lab/js/missions/missions.js';
import { encodeShareState, decodeShareState, applyShareState } from '../lab/js/core/share.js';

function getMission(id) {
  return MISSIONS.find(m => m.id === id);
}

test('Ladder cross-reference detects duplicate OTE double-coil and mixed OTE+OTL', () => {
  const rungs = [
    { id: 'r0', nodes: [{ type: 'XIC', tag: 'A' }, { type: 'OTE', tag: 'Motor_Out' }] },
    { id: 'r1', nodes: [{ type: 'XIC', tag: 'B' }, { type: 'OTE', tag: 'Motor_Out' }] },
    { id: 'r2', nodes: [{ type: 'XIC', tag: 'C' }, { type: 'OTL', tag: 'Alarm_Bit' }] },
    { id: 'r3', nodes: [{ type: 'XIC', tag: 'D' }, { type: 'OTE', tag: 'Alarm_Bit' }] },
  ];
  const xref = buildCrossReference(rungs);
  assert.equal(xref.Motor_Out.hasDoubleCoil, true);
  assert.equal(xref.Motor_Out.hasMixedLatch, false);
  assert.equal(xref.Alarm_Bit.hasDoubleCoil, false);
  assert.equal(xref.Alarm_Bit.hasMixedLatch, true);
});

test('ONS passes power for exactly one scan per rising edge and prescan clears it', () => {
  const rungs = [{ id: 'r0', nodes: [{ type: 'XIC', tag: 'In' }, { type: 'ONS', tag: 'ONS_1' }, { type: 'OTE', tag: 'Pulse' }] }];
  const st = { bools: { In: true }, timers: {}, counters: {} };
  evalProgram(rungs, st, 10);
  assert.equal(st.bools.Pulse, true);
  evalProgram(rungs, st, 10);
  assert.equal(st.bools.Pulse, false);
  st.bools.In = false;
  evalProgram(rungs, st, 10);
  st.bools.In = true;
  evalProgram(rungs, st, 10);
  assert.equal(st.bools.Pulse, true);
  prescanProgram(rungs, st);
  assert.deepEqual(st.onsBits, {});
});

test('Comparisons evaluate REAL tags, timer/counter members and literals, and are cross-referenced', () => {
  const st = {
    bools: {},
    reals: { Tank_Level_Pct: 80 },
    timers: { Jam_Timer: { preset: 4000, acc: 1500 } },
    counters: { Box_Counter: { preset: 100, acc: 7 } },
  };
  assert.equal(getNumericTag(st, 'Jam_Timer.ACC'), 1500);
  assert.equal(getNumericTag(st, 'Box_Counter.PRESET'), 100);
  assert.equal(getNumericTag(st, '12.5'), 12.5);

  const expected = { GRT: false, LES: false, EQU: true, GEQ: true, LEQ: true };
  for (const [type, result] of Object.entries(expected)) {
    const rungs = [{ id: 'r0', nodes: [{ type, tag: 'Tank_Level_Pct', sourceB: 80 }, { type: 'OTE', tag: 'Out' }] }];
    evalProgram(rungs, st, 10);
    assert.equal(st.bools.Out, result, type);
  }

  const xref = buildCrossReference([
    { id: 'r0', nodes: [{ type: 'GRT', tag: 'Box_Counter.ACC', sourceB: 'Jam_Timer.ACC' }, { type: 'ONS', tag: 'ONS_1' }] },
  ]);
  assert.deepEqual(Object.keys(xref).sort(), ['Box_Counter', 'Jam_Timer', 'ONS_1']);
});

test('Exercise 01 (End-to-End Cell Commissioning: Hardware -> EtherNet/IP -> Run)', () => {
  const sim = createSimulationStore();
  const m = getMission('m0_commission');
  m.setup(sim);
  stepSimulation(sim, 20);
  assert.equal(m.grade(sim).passed, false);

  // 1. Wire 24VDC sensors & close Local Motor Disconnect
  sim.elec.sensors24VWired = true;
  sim.elec.localDisconnectClosed = true;
  // 2. Set VFD_2 IP on 192.168.1.x subnet & plug in Remote I/O cable
  sim.net.devices.vfd2.ip = '192.168.1.30';
  sim.net.devices.rio.cableConnected = true;
  // 3. Press PB_START and run > 2s
  sim.ui.pbStartHoldMs = 350;
  for (let i = 0; i < 160; i++) stepSimulation(sim, 20);
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 02 (Seal-In & NC Stop XIC Trap): fails initially, passes when fixed', () => {
  const sim = createSimulationStore();
  const m = getMission('m1_sealin');
  m.setup(sim);
  assert.equal(m.grade(sim).passed, false);

  sim.rungs[0].nodes[1].type = 'XIC';
  sim.rungs[1].nodes[1] = {
    type: 'BRANCH',
    legs: [
      [{ type: 'XIC', tag: 'PB_Start_NO' }],
      [{ type: 'XIC', tag: 'Conv_Run_Cmd' }],
    ],
  };
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 03 (Program Sorter Divert Arm PE_02 -> Divert_Sol_Cmd)', () => {
  const sim = createSimulationStore();
  const m = getMission('m_divert');
  m.setup(sim);
  assert.equal(m.grade(sim).passed, false);

  sim.rungs[3].nodes.push({ type: 'XIC', tag: 'PE_02_Blocked' });
  sim.rungs[3].nodes.push({ type: 'OTE', tag: 'Divert_Sol_Cmd' });

  // Run cell until at least 1 parcel diverts into Chute A
  for (let i = 0; i < 350; i++) stepSimulation(sim, 20);
  assert.ok(sim.conv.divertedCount >= 1);
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 04 (EtherNet/IP Networking): subnet mismatch fails, fix + ping + online passes', () => {
  const sim = createSimulationStore();
  const m = getMission('m2_network');
  m.setup(sim);
  assert.equal(m.grade(sim).passed, false);

  sim.net.laptop.cableConnected = true;
  sim.net.laptop.ip = '192.168.1.99';
  const ping = runPing(sim.net, '192.168.1.10');
  assert.equal(ping.ok, true);
  sim.net.onlineToPlc = true;
  assert.equal(m.grade(sim).passed, true);

  // BootP assignment test on VFD_2
  sim.net.devices.vfd2.bootpEnabled = true;
  assert.equal(evaluateNetwork(sim.net).vfd2CommOk, false);
  assert.equal(assignBootpIp(sim.net, 'vfd2', '192.168.1.30', true).ok, true);
  assert.equal(evaluateNetwork(sim.net).vfd2CommOk, true);
});

test('Exercise 05 (VFD 60Hz Open Disconnect): clamp 0A -> stop VFD -> close disc -> run passes', () => {
  const sim = createSimulationStore();
  const m = getMission('m3_vfd60hz');
  m.setup(sim);
  stepSimulation(sim, 20);
  assert.equal(m.grade(sim).passed, false);

  sim.elec.activeTool = 'CLAMP';
  probeTestPoint(sim, 'VFD_OUT_T1T2');
  assert.equal(sim.elec.audit.clampedZeroAmps, true);

  sim.ui.pbStopPressed = true;
  for (let i = 0; i < 150; i++) stepSimulation(sim, 20);
  sim.ui.pbStopPressed = false;
  assert.equal(sim.vfd.actualHz, 0);

  sim.elec.localDisconnectClosed = true;
  sim.ui.pbStartHoldMs = 300;
  for (let i = 0; i < 160; i++) stepSimulation(sim, 20);
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 06 (Dual-Channel E-Stop Discrepancy): probe CH1+CH2 -> repair -> reset -> start passes', () => {
  const sim = createSimulationStore();
  const m = getMission('m4_discrepancy');
  m.setup(sim);
  stepSimulation(sim, 20);
  assert.equal(m.grade(sim).passed, false);

  sim.elec.activeTool = 'MULTIMETER';
  probeTestPoint(sim, 'ESTOP_CH1');
  probeTestPoint(sim, 'ESTOP_CH2');
  sim.elec.ch1WireBroken = false;
  sim.elec.safetyRelayLatched = true;
  sim.elec.discrepancyFault = false;
  sim.ui.pbStartHoldMs = 300;
  for (let i = 0; i < 100; i++) stepSimulation(sim, 20);
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 07 (4s TON Jam Stop): fails without TON, passes when built properly', () => {
  const sim = createSimulationStore();
  const m = getMission('m5_jamtimer');
  m.setup(sim);
  assert.equal(m.grade(sim).passed, false);

  sim.rungs[2].nodes.push({ type: 'XIC', tag: 'PE_01_Blocked' });
  sim.rungs[2].nodes.push({ type: 'TON', tag: 'Jam_Timer', preset: 4000 });
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 08 (Safe Motor IR Test): connected VFD fries IGBTs; full LOTO + Live-Dead-Live + Isolate passes', () => {
  const simBad = createSimulationStore();
  const m = getMission('m6_irtest');
  m.setup(simBad);
  simBad.elec.mainDisconnectClosed = false;
  simBad.elec.activeTool = 'IR_TESTER';
  probeTestPoint(simBad, 'MOTOR_BOX_T1T2');
  assert.equal(simBad.elec.vfdIgbtFried, true);
  assert.equal(m.grade(simBad).passed, false);

  const simOk = createSimulationStore();
  m.setup(simOk);
  simOk.elec.mainDisconnectClosed = false;
  simOk.elec.lotoApplied = true;
  for (let i = 0; i < 180; i++) stepSimulation(simOk, 20);

  simOk.elec.activeTool = 'MULTIMETER';
  probeTestPoint(simOk, 'PROVING_UNIT');
  probeTestPoint(simOk, 'MAIN_480V');
  probeTestPoint(simOk, 'DC_BUS');
  probeTestPoint(simOk, 'PROVING_UNIT');

  simOk.elec.motorLeadsConnectedToVfd = false;
  simOk.elec.activeTool = 'IR_TESTER';
  probeTestPoint(simOk, 'MOTOR_BOX_T1T2');
  assert.equal(simOk.elec.vfdIgbtFried, false);
  assert.equal(m.grade(simOk).passed, true);
});

test('Exercise 09 (4-20mA Live-Zero Broken Loop): clamp 0mA -> repair wire passes', () => {
  const sim = createSimulationStore();
  const m = getMission('m7_analog420');
  m.setup(sim);
  stepSimulation(sim, 20);
  assert.equal(sim.plc.bools.AI_Underrange, true);
  assert.equal(m.grade(sim).passed, false);

  sim.elec.activeTool = 'CLAMP';
  probeTestPoint(sim, 'ANALOG_LOOP');
  sim.elec.analogWireBroken = false;
  stepSimulation(sim, 20);
  assert.equal(sim.plc.bools.AI_Underrange, false);
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 10 (Pump-Down Tank): fails initially, passes with seal-in + GRT > 85 alarm', () => {
  const sim = createSimulationStore();
  const m = getMission('m8_pumptank');
  m.setup(sim);
  assert.equal(sim.ui.scene, 'tank');
  assert.equal(m.grade(sim).passed, false);

  sim.rungs[0].nodes = [
    {
      type: 'BRANCH',
      legs: [
        [{ type: 'XIC', tag: 'Tank_High_LS' }],
        [{ type: 'XIC', tag: 'Pump_Run_Cmd' }],
      ],
    },
    { type: 'XIC', tag: 'Tank_Low_LS' },
    { type: 'OTE', tag: 'Pump_Run_Cmd' },
  ];
  sim.rungs[1].nodes.push({ type: 'OTE', tag: 'Tank_High_Alarm' });
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 11 (Two-Timer Flasher): fails initially, passes with 500 ms TON pair (DN or TT output)', () => {
  const sim = createSimulationStore();
  const m = getMission('m9_flasher');
  m.setup(sim);
  assert.equal(m.grade(sim).passed, false);

  sim.rungs[0].nodes.push({ type: 'XIO', tag: 'Flash_Off_Tmr.DN' });
  sim.rungs[0].nodes.push({ type: 'TON', tag: 'Flash_On_Tmr', preset: 500 });
  sim.rungs[1].nodes.push({ type: 'XIC', tag: 'Flash_On_Tmr.DN' });
  sim.rungs[1].nodes.push({ type: 'TON', tag: 'Flash_Off_Tmr', preset: 500 });
  sim.rungs[2].nodes.unshift({ type: 'XIC', tag: 'Flash_On_Tmr.DN' });
  assert.equal(m.grade(sim).passed, true);

  sim.rungs[2].nodes[0].tag = 'Flash_On_Tmr.TT';
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 12 (Dumper Interlock): requires reset guards and all four permissives in series', () => {
  const sim = createSimulationStore();
  const m = getMission('m10_safety_dumper');
  m.setup(sim);
  stepSimulation(sim, 20);
  assert.equal(m.grade(sim).passed, false);

  sim.dumper.pullCordTripped = false;
  sim.dumper.gateClosed = true;
  sim.elec.safetyRelayLatched = true;
  stepSimulation(sim, 20);
  assert.equal(m.grade(sim).passed, false); // starter rung ignores gate, cart and button

  sim.rungs[0].nodes = [
    { type: 'XIC', tag: 'Safety_Relay_OK' },
    { type: 'XIC', tag: 'Gate_Closed_OK' },
    { type: 'XIC', tag: 'Cart_In_Place_PE' },
    { type: 'XIC', tag: 'Raise_Dumper_PB' },
    { type: 'OTE', tag: 'Dumper_Raise_Cmd' },
  ];
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 13 (Brake-Motor Wiring): live work fails; LOTO + brake + phase swap passes', () => {
  const m = getMission('m11_motor_wiring');
  const simBad = createSimulationStore();
  m.setup(simBad);
  simBad.wiring.liveWorkViolation = true;
  assert.equal(m.grade(simBad).passed, false);
  assert.match(m.grade(simBad).hint, /SAFETY VIOLATION/);

  const sim = createSimulationStore();
  m.setup(sim);
  assert.equal(m.grade(sim).passed, false);

  sim.wiring.knifeSwitchClosed = false;
  sim.wiring.lotoLocked = true;
  for (let i = 0; i < 180; i++) stepSimulation(sim, 20);
  assert.equal(wiringSafeToTouch(sim), true);

  sim.wiring.motorWired = true;
  sim.wiring.brakeWired = true;
  sim.wiring.phasesSwapped = true;
  sim.wiring.lotoLocked = false;
  sim.wiring.knifeSwitchClosed = true;
  stepSimulation(sim, 20);
  assert.equal(m.grade(sim).passed, false); // not started yet

  sim.ui.pbStartHoldMs = 300;
  let out;
  for (let i = 0; i < 100; i++) out = stepSimulation(sim, 20);
  assert.equal(out.brakeReleased, true);
  assert.equal(sim.wiring.rotationDir, 1);
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 14 (Sorter Shift Quest): all three faults repaired and two parcels sorted passes', () => {
  const sim = createSimulationStore();
  const m = getMission('m12_sorter_quest');
  m.setup(sim);
  assert.equal(m.grade(sim).passed, false);

  sim.quest.lane1Fault = false;
  sim.quest.singulatorFault = false;
  assert.match(m.grade(sim).hint, /NO-READ/);
  sim.quest.scannerFault = false;
  assert.equal(m.grade(sim).passed, false); // nothing sorted yet

  for (let i = 0; i < 600; i++) stepSimulation(sim, 20);
  assert.ok(sim.quest.sortedL1 + sim.quest.sortedL2 >= 2);
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 15 (CRAH N+1 Failover): fails initially, passes with standby branch + high-temp alarm', () => {
  const sim = createSimulationStore();
  const m = getMission('m13_crah_failover');
  m.setup(sim);
  assert.equal(sim.ui.scene, 'datacenter');
  assert.equal(m.grade(sim).passed, false);

  sim.rungs[0].nodes.unshift({ type: 'XIO', tag: 'CRAH_1_Fault' });
  sim.rungs[1].nodes = [
    {
      type: 'BRANCH',
      legs: [
        [{ type: 'XIC', tag: 'CRAH_1_Fault' }],
        [{ type: 'XIO', tag: 'CRAH_1_Airflow_OK' }],
      ],
    },
    { type: 'OTE', tag: 'CRAH_2_Run_Cmd' },
  ];
  sim.rungs[2].nodes = [
    { type: 'GRT', tag: 'Supply_Temp_F', sourceB: 80 },
    { type: 'OTE', tag: 'DC_High_Temp_Alarm' },
  ];
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 16 (Cooling Tower): fails initially, passes with basin and fan hysteresis', () => {
  const sim = createSimulationStore();
  const m = getMission('m14_cooling_tower');
  m.setup(sim);
  assert.equal(sim.ui.scene, 'datacenter');
  assert.equal(m.grade(sim).passed, false);

  sim.rungs[0].nodes = [
    {
      type: 'BRANCH',
      legs: [
        [{ type: 'XIO', tag: 'Basin_Low_LS' }],
        [{ type: 'XIC', tag: 'Tower_Makeup_Valve' }],
      ],
    },
    { type: 'XIO', tag: 'Basin_High_LS' },
    { type: 'OTE', tag: 'Tower_Makeup_Valve' },
  ];
  sim.rungs[1].nodes = [
    {
      type: 'BRANCH',
      legs: [
        [{ type: 'GRT', tag: 'Condenser_Temp_F', sourceB: 85 }],
        [{ type: 'XIC', tag: 'Tower_Fan_High_Cmd' }, { type: 'GEQ', tag: 'Condenser_Temp_F', sourceB: 80 }],
      ],
    },
    { type: 'OTE', tag: 'Tower_Fan_High_Cmd' },
  ];
  assert.equal(m.grade(sim).passed, true);
});

test('Exercise 17 (Reject Pulse Stretcher + Batch Counter): fails initially, passes with TOF or OTL/TON/OTU, and physically ejects bad parts', () => {
  const sim = createSimulationStore();
  const m = getMission('m15_mfg_reject');
  m.setup(sim);
  assert.equal(sim.ui.scene, 'manufacturing');
  assert.equal(m.grade(sim).passed, false);

  // Unstretched direct OTE fails to eject bad parts in live belt physics
  sim.rungs[0].nodes.push({ type: 'OTE', tag: 'Conv_Run_Cmd' });
  for (let i = 0; i < 650; i++) stepSimulation(sim, 20);
  assert.equal(sim.mfg.badRejected, 0);
  assert.ok(sim.mfg.badEscaped >= 1);

  // 500 ms TOF solution both passes grader AND physically ejects bad parts into Reject Bin
  m.setup(sim);
  sim.rungs[0].nodes.push({ type: 'OTE', tag: 'Conv_Run_Cmd' });
  sim.rungs[1].nodes.push({ type: 'TOF', tag: 'Reject_Hold_Tmr', preset: 500 });
  sim.rungs[2].nodes.push({ type: 'CTU', tag: 'Part_Counter', preset: 5 });
  sim.rungs[3].nodes = [
    { type: 'XIC', tag: 'Reject_Hold_Tmr.DN' },
    { type: 'OTE', tag: 'Reject_Sol_Cmd' },
  ];
  assert.equal(m.grade(sim).passed, true);
  for (let i = 0; i < 650; i++) stepSimulation(sim, 20);
  assert.ok(sim.mfg.badRejected >= 1);
  assert.equal(sim.mfg.badEscaped, 0);
  assert.ok(sim.mfg.goodShipped >= 2);

  // Latch / timer / unlatch solution also passes grader AND physically ejects bad parts
  m.setup(sim);
  sim.rungs[0].nodes.push({ type: 'OTE', tag: 'Conv_Run_Cmd' });
  sim.rungs[1].nodes = [{ type: 'XIC', tag: 'Part_Bad_Flag' }, { type: 'OTL', tag: 'Reject_Sol_Cmd' }];
  sim.rungs[2].nodes.push({ type: 'CTU', tag: 'Part_Counter', preset: 5 });
  sim.rungs[3].nodes = [{ type: 'XIC', tag: 'Reject_Sol_Cmd' }, { type: 'TON', tag: 'Reject_Hold_Tmr', preset: 500 }];
  sim.rungs.push({ id: 'rung4', nodes: [{ type: 'XIC', tag: 'Reject_Hold_Tmr.DN' }, { type: 'OTU', tag: 'Reject_Sol_Cmd' }] });
  assert.equal(m.grade(sim).passed, true);
  for (let i = 0; i < 650; i++) stepSimulation(sim, 20);
  assert.ok(sim.mfg.badRejected >= 1);
  assert.equal(sim.mfg.badEscaped, 0);
});

test('OFFLINE/EDIT drops non-retentive outputs & Scan Debugger pause/single-step', () => {
  const sim = createSimulationStore();
  stepSimulation(sim, 20);
  assert.equal(sim.plc.bools.Conv_Run_Cmd, true);
  sim.mode = 'EDIT';
  stepSimulation(sim, 20);
  assert.equal(sim.plc.bools.Conv_Run_Cmd, false);

  sim.mode = 'RUN';
  sim.debug.paused = true;
  const frozen = sim.debug.scanCount;
  for (let i = 0; i < 5; i++) stepSimulation(sim, 20);
  assert.equal(sim.debug.scanCount, frozen);

  sim.debug.singleStepPending = true;
  stepSimulation(sim, 20);
  stepSimulation(sim, 20);
  assert.equal(sim.debug.scanCount, frozen + 1);
  assert.equal(sim.debug.singleStepPending, false);
});

test('Shareable URL state round-trip encodes and restores rungs, scene, VFD speed, and network IPs', () => {
  const src = createSimulationStore();
  src.ui.scene = 'tank';
  src.vfd.targetHz = 42.5;
  src.rungs[0].comment = 'Level ≥ 85 % → alarm';
  src.rungs.push({ id: 'rungX', nodes: [{ type: 'GRT', tag: 'Tank_Level_Pct', sourceB: 85 }, { type: 'OTE', tag: 'My_Flag' }] });
  src.plc.bools.My_Flag = true;
  src.net.devices.vfd2.ip = '192.168.1.77';
  src.net.devices.rio.cableConnected = false;
  src.net.laptop.mask = '255.255.0.0';

  const encoded = encodeShareState(src);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/);
  const decoded = decodeShareState(encoded);
  assert.ok(decoded);
  assert.equal(decoded.exerciseId, 'free');
  assert.deepEqual(decoded.customTags, { My_Flag: true });

  const dst = createSimulationStore();
  applyShareState(dst, decoded);
  assert.equal(dst.ui.scene, 'tank');
  assert.equal(dst.vfd.targetHz, 42.5);
  assert.deepEqual(dst.rungs, src.rungs);
  assert.equal(dst.plc.bools.My_Flag, true);
  assert.equal(dst.net.devices.vfd2.ip, '192.168.1.77');
  assert.equal(dst.net.devices.rio.cableConnected, false);
  assert.equal(dst.net.laptop.mask, '255.255.0.0');
});

test('decodeShareState safely rejects malformed or hostile payloads', () => {
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const valid = JSON.parse(Buffer.from(encodeShareState(createSimulationStore()), 'base64url').toString());
  assert.ok(decodeShareState(encode(valid)));

  for (const bad of [undefined, null, 42, '', '!!!', 'bm90IGpzb24', 'A'.repeat(24001)]) {
    assert.equal(decodeShareState(bad), null);
  }

  const withNode = node => ({ ...valid, r: [{ id: 'r0', nodes: [node] }] });
  const hostile = [
    null,
    { ...valid, v: 2 },
    { ...valid, ex: '<script>' },
    { ...valid, sc: 'admin' },
    { ...valid, hz: '60' },
    { ...valid, r: {} },
    { ...valid, r: [{ id: 'r0' }] },
    withNode({ type: 'EVAL', tag: 'A' }),
    withNode({ type: 'XIC', tag: '<img src=x onerror=alert(1)>' }),
    withNode({ type: 'XIC', tag: '__proto__' }),
    withNode({ type: 'TON', tag: 'T1', preset: '<b>' }),
    withNode({ type: 'GRT', tag: 'A', sourceB: '<b>' }),
    withNode({ type: 'BRANCH', legs: [[{ type: 'XIC', tag: 'a b' }]] }),
    { ...valid, net: { ...valid.net, plc: ['<b>', '255.255.255.0', 1] } },
    { ...valid, net: { ...valid.net, vfd2: undefined } },
    { ...valid, tags: { constructor: 1 } },
  ];
  for (const payload of hostile) {
    assert.equal(decodeShareState(encode(payload)), null, JSON.stringify(payload)?.slice(0, 120));
  }
});

test('I/O Force Table overrides inputs/outputs and toggles hasActiveForces', () => {
  const sim = createSimulationStore();
  assert.equal(hasActiveForces(sim), false);

  sim.plc.forces.PE_01_Blocked = true;
  sim.plc.forces.Divert_Sol_Cmd = true;
  assert.equal(hasActiveForces(sim), true);
  stepSimulation(sim, 20);
  assert.equal(sim.plc.bools.PE_01_Blocked, true);
  assert.equal(sim.plc.bools.Divert_Sol_Cmd, true);

  delete sim.plc.forces.PE_01_Blocked;
  delete sim.plc.forces.Divert_Sol_Cmd;
  assert.equal(hasActiveForces(sim), false);
  stepSimulation(sim, 20);
  assert.equal(sim.plc.bools.PE_01_Blocked, false);
  assert.equal(sim.plc.bools.Divert_Sol_Cmd, false);
});
