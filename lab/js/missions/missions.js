// 17 Progressive Interconnected Controls Exercises (Hardware -> Ethernet/IP -> PLC Ladder)
import {
  createStarterBrokenSealInProgram,
  cloneRungs,
  evalProgram,
  prescanProgram,
} from '../core/ladder.js';
import { createDefaultCellProgram, createSimulationStore, stepSimulation } from '../core/store.js';
import { createDefaultElectrical, getAnalogLoopMa } from '../core/electrical.js';
import { createDefaultNetwork, evaluateNetwork } from '../core/network.js';

function resetCellClean(sim) {
  sim.rungs = createDefaultCellProgram();
  sim.elec = createDefaultElectrical();
  sim.elec.sensors24VWired = true;
  sim.elec.divertSolenoidWired = true;
  sim.net = createDefaultNetwork();
  sim.vfd.faulted = false;
  sim.vfd.faultCode = 'NONE';
  sim.vfd.overloadAccumMs = 0;
  sim.vfd.motorRunningSec = 0;
  sim.conv.divertedCount = 0;
  sim.conv.straightCount = 0;
  sim.plc.bools.Conv_Run_Cmd = true;
  sim.plc.bools.Divert_Sol_Cmd = false;
  sim.mode = 'RUN';
  sim.plc.forces = {};
  if (sim.debug) {
    sim.debug.paused = false;
    sim.debug.singleStepPending = false;
  }
  if (sim.trend) sim.trend.samples.length = 0;
  sim.ui.scene = 'sorter';
  sim.tank = { levelPct: 52.0, inflowOpen: true, drainOpen: false, impellerAngle: 0 };
  sim.plc.bools.Pump_Run_Cmd = false;
  sim.plc.bools.Tank_High_Alarm = false;
  sim.plc.bools.Alarm_Active = false;
  sim.plc.bools.Beacon_Light = false;
  sim.plc.timers.Flash_On_Tmr = { preset: 500, acc: 0, en: false, tt: false, dn: false };
  sim.plc.timers.Flash_Off_Tmr = { preset: 500, acc: 0, en: false, tt: false, dn: false };
  const fresh = createSimulationStore();
  sim.dumper = fresh.dumper;
  sim.wiring = fresh.wiring;
  sim.quest = fresh.quest;
  for (const tag of ['Gate_Closed_OK', 'PullCord_OK', 'Cart_In_Place_PE', 'Raise_Dumper_PB', 'Dumper_Raise_Cmd']) {
    sim.plc.bools[tag] = fresh.plc.bools[tag];
  }
  // Data center + manufacturing
  sim.datacenter = fresh.datacenter;
  sim.mfg = fresh.mfg;
  for (const tag of [
    'CRAH_1_Airflow_OK', 'CRAH_1_Fault', 'CRAH_1_Run_Cmd', 'CRAH_2_Run_Cmd', 'DC_High_Temp_Alarm',
    'Basin_Low_LS', 'Basin_High_LS', 'Tower_Makeup_Valve', 'Tower_Fan_High_Cmd',
    'Part_Present_PE', 'Part_Bad_Flag', 'Part_Good_Pulse', 'Reject_Sol_Cmd', 'Batch_Done_Lamp',
  ]) {
    sim.plc.bools[tag] = fresh.plc.bools[tag];
  }
  // Assign in place so live read-only reals mapped by the ladder editor survive a reset
  Object.assign(sim.plc.reals, fresh.plc.reals);
  sim.plc.timers.Reject_Hold_Tmr = fresh.plc.timers.Reject_Hold_Tmr;
  sim.plc.timers.Airflow_Fail_Tmr = fresh.plc.timers.Airflow_Fail_Tmr;
  delete sim.plc.counters.Part_Counter;
}

