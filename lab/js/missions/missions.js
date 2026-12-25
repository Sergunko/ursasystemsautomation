// 8 Progressive Interconnected Controls Exercises (Hardware -> Ethernet/IP -> PLC Ladder)
import {
  createStarterBrokenSealInProgram,
  cloneRungs,
  evalProgram,
  prescanProgram,
} from '../core/ladder.js';
import { createDefaultCellProgram, stepSimulation } from '../core/store.js';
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
      return { passed: false, hint: 'Free Sandbox Mode — select Exercise 01–08 in the top bar to test a commissioning or troubleshooting scenario.' };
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
    brief: 'Suspected wet motor windings! 1) Stop drive -> Open Main 480V Disconnect -> Apply LOTO Lock. 2) Multimeter Live-Dead-Live: Proving Unit -> Main L1-L2 (0V) & DC Bus (<10V) -> Proving Unit. 3) Unhook Motor Leads from VFD! 4) IR Tester (500V/1000V) on Motor Box.',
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
        return { passed: false, hint: 'Step 4: Select IR Tester and click "Motor Box T1-T2" to measure the 1.8 MOhm winding.' };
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
];
