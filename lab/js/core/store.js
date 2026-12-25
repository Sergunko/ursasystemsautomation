// Unified Sorter & Singulator Cell Store: Hardware Wiring <-> Ethernet/IP <-> PLC Ladder Scan
import { createDefaultProgram, evalProgram, prescanProgram } from './ladder.js';
import { createDefaultNetwork, evaluateNetwork } from './network.js';
import { createDefaultElectrical, getAnalogLoopMa } from './electrical.js';

export function createDefaultCellProgram() {
  return [
    {
      id: 'rung0',
      comment: 'Safety Relay Aux + Physical NC Stop (XIC) + Drives Healthy -> Permissives_OK',
      nodes: [
        { type: 'XIC', tag: 'Safety_Relay_OK' },
        { type: 'XIC', tag: 'PB_Stop_NC' },
        { type: 'XIO', tag: 'VFD_Faulted' },
        { type: 'OTE', tag: 'Permissives_OK' }
      ]
    },
    {
      id: 'rung1',
      comment: 'Start/Stop Seal-In -> Runs Singulator (VFD_1) and Main Sorter (VFD_2)',
      nodes: [
        { type: 'XIC', tag: 'Permissives_OK' },
        {
          type: 'BRANCH',
          legs: [
            [{ type: 'XIC', tag: 'PB_Start_NO' }],
            [{ type: 'XIC', tag: 'Conv_Run_Cmd' }]
          ]
        },
        { type: 'XIO', tag: 'Jam_Timer.DN' },
        { type: 'OTE', tag: 'Conv_Run_Cmd' }
      ]
    },
    {
      id: 'rung2',
      comment: 'Photoeye PE_01 Jam Detection (4000 ms TON) -> Trips Jam_Timer.DN',
      nodes: [
        { type: 'XIC', tag: 'Conv_Run_Cmd' },
        { type: 'XIC', tag: 'PE_01_Blocked' },
        { type: 'TON', tag: 'Jam_Timer', preset: 4000 }
      ]
    },
    {
      id: 'rung3',
      comment: 'Pop-Up Belt Diverter Trigger (PE_02_Blocked fires Divert_Sol_Cmd for Lane-A parcels) + Box Counter',
      nodes: [
        { type: 'XIC', tag: 'Conv_Run_Cmd' },
        { type: 'XIC', tag: 'PE_02_Blocked' },
        { type: 'OTE', tag: 'Divert_Sol_Cmd' }
      ]
    },
    {
      id: 'rung4',
      comment: 'Parcel Counter at PE_01 (CTU)',
      nodes: [
        { type: 'XIC', tag: 'PE_01_Blocked' },
        { type: 'CTU', tag: 'Box_Counter', preset: 100 }
      ]
    }
  ];
}

export function createSimulationStore() {
  const elec = createDefaultElectrical();
  // Additional physical wiring flags for end-to-end cell commissioning!
  elec.sensors24VWired = true;
  elec.divertSolenoidWired = true;

  return {
    mode: 'RUN', // 'RUN' | 'EDIT'
    rungs: createDefaultCellProgram(),
    powerMap: {},
    plc: {
      bools: {
        Safety_Relay_OK: true,
        PB_Stop_NC: true,
        PB_Start_NO: false,
        PE_01_Blocked: false,
        PE_02_Blocked: false,
        VFD_Faulted: false,
        Permissives_OK: true,
        Conv_Run_Cmd: true,
        Divert_Sol_Cmd: false,
        AI_Underrange: false,
        User_Bit_1: false,
        User_Bit_2: false,
        Tank_Low_LS: true,
        Tank_High_LS: false,
        Pump_Run_Cmd: false,
        Tank_High_Alarm: false,
        Alarm_Active: false,
        Beacon_Light: false,
      },
      reals: { Tank_Level_Pct: 52.0 },
      timers: {
        Jam_Timer: { preset: 4000, acc: 0, en: false, tt: false, dn: false },
        Flash_On_Tmr: { preset: 500, acc: 0, en: false, tt: false, dn: false },
        Flash_Off_Tmr: { preset: 500, acc: 0, en: false, tt: false, dn: false },
      },
      counters: {
        Box_Counter: { preset: 100, acc: 0, cu: false, dn: false, prevIn: false },
      },
    },
    elec,
    net: createDefaultNetwork(),
    vfd: {
      singulatorHz: 35.0,
      singulatorActualHz: 35.0,
      targetHz: 60.0,
      actualHz: 60.0,
      dcBusV: 652.0,
      outputVolts: 480,
      outputAmps: 4.5,
      motorRpm: 1750,
      faulted: false,
      faultCode: 'NONE',
      overloadAccumMs: 0,
      motorRunningSec: 0,
    },
    // Top-Down Linear Sorter & Singulator Cell (normalized 0..1000 logical X coordinates so it NEVER squishes!)
    conv: {
      beltOffset1: 0,
      beltOffset2: 0,
      pe1X: 375,       // Gap / Infeed Photoeye between Singulator & Main Sorter
      pe2X: 675,       // Divert Photoeye right before the Pop-Up Belt Diverter
      divertX: 725,    // Pop-Up Belt Diverter center X
      divertAngle: 0,  // Diverter actuation position: 0 (recessed) .. 34 (fully popped up)
      divertedCount: 0,
      straightCount: 0,
      boxes: [
        { id: 1, x: 70,  y: 0, w: 66, h: 44, laneA: true,  diverting: false, label: 'A-101' },
        { id: 2, x: 245, y: 0, w: 58, h: 40, laneA: false, diverting: false, label: 'B-204' },
        { id: 3, x: 520, y: 0, w: 70, h: 46, laneA: true,  diverting: false, label: 'A-309' },
      ],
      nextBoxId: 4,
    },
    // Pump & Tank level process (second plant scene)
    tank: { levelPct: 52.0, inflowOpen: true, drainOpen: false, impellerAngle: 0 },
    ui: {
      scene: 'sorter', // 'sorter' | 'tank'
      pbStartHoldMs: 0,
      pbStopPressed: false,
      selectedDevice: 'vfd2',
      tickTime: 0,
    },
    mission: {
      activeId: 'free',
      completed: {},
    },
  };
}