export const MISSIONS = [
  {
    id: 'free',
    num: '00',
    title: 'Sandbox — Top-Down Singulator & Sorter Cell',
    stage: 'SANDBOX',
    brief: 'Full interconnected cell running: Bulk Infeed -> Singulator (VFD_1) -> PE_01 -> Main Sorter (VFD_2) -> PE_02 & Pop-Up Belt Diverter. Click any device on the drawing or edit rungs below.',
    setup(sim) {
      resetCellClean(sim);
    },
    grade() {
      return { passed: false, hint: 'Free Sandbox Mode — select Exercise 01–17 in the top bar to test a commissioning or troubleshooting scenario.' };
    },
  },
  {
    id: 'm0_commission',
    num: '01',
    title: 'Commission New Cell (Hardware -> IP -> Run)',
    stage: 'END-TO-END',
    brief: 'New sorter install! 1) In Hardware & Wiring: wire 24VDC Field Sensors & close Local Motor Disconnect. 2) In Network: set UrsaDrive VFD_2 IP to 192.168.1.30 and plug in Remote I/O cable. 3) Press PB_START and run for 2s!',
    setup(sim) {
      resetCellClean(sim);
      sim.elec.sensors24VWired = false;
      sim.elec.localDisconnectClosed = false;
      sim.net.devices.vfd2.ip = '192.168.50.30';
      sim.net.devices.rio.cableConnected = false;
      sim.plc.bools.Conv_Run_Cmd = false;
      sim.vfd.actualHz = 0;
      sim.vfd.singulatorActualHz = 0;
    },
    grade(sim) {
      const netSt = evaluateNetwork(sim.net);
      if (!sim.elec.sensors24VWired) return { passed: false, hint: 'Hardware tab: Land the 24VDC Field Sensors power wire first.' };
      if (!sim.elec.localDisconnectClosed) return { passed: false, hint: 'Hardware tab: Close the Local Motor Disconnect for VFD_2.' };
      if (!netSt.vfd2CommOk) return { passed: false, hint: 'Network tab: Set UrsaDrive VFD_2 IP onto the 192.168.1.x subnet (e.g. 192.168.1.30).' };
      if (!netSt.rioCommOk) return { passed: false, hint: 'Network tab: Plug in the Remote I/O Block Ethernet cable so PE_01 & PE_02 communicate.' };
      if (sim.vfd.motorRunningSec < 1.8) return { passed: false, hint: 'Hardware & Ethernet/IP are green! Press PB_START and let the sorter run for 2 seconds.' };
      return { passed: true, hint: 'EXERCISE 01 PASSED! Hardware wired, EtherNet/IP nodes communicating, and sorter cell commissioned.' };
    },
  },
  {
    id: 'm1_sealin',
    num: '02',
    title: 'Fix NC Stop Trap & Drag-Drop Seal-In Branch',
    stage: 'LADDER LOGIC',
    brief: 'Rung 0 has XIO on physical NC PB_Stop_NC, and Rung 1 has no seal-in! Switch PLC to OFFLINE EDIT, flip PB_Stop_NC to XIC, drag or wrap a Parallel Branch with XIC Conv_Run_Cmd around PB_Start_NO, switch to ONLINE RUN, and Verify.',
    setup(sim) {
      resetCellClean(sim);
      sim.rungs = createStarterBrokenSealInProgram();
      sim.plc.bools.Conv_Run_Cmd = false;
      sim.vfd.actualHz = 0;
    },
    grade(sim) {
      if (sim.mode !== 'RUN') return { passed: false, hint: 'Switch the PLC back to ONLINE / RUN mode before verifying!' };
      const rungs = cloneRungs(sim.rungs);
      const st = {
        bools: { Safety_Relay_OK: true, PB_Stop_NC: true, PB_Start_NO: false, VFD_Faulted: false, Permissives_OK: false, Conv_Run_Cmd: false },
        timers: {}, counters: {},
      };
      prescanProgram(rungs, st);
      evalProgram(rungs, st, 20);
      if (st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Conveyor started on its own without pressing PB_Start_NO!' };
      st.bools.PB_Start_NO = true;
      evalProgram(rungs, st, 20);
      if (!st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Pressing PB_Start_NO did not energize Conv_Run_Cmd — change PB_Stop_NC on Rung 0 from XIO to XIC.' };
      st.bools.PB_Start_NO = false;
      evalProgram(rungs, st, 20);
      evalProgram(rungs, st, 20);
      if (!st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Conv_Run_Cmd dropped when PB_Start_NO was released! Add a parallel Branch with XIC Conv_Run_Cmd around PB_Start_NO.' };
      st.bools.PB_Stop_NC = false;
      evalProgram(rungs, st, 20);
      if (st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Opening PB_Stop_NC (0) failed to stop Conv_Run_Cmd!' };
      st.bools.PB_Stop_NC = true;
      evalProgram(rungs, st, 20);
      if (st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Conveyor auto-restarted when Stop was released!' };
      return { passed: true, hint: 'EXERCISE 02 PASSED! NC Stop uses XIC, Start seals in cleanly, and Stop drops out safely.' };
    },
  },
  {
    id: 'm_divert',
    num: '03',
    title: 'Program Pop-Up Belt Diverter (PE_02 -> Divert_Sol_Cmd)',
    stage: 'LADDER LOGIC',
    brief: 'Parcels are all going straight! Switch to OFFLINE EDIT and complete Rung 3 so when Conv_Run_Cmd AND PE_02_Blocked are true, OTE Divert_Sol_Cmd raises the Pop-Up Belt Diverter to send parcels into Takeaway Chute A. Switch to ONLINE RUN and divert 1 parcel!',
    setup(sim) {
      resetCellClean(sim);
      sim.rungs[3] = {
        id: 'rung3',
        comment: 'EXERCISE 03: Drag XIC PE_02_Blocked and OTE Divert_Sol_Cmd onto this rung!',
        nodes: [
          { type: 'XIC', tag: 'Conv_Run_Cmd' }
        ],
      };
      sim.conv.divertedCount = 0;
      sim.plc.bools.Divert_Sol_Cmd = false;
    },
    grade(sim) {
      if (sim.mode !== 'RUN') return { passed: false, hint: 'Switch back to ONLINE / RUN so your divert logic executes!' };
      const rungs = cloneRungs(sim.rungs);
      const st = {
        bools: { Safety_Relay_OK: true, PB_Stop_NC: true, PB_Start_NO: true, PE_01_Blocked: false, PE_02_Blocked: false, VFD_Faulted: false, Permissives_OK: true, Conv_Run_Cmd: true, Divert_Sol_Cmd: false },
        timers: {}, counters: {},
      };
      evalProgram(rungs, st, 20);
      if (st.bools.Divert_Sol_Cmd) return { passed: false, hint: 'Divert_Sol_Cmd is stuck ON even when PE_02_Blocked is 0!' };
      st.bools.PE_02_Blocked = true;
      evalProgram(rungs, st, 20);
      if (!st.bools.Divert_Sol_Cmd) return { passed: false, hint: 'Divert_Sol_Cmd did not turn ON when PE_02_Blocked = 1! Add XIC PE_02_Blocked -> OTE Divert_Sol_Cmd.' };
      if (sim.conv.divertedCount < 1) return { passed: false, hint: 'Logic looks good! Let the running conveyor push at least 1 parcel up into Takeaway Chute A, then click Verify.' };
      return { passed: true, hint: 'EXERCISE 03 PASSED! Divert logic verified and parcels are sorting cleanly into Takeaway Chute A.' };
    },
  },
  {
    id: 'm2_network',
    num: '04',
    title: 'Go Online! Fix Laptop Subnet & Ping PLC',
    stage: 'NETWORK',
    brief: 'Your Engineering Laptop (192.168.50.99) is on the wrong subnet and unplugged! Open Network tab, plug in the Laptop cable, set a unique 192.168.1.x IP, Ping 192.168.1.10, and click Go Online.',
    setup(sim) {
      resetCellClean(sim);
      sim.net.laptop.ip = '192.168.50.99';
      sim.net.laptop.mask = '255.255.255.0';
      sim.net.laptop.cableConnected = false;
      sim.net.onlineToPlc = false;
      sim.net.lastPingSuccessIp = null;
    },
    grade(sim) {
      const st = evaluateNetwork(sim.net);
      if (!sim.net.laptop.cableConnected) return { passed: false, hint: 'Plug in the Engineering Laptop Ethernet cable in the Network tab.' };
      if (st.conflictWith) return { passed: false, hint: `IP Conflict with ${st.conflictWith.toUpperCase()}! Pick a unique 192.168.1.x host address.` };
      if (!st.plcReachable) return { passed: false, hint: 'Laptop IP/Mask must match UrsaPLC subnet (192.168.1.10 / 255.255.255.0).' };
      if (sim.net.lastPingSuccessIp !== sim.net.devices.plc.ip) return { passed: false, hint: 'Run Ping 192.168.1.10 in the Network tab!' };
      if (!sim.net.onlineToPlc) return { passed: false, hint: 'Click "Go Online with PLC" now that Ping replied!' };
      return { passed: true, hint: 'EXERCISE 04 PASSED! Subnet matched, Ping verified, and online session established.' };
    },
  },
  {
    id: 'm3_vfd60hz',
    num: '05',
    title: '60 Hz / 0 RPM — Open Local Motor Disconnect',
    stage: 'TROUBLESHOOTING',
    brief: 'VFD_2 reads 60.0 Hz with NO FAULT, yet Main Sorter belt is stopped! 1) In Hardware & Wiring, select Clamp Meter and probe VFD Out T1-T2 to verify 0.0 A. 2) Press PB_STOP (wait for 0 Hz!) before closing Local Motor Disconnect. 3) Press PB_START and run 2s.',
    setup(sim) {
      resetCellClean(sim);
      sim.elec.localDisconnectClosed = false;
      sim.elec.audit.stoppedDriveBeforeDisconnect = true;
      sim.plc.bools.Conv_Run_Cmd = true;
      sim.vfd.actualHz = 60.0;
      sim.vfd.motorRunningSec = 0;
    },
    grade(sim) {
      if (!sim.elec.audit.clampedZeroAmps) return { passed: false, hint: 'Select Clamp Meter in Hardware & Wiring and probe "VFD Out T1-T2" while at 60 Hz to confirm 0.0 A!' };
      if (!sim.elec.audit.stoppedDriveBeforeDisconnect) return { passed: false, hint: 'SAFETY VIOLATION: Stop the drive (0 Hz) BEFORE switching a VFD output disconnect! Click Reset Exercise and try again.' };
      if (!sim.elec.localDisconnectClosed) return { passed: false, hint: 'Stop VFD to 0 Hz, then close the Local Motor Disconnect.' };
      if (sim.vfd.motorRunningSec < 2.0) return { passed: false, hint: 'Press PB_START and run the sorter belt for 2 seconds.' };
      return { passed: true, hint: 'EXERCISE 05 PASSED! Verified 0.0 A open circuit, stopped VFD safely before closing disconnect, and resumed flow.' };
    },
  },
  {
    id: 'm4_discrepancy',
    num: '06',
    title: 'Dual-Channel E-Stop Discrepancy Fault',
    stage: 'SAFETY',
    brief: 'Cat-3 Safety Relay tripped on CH1/CH2 Discrepancy! 1) Select Multimeter and probe BOTH Safety CH1 and Safety CH2 test points. 2) Click Repair CH1 Wire. 3) Press Safety Reset, then PB_START.',
    setup(sim) {
      resetCellClean(sim);
      sim.elec.ch1WireBroken = true;
      sim.elec.safetyRelayLatched = false;
      sim.elec.discrepancyFault = true;
      sim.plc.bools.Conv_Run_Cmd = false;
      sim.vfd.actualHz = 0;
      sim.vfd.singulatorActualHz = 0;
    },
    grade(sim) {
      if (!sim.elec.audit.probedCh1 || !sim.elec.audit.probedCh2) {
        return { passed: false, hint: 'Select Multimeter and probe BOTH Safety CH1 (S11-12) and Safety CH2 (S21-22) test points!' };
      }
      if (sim.elec.ch1WireBroken) return { passed: false, hint: 'CH1 measured 0.0 VDC! Click "Repair CH1 Wire" in Hardware & Wiring.' };
      if (!sim.elec.safetyRelayLatched) return { passed: false, hint: 'Both channels are 24VDC — press Safety Reset to re-energize K1/K2!' };
      if (sim.vfd.motorRunningSec < 1.0) return { passed: false, hint: 'Safety OK! Press PB_START to run the cell.' };
      return { passed: true, hint: 'EXERCISE 06 PASSED! Probed dual-channel E-Stop, repaired CH1 discrepancy, reset Cat-3 relay, and restarted.' };
    },
  },
  {
    id: 'm5_jamtimer',
    num: '07',
    title: 'Build a 4-Second TON Photoeye Jam Stop',
    stage: 'LADDER LOGIC',
    brief: 'Rung 2 is missing its jam timer! Switch to OFFLINE EDIT, drag XIC PE_01_Blocked and TON Jam_Timer (4000 ms) onto Rung 2 so a 4s blocked photoeye trips Jam_Timer.DN and stops Rung 1. Switch to ONLINE RUN and Verify.',
    setup(sim) {
      resetCellClean(sim);
      sim.rungs[2] = {
        id: 'rung2',
        comment: 'EXERCISE 07: Drag XIC PE_01_Blocked and TON Jam_Timer (4000 ms) onto Rung 2!',
        nodes: [{ type: 'XIC', tag: 'Conv_Run_Cmd' }],
      };
    },
    grade(sim) {
      if (sim.mode !== 'RUN') return { passed: false, hint: 'Switch back to ONLINE / RUN mode before verifying!' };
      const rungs = cloneRungs(sim.rungs);
      const st = {
        bools: { Safety_Relay_OK: true, PB_Stop_NC: true, PB_Start_NO: false, PE_01_Blocked: false, PE_02_Blocked: false, VFD_Faulted: false, Permissives_OK: true, Conv_Run_Cmd: false },
        timers: {}, counters: {},
      };
      prescanProgram(rungs, st);
      st.bools.PB_Start_NO = true; evalProgram(rungs, st, 50);
      st.bools.PB_Start_NO = false; evalProgram(rungs, st, 50);
      if (!st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Conveyor failed to start cleanly before jam test.' };

      st.bools.PE_01_Blocked = true;
      for (let i = 0; i < 38; i++) evalProgram(rungs, st, 100);
      if (!st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Tripped before 3.8s! Set Jam_Timer preset to 4000 ms.' };

      st.bools.PE_01_Blocked = false;
      evalProgram(rungs, st, 100);
      st.bools.PE_01_Blocked = true;
      for (let i = 0; i < 30; i++) evalProgram(rungs, st, 100);
      if (!st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Timer did not reset when PE_01 cleared! Use a non-retentive TON.' };

      for (let i = 0; i < 12; i++) evalProgram(rungs, st, 100);
      if (st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Conveyor did not stop after 4.2s continuous jam on PE_01!' };

      return { passed: true, hint: 'EXERCISE 07 PASSED! 4-second TON Jam_Timer verified cleanly.' };
    },
  },
  {
    id: 'm6_irtest',
    num: '08',
    title: 'Safe Motor Insulation Resistance (IR) Test',
    stage: 'SAFETY + METERS',
    brief: 'Suspected wet motor windings! 1) Stop drive -> Open Main 480V Disconnect -> Apply LOTO Lock. 2) Multimeter Live-Dead-Live: Proving Unit -> Main L1-L2 (0V) & DC Bus (<10V) -> Proving Unit. 3) Unhook Motor Leads from VFD! 4) IR Tester at 500V DC (IEEE 43 for <1,000V motors) on Motor Box. (Abbreviated L1-L2 check here; on real 3Φ gear verify L1-L2, L2-L3, L1-L3 & phase-to-ground.)',
    setup(sim) {
      resetCellClean(sim);
      sim.elec.motorWindingHealthMOhm = 1.8;
      sim.plc.bools.Conv_Run_Cmd = true;
      sim.vfd.actualHz = 60.0;
    },
    grade(sim) {
      const a = sim.elec.audit;
      if (sim.elec.vfdIgbtFried || a.irTriedWhileConnected) {
        return { passed: false, hint: 'FAILED ($5,000 SMOKE TEST): High DC voltage hit the connected VFD IGBTs! Click Reset Exercise and UNHOOK motor leads first.' };
      }
      if (sim.elec.mainDisconnectClosed || !sim.elec.lotoApplied) {
        return { passed: false, hint: 'Step 1: Open Main 480V Disconnect and apply your personal LOTO Lock.' };
      }
      if (!a.probedLiveBefore || !a.verifiedZeroVolts || !a.verifiedBusDischarged || !a.probedLiveAfter) {
        return { passed: false, hint: 'Step 2 (Live-Dead-Live): With Multimeter, probe Proving Unit -> Main L1-L2 (0V) & DC Bus (<10V) -> Proving Unit!' };
      }
      if (sim.elec.motorLeadsConnectedToVfd) {
        return { passed: false, hint: 'Step 3: Click "Unhook Motor Leads from VFD" before running the IR test!' };
      }
      if (!a.irTestedMotorSafe) {
        return { passed: false, hint: 'Step 4: Set IR Tester to 500V DC (IEEE 43 for 480V motors) and test the isolated Motor Box!' };
      }
      return { passed: true, hint: 'EXERCISE 08 PASSED! Full LOTO, Live-Dead-Live, DC Bus discharge, VFD isolation, and caught failing 1.8 MOhm motor!' };
    },
  },
  {
    id: 'm7_analog420',
    num: '09',
    title: '4–20 mA Live-Zero Broken Loop Fault',
    stage: 'METERS',
    brief: 'Process sensor reads UNDERRANGE (AI_Underrange = 1)! 1) Select Clamp Meter and probe the 4-20mA Loop to verify 0.00 mA. 2) Repair the broken 4-20mA wire so healthy live-zero current returns.',
    setup(sim) {
      resetCellClean(sim);
      sim.elec.analogWireBroken = true;
      sim.elec.analogProcessPct = 42.0;
    },
    grade(sim) {
      if (!sim.elec.audit.clampedZeroMa) return { passed: false, hint: 'Select Clamp Meter and click "4-20mA Loop" test point to verify 0.00 mA first.' };
      if (sim.elec.analogWireBroken || getAnalogLoopMa(sim.elec) < 4.0) return { passed: false, hint: 'Click "Repair 4-20mA Wire" in Hardware & Wiring.' };
      return { passed: true, hint: `EXERCISE 09 PASSED! Verified 0.00 mA broken loop and restored ${getAnalogLoopMa(sim.elec).toFixed(2)} mA live signal.` };
    },
  },
  {
    id: 'm8_pumptank',
    num: '10',
    title: 'Auto Pump-Down Tank Control + High-Level Alarm',
    stage: 'PUMP & TANK',
    brief: 'Classic controls interview test! Switch to OFFLINE EDIT and build: 1) Rung 0: Auto pump-down seal-in — start Pump_Run_Cmd when Tank_High_LS (80%) closes, seal in Pump_Run_Cmd, and keep running while Tank_Low_LS (20%) is closed. 2) Rung 1: Use GRT (Tank_Level_Pct > 85) -> OTE Tank_High_Alarm. Switch to ONLINE RUN and Verify!',
    setup(sim) {
      resetCellClean(sim);
      sim.ui.scene = 'tank';
      sim.ui.selectedDevice = 'tank';
      sim.tank.levelPct = 65.0;
      sim.tank.inflowOpen = true;
      sim.rungs = [
        {
          id: 'rung0',
          comment: 'EXERCISE 10: Pump-down seal-in (Tank_High_LS starts, Tank_Low_LS stops) -> Pump_Run_Cmd',
          nodes: [{ type: 'XIC', tag: 'Tank_Low_LS' }],
        },
        {
          id: 'rung1',
          comment: 'EXERCISE 10: High-level alarm above 85% -> Tank_High_Alarm',
          nodes: [{ type: 'GRT', tag: 'Tank_Level_Pct', sourceB: 85 }],
        },
      ];
    },
    grade(sim) {
      if (sim.mode !== 'RUN') return { passed: false, hint: 'Switch back to ONLINE / RUN mode before verifying!' };
      const rungs = cloneRungs(sim.rungs);
      const st = {
        bools: { Tank_Low_LS: true, Tank_High_LS: false, Pump_Run_Cmd: false, Tank_High_Alarm: false },
        reals: { Tank_Level_Pct: 50 },
        timers: {}, counters: {},
      };
      prescanProgram(rungs, st);
      // Two scans per step so outputs settle regardless of rung order
      const scan = (low, high, level) => {
        st.bools.Tank_Low_LS = low;
        st.bools.Tank_High_LS = high;
        st.reals.Tank_Level_Pct = level;
        evalProgram(rungs, st, 20);
        evalProgram(rungs, st, 20);
      };
      scan(true, false, 50);
      if (st.bools.Pump_Run_Cmd) return { passed: false, hint: 'Pump started at 50% — it must wait until Tank_High_LS closes.' };
      if (st.bools.Tank_High_Alarm) return { passed: false, hint: 'Tank_High_Alarm is ON at 50%! Use GRT Tank_Level_Pct > 85.' };
      scan(true, true, 82);
      if (!st.bools.Pump_Run_Cmd) return { passed: false, hint: 'Pump did not start when Tank_High_LS closed. Add XIC Tank_High_LS -> OTE Pump_Run_Cmd on Rung 0.' };
      if (st.bools.Tank_High_Alarm) return { passed: false, hint: 'Alarm tripped at 82% — it should only trip above 85%.' };
      scan(true, false, 55);
      if (!st.bools.Pump_Run_Cmd) return { passed: false, hint: 'Pump dropped out when Tank_High_LS opened! Seal it in with a parallel XIC Pump_Run_Cmd branch.' };
      scan(false, false, 15);
      if (st.bools.Pump_Run_Cmd) return { passed: false, hint: 'Pump kept running below 20%! XIC Tank_Low_LS must be in series to break the seal-in.' };
      scan(true, true, 90);
      if (!st.bools.Tank_High_Alarm) return { passed: false, hint: 'Tank_High_Alarm did not turn ON at 90%. Add OTE Tank_High_Alarm after the GRT on Rung 1.' };
      return { passed: true, hint: 'EXERCISE 10 PASSED! Pump-down hysteresis seal-in and high-level alarm verified.' };
    },
  },
  {
    id: 'm9_flasher',
    num: '11',
    title: 'Two-Timer 1 Hz Flashing Stacklight Beacon',
    stage: 'TIMERS & LOGIC',
    brief: 'Build a classic two-timer flasher! Switch to OFFLINE EDIT: Rung 0: XIC Alarm_Active -> XIO Flash_Off_Tmr.DN -> TON Flash_On_Tmr (500 ms). Rung 1: XIC Flash_On_Tmr.DN -> TON Flash_Off_Tmr (500 ms). Rung 2: XIC Flash_On_Tmr.DN -> OTE Beacon_Light (or XIC Flash_On_Tmr.TT). Switch to ONLINE RUN and Verify!',
    setup(sim) {
      resetCellClean(sim);
      sim.ui.scene = 'tank';
      sim.plc.bools.Alarm_Active = true;
      sim.rungs = [
        {
          id: 'rung0',
          comment: 'EXERCISE 11: ON-time timer (Flash_On_Tmr 500 ms)',
          nodes: [{ type: 'XIC', tag: 'Alarm_Active' }],
        },
        {
          id: 'rung1',
          comment: 'EXERCISE 11: OFF-time timer (Flash_Off_Tmr 500 ms)',
          nodes: [],
        },
        {
          id: 'rung2',
          comment: 'EXERCISE 11: Drive the stacklight beacon',
          nodes: [{ type: 'OTE', tag: 'Beacon_Light' }],
        },
      ];
    },
    grade(sim) {
      if (sim.mode !== 'RUN') return { passed: false, hint: 'Switch back to ONLINE / RUN mode before verifying!' };
      const rungs = cloneRungs(sim.rungs);
      const st = { bools: { Alarm_Active: false, Beacon_Light: false }, timers: {}, counters: {} };
      prescanProgram(rungs, st);
      for (let t = 0; t < 2000; t += 50) {
        evalProgram(rungs, st, 50);
        if (st.bools.Beacon_Light) return { passed: false, hint: 'Beacon_Light is ON with Alarm_Active = 0! Gate the flasher with XIC Alarm_Active.' };
      }
      st.bools.Alarm_Active = true;
      let prev = false;
      let onEdges = 0;
      let offEdges = 0;
      for (let t = 0; t < 2000; t += 50) {
        evalProgram(rungs, st, 50);
        const lit = Boolean(st.bools.Beacon_Light);
        if (lit && !prev) onEdges += 1;
        if (!lit && prev) offEdges += 1;
        prev = lit;
      }
      if (onEdges < 2 || offEdges < 2) {
        return { passed: false, hint: 'Beacon_Light is not blinking at 1 Hz. Check both 500 ms TONs, XIO Flash_Off_Tmr.DN on Rung 0, and the contact driving Beacon_Light.' };
      }
      return { passed: true, hint: 'EXERCISE 11 PASSED! Two-timer flasher is blinking the stacklight beacon.' };
    },
  },
  {
    id: 'm10_safety_dumper',
    num: '12',
    title: 'Bulk Cart Dumper Gate Interlock & Conveyor Pull-Cord',
    stage: 'SAFETY + INTERLOCKS',
    brief: 'Safety interlock fault! 1) Click the tripped Conveyor Pull-Cord to reset its blue latch, close the Safety Gate (magnetic switch), and press Safety Reset. 2) Switch to OFFLINE EDIT and complete Rung 0 so Dumper_Raise_Cmd ONLY energizes when Safety_Relay_OK, Gate_Closed_OK, Cart_In_Place_PE, and Raise_Dumper_PB are all true. Switch to ONLINE RUN and Verify!',
    setup(sim) {
      resetCellClean(sim);
      sim.ui.scene = 'dumper';
      sim.dumper.gateClosed = false;
      sim.dumper.pullCordTripped = true;
      sim.dumper.cartInPlace = true;
      sim.elec.safetyRelayLatched = false;
      sim.rungs = [
        {
          id: 'rung0',
          comment: 'EXERCISE 12: Interlock Dumper_Raise_Cmd behind the safety relay, gate, cart photoeye and raise button',
          nodes: [{ type: 'XIC', tag: 'Safety_Relay_OK' }, { type: 'OTE', tag: 'Dumper_Raise_Cmd' }],
        },
      ];
    },
    grade(sim) {
      if (sim.mode !== 'RUN') return { passed: false, hint: 'Switch back to ONLINE / RUN mode before verifying!' };
      if (sim.dumper.pullCordTripped) return { passed: false, hint: 'Click the tripped Conveyor Pull-Cord to reset its blue latch.' };
      if (!sim.dumper.gateClosed) return { passed: false, hint: 'Close the Safety Gate so the magnetic switch makes.' };
      if (!sim.elec.safetyRelayLatched) return { passed: false, hint: 'Guards are healthy — press Safety Reset to latch the safety relay.' };
      const rungs = cloneRungs(sim.rungs);
      const inputs = ['Safety_Relay_OK', 'Gate_Closed_OK', 'Cart_In_Place_PE', 'Raise_Dumper_PB'];
      const st = { bools: { Dumper_Raise_Cmd: false }, timers: {}, counters: {} };
      prescanProgram(rungs, st);
      // Evaluate with one input open (or none), keeping state so a bad seal-in is caught
      const scan = (openTag) => {
        for (const tag of inputs) st.bools[tag] = tag !== openTag;
        evalProgram(rungs, st, 20);
        evalProgram(rungs, st, 20);
        return Boolean(st.bools.Dumper_Raise_Cmd);
      };
      if (!scan(null)) return { passed: false, hint: 'Dumper_Raise_Cmd stays OFF with all four permissives true. Put XIC contacts in series ahead of OTE Dumper_Raise_Cmd.' };
      for (const tag of ['Gate_Closed_OK', 'Safety_Relay_OK', 'Cart_In_Place_PE', 'Raise_Dumper_PB']) {
        if (scan(tag)) return { passed: false, hint: `UNSAFE: Dumper_Raise_Cmd stays ON with ${tag} = 0! Add XIC ${tag} in series on Rung 0.` };
        scan(null);
      }
      return { passed: true, hint: 'EXERCISE 12 PASSED! Pull-cord and gate reset, and the dumper only raises with every interlock made.' };
    },
  },
  {
    id: 'm11_motor_wiring',
    num: '13',
    title: '3-Phase VFD, Fail-Safe Brake Wiring & Phase Reversal',
    stage: 'WIRING + LOTO',
    brief: 'Commission a brake-motor safely! 1) Open 480V Knife Switch, apply LOTO Lock, and wait for DC Bus < 10V. 2) Land Motor Leads T1-T3 and wire the Fail-Safe Brake Coil (0V = Locked, Powered = Released). 3) Motor is wired reversed — click SWAP T1 <-> T2 while locked out! 4) Remove LOTO, close Knife Switch, press PB_START, and verify FORWARD (CW) rotation!',
    setup(sim) {
      resetCellClean(sim);
      sim.ui.scene = 'wiring';
      sim.wiring.knifeSwitchClosed = true;
      sim.wiring.lotoLocked = false;
      sim.wiring.lineWired = true;
      sim.wiring.motorWired = false;
      sim.wiring.brakeWired = false;
      sim.wiring.baseReversed = true;
      sim.wiring.phasesSwapped = false;
      sim.wiring.rotationDir = -1;
      sim.wiring.liveWorkViolation = false;
      sim.plc.bools.Conv_Run_Cmd = false;
      sim.vfd.actualHz = 0;
    },
    grade(sim) {
      const w = sim.wiring;
      if (w.liveWorkViolation) {
        return { passed: false, hint: 'SAFETY VIOLATION: Never touch 480V motor/brake wires without Knife Switch OPEN + LOTO + DC Bus < 10V! Click Reset and try again.' };
      }
      if (!w.motorWired) return { passed: false, hint: 'Lock out first, then land Motor Leads T1-T3.' };
      if (!w.brakeWired) return { passed: false, hint: 'Wire the Fail-Safe Brake Coil — unpowered, the spring brake stays locked.' };
      if (!w.phasesSwapped || w.rotationDir !== 1) return { passed: false, hint: 'Motor runs REVERSE (CCW). Lock out and click SWAP T1 <-> T2.' };
      if (!w.knifeSwitchClosed || w.lotoLocked) return { passed: false, hint: 'Remove your LOTO Lock and close the 480V Knife Switch.' };
      if (!(sim.vfd.actualHz > 10)) return { passed: false, hint: 'Press PB_START and let the motor run FORWARD (CW) above 10 Hz.' };
      return { passed: true, hint: 'EXERCISE 13 PASSED! Motor and brake leads landed, phase rotation corrected, and running FORWARD with the brake released.' };
    },
  },
  {
    id: 'm12_sorter_quest',
    num: '14',
    title: 'Mini Barcode Sorter Shift Quest (No-Read, Multi-Read, Fail-to-Divert)',
    stage: 'SHIFT QUEST',
    brief: 'Shift trouble! Parcels are pouring into JACKPOT / PROBLEM SOLVE! Read the live Sorter Event Log at the bottom of the canvas, then click each faulty subsystem on the drawing to diagnose and repair all 3 defects: 1) Lane 1 FAIL-TO-DIVERT, 2) Singulator MULTI-READ gap fault, and 3) Scanner Tunnel NO-READ dirty lens. Watch ATL & DAL sort cleanly, then Verify!',
    setup(sim) {
      resetCellClean(sim);
      sim.ui.scene = 'quest';
      sim.quest.lane1Fault = true;
      sim.quest.singulatorFault = true;
      sim.quest.scannerFault = true;
      sim.quest.sortedL1 = 0;
      sim.quest.sortedL2 = 0;
      sim.quest.jackpotCount = 0;
    },
    grade(sim) {
      const q = sim.quest;
      if (q.lane1Fault) return { passed: false, hint: 'Log shows FAIL-TO-DIVERT at Lane 1: click the Lane 1 Pop-Up diverter and repair its mechanism.' };
      if (q.singulatorFault) return { passed: false, hint: 'Log shows MULTI-READ (zero gap): click the Singulator and restore its speed ratio.' };
      if (q.scannerFault) return { passed: false, hint: 'Log shows NO-READ: click the Scanner Tunnel and clean the dirty lens.' };
      if (q.sortedL1 + q.sortedL2 < 2) return { passed: false, hint: 'All faults repaired! Watch at least 2 parcels sort into Lanes 1 & 2, then Verify.' };
      return { passed: true, hint: 'EXERCISE 14 PASSED! All three defects repaired and parcels are sorting cleanly to ATL and DAL.' };
    },
  },
  {
    id: 'm13_crah_failover',
    num: '15',
    title: 'CRAH N+1 Lead/Standby Airflow Failover & High-Temp Alarm',
    stage: 'DATA CENTER BMS',
    brief: 'Data Hall cooling! (Ladder concept practice — real BMS often uses DDC/Function Blocks over BACnet.) Switch to OFFLINE EDIT: 1) Rung 0: Keep Lead CRAH_1_Run_Cmd ON when not faulted (XIO CRAH_1_Fault). 2) Rung 1: Auto-start Standby CRAH_2_Run_Cmd when CRAH_1_Fault is 1 OR CRAH_1_Airflow_OK is 0 (parallel branch). 3) Rung 2: GRT Supply_Temp_F > 80 -> OTE DC_High_Temp_Alarm. Switch to ONLINE RUN and Verify!',
    setup(sim) {
      resetCellClean(sim);
      sim.ui.scene = 'datacenter';
      sim.rungs = [
        {
          id: 'rung0',
          comment: 'EXERCISE 15: Lead unit runs while healthy -> CRAH_1_Run_Cmd',
          nodes: [{ type: 'OTE', tag: 'CRAH_1_Run_Cmd' }],
        },
        {
          id: 'rung1',
          comment: 'EXERCISE 15: Standby starts on lead fault OR lost airflow -> CRAH_2_Run_Cmd',
          nodes: [{ type: 'XIC', tag: 'CRAH_1_Fault' }],
        },
        {
          id: 'rung2',
          comment: 'EXERCISE 15: Supply air above 80 F -> DC_High_Temp_Alarm',
          nodes: [],
        },
      ];
    },
    grade(sim) {
      if (sim.mode !== 'RUN') return { passed: false, hint: 'Switch back to ONLINE / RUN mode before verifying!' };
      const rungs = cloneRungs(sim.rungs);
      const st = {
        bools: { CRAH_1_Fault: false, CRAH_1_Airflow_OK: true, CRAH_1_Run_Cmd: false, CRAH_2_Run_Cmd: false, DC_High_Temp_Alarm: false },
        reals: { Supply_Temp_F: 70 },
        timers: {}, counters: {},
      };
      prescanProgram(rungs, st);
      // Two scans per step so outputs settle regardless of rung order
      const scan = (fault, airflowOk, tempF) => {
        st.bools.CRAH_1_Fault = fault;
        st.bools.CRAH_1_Airflow_OK = airflowOk;
        st.reals.Supply_Temp_F = tempF;
        evalProgram(rungs, st, 20);
        evalProgram(rungs, st, 20);
      };
      scan(false, true, 70);
      if (!st.bools.CRAH_1_Run_Cmd) return { passed: false, hint: 'Lead CRAH_1_Run_Cmd is OFF while healthy. Rung 0: XIO CRAH_1_Fault -> OTE CRAH_1_Run_Cmd.' };
      if (st.bools.CRAH_2_Run_Cmd) return { passed: false, hint: 'Standby CRAH_2 runs while the lead is healthy.' };
      if (st.bools.DC_High_Temp_Alarm) return { passed: false, hint: 'DC_High_Temp_Alarm is ON at 70 F! Use GRT Supply_Temp_F > 80.' };
      scan(true, true, 70);
      if (st.bools.CRAH_1_Run_Cmd) return { passed: false, hint: 'CRAH_1_Run_Cmd stays ON while faulted. Add XIO CRAH_1_Fault on Rung 0.' };
      if (!st.bools.CRAH_2_Run_Cmd) return { passed: false, hint: 'Standby did not start on CRAH_1_Fault = 1.' };
      scan(false, false, 70);
      if (!st.bools.CRAH_2_Run_Cmd) return { passed: false, hint: 'Standby did not start when CRAH_1_Airflow_OK = 0. Add a parallel branch with XIO CRAH_1_Airflow_OK.' };
      scan(false, true, 70);
      if (st.bools.CRAH_2_Run_Cmd) return { passed: false, hint: 'Standby stayed ON after the lead recovered — drive CRAH_2_Run_Cmd with a non-latching OTE.' };
      scan(false, true, 84);
      if (!st.bools.DC_High_Temp_Alarm) return { passed: false, hint: 'No alarm at 84 F. Rung 2: GRT Supply_Temp_F > 80 -> OTE DC_High_Temp_Alarm.' };
      scan(false, true, 70);
      if (st.bools.DC_High_Temp_Alarm) return { passed: false, hint: 'Alarm did not clear when supply air returned to 70 F.' };
      return { passed: true, hint: 'EXERCISE 15 PASSED! Standby CRAH picks up on fault or lost airflow, and the high-temp alarm tracks supply air.' };
    },
  },
  {
    id: 'm14_cooling_tower',
    num: '16',
    title: 'Cooling Tower Basin Make-Up & Condenser Fan Hysteresis',
    stage: 'DATA CENTER BMS',
    brief: 'Evaporative cooling tower! Switch to OFFLINE EDIT: 1) Rung 0: Basin fill hysteresis — open Tower_Makeup_Valve when Basin_Low_LS is 0 (XIO), seal in Tower_Makeup_Valve, and stop when Basin_High_LS reaches 1 (XIO). 2) Rung 1: Condenser fan hysteresis — start Tower_Fan_High_Cmd when GRT Condenser_Temp_F > 85, seal in, and keep running while GEQ Condenser_Temp_F >= 80 (or XIO LES < 80). Switch to ONLINE RUN and Verify!',
    setup(sim) {
      resetCellClean(sim);
      sim.ui.scene = 'datacenter';
      sim.datacenter.heatLoadHigh = true;
      sim.datacenter.basinLevelPct = 35.0;
      sim.rungs = [
        {
          id: 'rung0',
          comment: 'EXERCISE 16: Basin make-up seal-in -> Tower_Makeup_Valve',
          nodes: [{ type: 'XIO', tag: 'Basin_Low_LS' }],
        },
        {
          id: 'rung1',
          comment: 'EXERCISE 16: Condenser fan on above 85 F, off below 80 F -> Tower_Fan_High_Cmd',
          nodes: [{ type: 'GRT', tag: 'Condenser_Temp_F', sourceB: 85 }],
        },
      ];
    },
    grade(sim) {
      if (sim.mode !== 'RUN') return { passed: false, hint: 'Switch back to ONLINE / RUN mode before verifying!' };
      const rungs = cloneRungs(sim.rungs);
      const st = {
        bools: { Basin_Low_LS: true, Basin_High_LS: false, Tower_Makeup_Valve: false, Tower_Fan_High_Cmd: false },
        reals: { Condenser_Temp_F: 75 },
        timers: {}, counters: {},
      };
      prescanProgram(rungs, st);
      const scan = (low, high, tempF) => {
        st.bools.Basin_Low_LS = low;
        st.bools.Basin_High_LS = high;
        st.reals.Condenser_Temp_F = tempF;
        evalProgram(rungs, st, 20);
        evalProgram(rungs, st, 20);
      };
      // Basin fill hysteresis
      scan(true, false, 75);
      if (st.bools.Tower_Makeup_Valve) return { passed: false, hint: 'Make-up valve opened before the basin dropped below Basin_Low_LS.' };
      scan(false, false, 75);
      if (!st.bools.Tower_Makeup_Valve) return { passed: false, hint: 'Valve did not open with Basin_Low_LS = 0. Rung 0: XIO Basin_Low_LS -> OTE Tower_Makeup_Valve.' };
      scan(true, false, 75);
      if (!st.bools.Tower_Makeup_Valve) return { passed: false, hint: 'Valve closed as soon as the low switch made. Seal it in with a parallel XIC Tower_Makeup_Valve branch.' };
      scan(true, true, 75);
      if (st.bools.Tower_Makeup_Valve) return { passed: false, hint: 'Valve keeps filling at Basin_High_LS! Put XIO Basin_High_LS in series.' };
      scan(true, false, 75);
      if (st.bools.Tower_Makeup_Valve) return { passed: false, hint: 'Valve reopened just below the high switch — only Basin_Low_LS = 0 should start a fill.' };
      // Condenser fan hysteresis
      scan(true, false, 82);
      if (st.bools.Tower_Fan_High_Cmd) return { passed: false, hint: 'Fan started at 82 F on the way up — it should wait for more than 85 F.' };
      scan(true, false, 86);
      if (!st.bools.Tower_Fan_High_Cmd) return { passed: false, hint: 'Fan did not start at 86 F. Rung 1: GRT Condenser_Temp_F > 85 -> OTE Tower_Fan_High_Cmd.' };
      scan(true, false, 82);
      if (!st.bools.Tower_Fan_High_Cmd) return { passed: false, hint: 'Fan dropped at 82 F. Seal it in with XIC Tower_Fan_High_Cmd and GEQ Condenser_Temp_F >= 80.' };
      scan(true, false, 79);
      if (st.bools.Tower_Fan_High_Cmd) return { passed: false, hint: 'Fan still running at 79 F. The seal-in leg needs GEQ Condenser_Temp_F >= 80.' };
      return { passed: true, hint: 'EXERCISE 16 PASSED! Basin make-up and condenser fan hysteresis both verified.' };
    },
  },
  {
    id: 'm15_mfg_reject',
    num: '17',
    title: 'Machine-Vision Bad-Part Reject Pulse Stretcher & Batch Counter',
    stage: 'MANUFACTURING',
    brief: 'A 10 ms scan pulse is too brief for a pneumatic reject cylinder! Switch to OFFLINE EDIT: 1) Rung 0: Safety_Relay_OK -> OTE Conv_Run_Cmd. 2) Rung 1: Stretch XIC Part_Bad_Flag for 500 ms (using TOF Reject_Hold_Tmr 500 ms -> Reject_Hold_Tmr.DN -> OTE Reject_Sol_Cmd, or OTL + 500 ms TON + OTU) so the cylinder holds long enough to eject defects! 3) Rung 2: XIC Part_Good_Pulse -> CTU Part_Counter (preset 5). Switch to ONLINE RUN and Verify!',
    setup(sim) {
      resetCellClean(sim);
      sim.ui.scene = 'manufacturing';
      sim.plc.bools.Conv_Run_Cmd = false;
      sim.rungs = [
        {
          id: 'rung0',
          comment: 'EXERCISE 17: Run the inspection conveyor -> Conv_Run_Cmd',
          nodes: [{ type: 'XIC', tag: 'Safety_Relay_OK' }],
        },
        {
          id: 'rung1',
          comment: 'EXERCISE 17: Stretch the bad-part pulse to 500 ms',
          nodes: [{ type: 'XIC', tag: 'Part_Bad_Flag' }],
        },
        {
          id: 'rung2',
          comment: 'EXERCISE 17: Count good parts (Part_Counter, preset 5)',
          nodes: [{ type: 'XIC', tag: 'Part_Good_Pulse' }],
        },
        {
          id: 'rung3',
          comment: 'EXERCISE 17: Spare rung for the reject solenoid logic',
          nodes: [],
        },
      ];
    },
    grade(sim) {
      if (sim.mode !== 'RUN') return { passed: false, hint: 'Switch back to ONLINE / RUN mode before verifying!' };
      const rungs = cloneRungs(sim.rungs);
      const st = {
        bools: { Safety_Relay_OK: true, Part_Bad_Flag: false, Part_Good_Pulse: false, Conv_Run_Cmd: false, Reject_Sol_Cmd: false },
        timers: {}, counters: {},
      };
      prescanProgram(rungs, st);
      const run = (ms) => {
        for (let t = 0; t < ms; t += 10) evalProgram(rungs, st, 10);
      };
      run(20);
      if (!st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Conveyor is not running. Rung 0: XIC Safety_Relay_OK -> OTE Conv_Run_Cmd.' };
      if (st.bools.Reject_Sol_Cmd) return { passed: false, hint: 'Reject_Sol_Cmd fires with no bad part in view.' };

      // 40 ms bad-part pulse, then check the stretch at 300 ms and 900 ms
      st.bools.Part_Bad_Flag = true;
      run(40);
      st.bools.Part_Bad_Flag = false;
      run(260);
      if (!st.bools.Reject_Sol_Cmd) return { passed: false, hint: 'Reject_Sol_Cmd is OFF 300 ms after the bad part. Stretch the pulse with a 500 ms TOF (or OTL + TON + OTU).' };
      run(600);
      if (st.bools.Reject_Sol_Cmd) return { passed: false, hint: 'Reject_Sol_Cmd is still ON 900 ms later. Use a 500 ms preset and release the solenoid.' };

      const count = () => st.counters.Part_Counter?.acc || 0;
      if (count() !== 0) return { passed: false, hint: 'Part_Counter counted a bad part — count XIC Part_Good_Pulse only.' };
      const goodPart = () => {
        st.bools.Part_Good_Pulse = true;
        run(40);
        st.bools.Part_Good_Pulse = false;
        run(40);
      };
      for (let i = 0; i < 4; i++) goodPart();
      if (count() !== 4) return { passed: false, hint: 'Part_Counter did not count each good part once. Rung 2: XIC Part_Good_Pulse -> CTU Part_Counter.' };
      if (st.counters.Part_Counter.dn) return { passed: false, hint: 'Part_Counter.DN set too early — the batch preset is 5.' };
      goodPart();
      if (!st.counters.Part_Counter.dn) return { passed: false, hint: 'Part_Counter.DN did not set on the 5th good part — set the preset to 5.' };
      return { passed: true, hint: 'EXERCISE 17 PASSED! Reject pulse stretched to 500 ms and good parts counted toward the batch of 5.' };
    },
  },
];