export function stepSimulation(sim, dtMs) {
  const dt = Math.min(0.05, dtMs / 1000);
  sim.ui.tickTime += dt;

  // 1. Network Comm Status
  const netStatus = evaluateNetwork(sim.net);

  // 2. Cat-3 Dual-Channel Safety Relay
  const e = sim.elec;
  if (e.sensors24VWired === undefined) e.sensors24VWired = true;
  if (e.divertSolenoidWired === undefined) e.divertSolenoidWired = true;

  const ch1Ok = !e.estopPressed && !e.ch1WireBroken;
  const ch2Ok = !e.estopPressed && !e.ch2WireBroken;
  if (!ch1Ok || !ch2Ok) {
    e.safetyRelayLatched = false;
    if (ch1Ok !== ch2Ok) e.discrepancyFault = true;
  }
  const safetyOk = e.safetyRelayLatched && ch1Ok && ch2Ok;

  // 3. 4-20mA Loop
  const ma = getAnalogLoopMa(e);
  const aiUnderrange = ma < 3.6;

  // 4. Physical Photoeye Detection (only reaches PLC if 24VDC wired AND Remote I/O communicating!)
  let rawPe1 = false;
  let rawPe2 = false;
  for (const b of sim.conv.boxes) {
    // A parcel sliding onto the transfer (y = 0) is still on the deck and can break a beam
    if (!b.diverting || b.y === 0) {
      if (b.x <= sim.conv.pe1X && (b.x + b.w) >= sim.conv.pe1X) rawPe1 = true;
      if (b.x <= sim.conv.pe2X && (b.x + b.w) >= sim.conv.pe2X) rawPe2 = true;
    }
  }
  const rioActive = Boolean(e.sensors24VWired && netStatus.rioCommOk);

  // Tank level physics (pump needs its run command, a closed safety relay and 480V)
  const tank = sim.tank;
  if (tank.inflowOpen) tank.levelPct += 9.0 * dt;
  if (tank.drainOpen) tank.levelPct -= 6.0 * dt;
  if (sim.plc.bools.Pump_Run_Cmd && safetyOk && e.mainDisconnectClosed) {
    tank.levelPct -= 16.0 * dt;
    tank.impellerAngle += 9 * dt;
  }
  tank.levelPct = Math.max(0, Math.min(100, tank.levelPct));

  // 5. Update PLC Input Table
  sim.plc.bools.Tank_Low_LS = tank.levelPct >= 20.0;
  sim.plc.bools.Tank_High_LS = tank.levelPct >= 80.0;
  if (!sim.plc.reals) sim.plc.reals = {};
  sim.plc.reals.Tank_Level_Pct = Math.round(tank.levelPct * 10) / 10;
  if (sim.ui.pbStartHoldMs > 0) {
    sim.ui.pbStartHoldMs = Math.max(0, sim.ui.pbStartHoldMs - dtMs);
  }
  sim.plc.bools.Safety_Relay_OK = safetyOk;
  sim.plc.bools.PB_Start_NO = sim.ui.pbStartHoldMs > 0;
  sim.plc.bools.PB_Stop_NC = !sim.ui.pbStopPressed;
  sim.plc.bools.PE_01_Blocked = rioActive ? rawPe1 : false;
  sim.plc.bools.PE_02_Blocked = rioActive ? rawPe2 : false;
  sim.plc.bools.VFD_Faulted = sim.vfd.faulted || !netStatus.vfd2CommOk || !netStatus.vfd1CommOk;
  sim.plc.bools.AI_Underrange = aiUnderrange;

  // 6. Execute PLC Scan (10ms)
  if (sim.mode === 'RUN') {
    sim.powerMap = evalProgram(sim.rungs, sim.plc, dtMs);
  }

  // 7. VFD_1 (Singulator) & VFD_2 (Main Sorter) Physics
  const v = sim.vfd;
  const prevHz = v.actualHz;

  if (e.mainDisconnectClosed && !e.vfdIgbtFried) {
    const deceling = (prevHz - v.actualHz) > 0.25 && safetyOk;
    const goalBus = deceling ? 736 : 652 + Math.sin(sim.ui.tickTime * 5) * 2.0;
    v.dcBusV += (goalBus - v.dcBusV) * Math.min(1, dt * 6);
  } else {
    v.dcBusV = Math.max(0, v.dcBusV - 290 * dt);
  }

  const baseDriveReady = e.mainDisconnectClosed && !e.vfdIgbtFried && safetyOk && !v.faulted && sim.plc.bools.Conv_Run_Cmd;
  const vfd1Run = Boolean(baseDriveReady && netStatus.vfd1CommOk);
  const vfd2Run = Boolean(baseDriveReady && netStatus.vfd2CommOk);

  const ramp = safetyOk ? 44 : 110;
  const g1 = vfd1Run ? v.singulatorHz : 0;
  if (v.singulatorActualHz < g1) v.singulatorActualHz = Math.min(g1, v.singulatorActualHz + ramp * dt);
  else if (v.singulatorActualHz > g1) v.singulatorActualHz = Math.max(g1, v.singulatorActualHz - ramp * dt);

  const g2 = vfd2Run ? v.targetHz : 0;
  if (v.actualHz < g2) v.actualHz = Math.min(g2, v.actualHz + ramp * dt);
  else if (v.actualHz > g2) v.actualHz = Math.max(g2, v.actualHz - ramp * dt);

  v.outputVolts = (e.mainDisconnectClosed && !e.vfdIgbtFried) ? Math.round((v.actualHz / 60) * 480) : 0;

  const hasMotor2Path = e.localDisconnectClosed && e.motorLeadsConnectedToVfd && e.mainDisconnectClosed && !e.vfdIgbtFried;
  const motor1Turning = v.singulatorActualHz > 0.5 && e.mainDisconnectClosed;
  const motorTurning = v.actualHz > 0.5 && hasMotor2Path && !e.brakeLocked;

  if (v.actualHz > 0.3 && e.mainDisconnectClosed && !e.vfdIgbtFried) {
    if (!hasMotor2Path) {
      v.outputAmps = 0.0;
      v.motorRpm = 0;
    } else if (e.brakeLocked) {
      v.outputAmps = 19.2 + Math.sin(sim.ui.tickTime * 24) * 0.4;
      v.motorRpm = 0;
      v.overloadAccumMs += dtMs;
      if (v.overloadAccumMs >= 4500 && !v.faulted) {
        v.faulted = true;
        v.faultCode = 'OL-07';
      }
    } else {
      v.outputAmps = 1.5 + (v.actualHz / 60) * 3.1 + Math.sin(sim.ui.tickTime * 7) * 0.05;
      v.motorRpm = Math.round((v.actualHz / 60) * 1750);
    }
  } else {
    v.outputAmps = 0.0;
    v.motorRpm = 0;
  }

  if (motorTurning) v.motorRunningSec += dt;
  else v.motorRunningSec = 0;

  // 8. Pop-Up Belt Diverter (actuated when PLC Divert_Sol_Cmd=1 AND solenoid wired AND RIO online AND safetyOk)
  const divertActive = Boolean(safetyOk && rioActive && e.divertSolenoidWired && sim.plc.bools.Divert_Sol_Cmd);
  const goalAng = divertActive ? 34 : 0;
  sim.conv.divertAngle += (goalAng - sim.conv.divertAngle) * Math.min(1, dt * 14);

  // 9. Top-Down Singulator (x < 355) & Main Sorter (x >= 355) Parcel Kinematics (in 0..1000 logical space)
  const speed1 = (motor1Turning && !e.boxJammedOnPe) ? (v.singulatorActualHz / 60) * 125 : 0; // slower singulating belt!
  const speed2 = (motorTurning && !e.boxJammedOnPe) ? (v.actualHz / 60) * 205 : 0;          // faster main sorter pulls gap!

  sim.conv.beltOffset1 = (sim.conv.beltOffset1 + speed1 * dt) % 26;
  sim.conv.beltOffset2 = (sim.conv.beltOffset2 + speed2 * dt) % 26;

  // Move the leading parcels first so followers queue against up-to-date positions
  const leadersFirst = [...sim.conv.boxes].sort((p, q) => q.x - p.x);
  for (const b of leadersFirst) {
    if (b.held) continue; // operator is physically holding / dragging this parcel

    if (e.boxJammedOnPe && b === sim.conv.boxes[0]) {
      b.x = sim.conv.pe1X - b.w * 0.5;
      b.y = 0;
      b.diverting = false;
      continue;
    }

    if (b.diverting) {
      // 90-degree pop-up transfer: square up on Spur A, then lift straight UP
      const targetX = 742 - b.w * 0.5;
      const step = Math.max(speed2, 200) * dt;
      if (Math.abs(targetX - b.x) > step) {
        b.x += Math.sign(targetX - b.x) * step;
      } else {
        b.x = targetX;
        b.y -= 180 * dt;
      }
      if (b.y < -118) {
        sim.conv.divertedCount += 1;
        respawnBox(sim, b);
      }
      continue;
    }

    const spd = (b.x + b.w * 0.5 < 355) ? speed1 : speed2;
    let nextX = b.x + spd * dt;

    // Accumulation: hold an 8px gap behind any parcel ahead on the straight belt
    for (const other of sim.conv.boxes) {
      if (other !== b && !other.diverting && other.x > b.x) {
        nextX = Math.min(nextX, other.x - b.w - 8);
      }
    }
    b.x = Math.max(b.x, nextX); // an already-overlapping parcel waits, never jumps backward

    // Trigger divert into Takeaway Chute if the diverter is up as parcel reaches divert zone!
    if (sim.conv.divertAngle > 16 && b.x + b.w >= sim.conv.divertX - 18 && b.x + b.w * 0.5 <= 748) {
      b.diverting = true;
    } else if (b.x > 985) {
      sim.conv.straightCount += 1;
      respawnBox(sim, b);
    }
  }

  return { netStatus, ch1Ok, ch2Ok, safetyOk, ma, motor1Turning, motorTurning, rioActive, divertActive };
}

export const MAX_PARCELS = 8;

export function spawnParcel(sim) {
  const boxes = sim.conv.boxes;
  if (boxes.length >= MAX_PARCELS) return null;

  const w = 58 + Math.floor(Math.random() * 13);
  const h = 40 + Math.floor(Math.random() * 7);
  // Drop at the infeed, or just behind whatever is already occupying it
  const minX = Math.min(...boxes.filter(o => !o.diverting).map(o => o.x));
  const id = sim.conv.nextBoxId;
  const laneA = id % 2 === 1;
  const parcel = {
    id,
    x: Math.min(24, minX - w - 8),
    y: 0,
    w,
    h,
    held: false,
    diverting: false,
    laneA,
    label: (laneA ? 'A-' : 'B-') + (100 + (id % 899)),
  };
  boxes.push(parcel);
  sim.conv.nextBoxId += 1;
  return parcel;
}

function respawnBox(sim, b) {
  // Spawn cleanly behind leftmost parcel on bulk infeed so parcels don't overlap
  const minX = Math.min(40, ...sim.conv.boxes.filter(x => x !== b && !x.diverting).map(x => x.x));
  b.x = Math.min(-75, minX - 115);
  b.y = 0;
  b.diverting = false;
  b.laneA = (sim.conv.nextBoxId % 2 === 1);
  b.label = (b.laneA ? 'A-' : 'B-') + (100 + (sim.conv.nextBoxId % 899));
  sim.conv.nextBoxId += 1;
}

export function setPlcMode(sim, newMode) {
  if (newMode === 'RUN' && sim.mode !== 'RUN') {
    prescanProgram(sim.rungs, sim.plc);
  }
  sim.mode = newMode;
}
