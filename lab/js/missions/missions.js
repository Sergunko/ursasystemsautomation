// 7 Auto-Graded Behavioral Plant-Floor Controls Missions
import {
  createDefaultProgram,
  createStarterBrokenSealInProgram,
  createStarterNoJamTimerProgram,
  cloneRungs,
  evalProgram,
  prescanProgram,
} from '../core/ladder.js';
import { createDefaultElectrical, getAnalogLoopMa } from '../core/electrical.js';
import { createDefaultNetwork, evaluateNetwork } from '../core/network.js';

export const MISSIONS = [
  {
    id: 'free',
    num: '00',
    title: 'Free Sandbox Mode',
    layer: 'ALL LAYERS',
    brief: 'Full access to Physical Workbench, Test Instruments, Industrial Network, and Editable Ladder IDE. Experiment freely!',
    setup(sim) {
      sim.rungs = createDefaultProgram();
      sim.elec = createDefaultElectrical();
      sim.net = createDefaultNetwork();
      sim.vfd.faulted = false;
      sim.vfd.faultCode = 'NONE';
      sim.vfd.overloadAccumMs = 0;
      sim.plc.bools.Conv_Run_Cmd = true;
      sim.mode = 'RUN';
    },
    grade() {
      return { passed: false, hint: 'Free Sandbox — pick Mission 01–07 above to test your controls skills!' };
    },
  },
  {
    id: 'm1_sealin',
    num: '01',
    title: 'Fix NC Stop Trap & Build Seal-In',
    layer: 'LADDER IDE',
    brief: 'Someone put XIO on physical NC PB_Stop_NC (Rung 0) and forgot the Conv_Run_Cmd seal-in branch on Rung 1! Open Ladder IDE → EDIT mode, fix both, switch to RUN, and click Verify Mission.',
    setup(sim) {
      sim.rungs = createStarterBrokenSealInProgram();
      sim.elec = createDefaultElectrical();
      sim.net = createDefaultNetwork();
      sim.vfd.faulted = false;
      sim.vfd.faultCode = 'NONE';
      sim.plc.bools.Conv_Run_Cmd = false;
      sim.mode = 'RUN';
    },
    grade(sim) {
      const rungs = cloneRungs(sim.rungs);
      const st = {
        bools: { Safety_Relay_OK: true, PB_Stop_NC: true, PB_Start_NO: false, VFD_Faulted: false, Permissives_OK: false, Conv_Run_Cmd: false },
        timers: {}, counters: {},
      };
      prescanProgram(rungs, st);
      evalProgram(rungs, st, 20);
      if (st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Conveyor started without pressing PB_Start_NO!' };
      st.bools.PB_Start_NO = true;
      evalProgram(rungs, st, 20);
      if (!st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Pressing PB_Start_NO did not energize Conv_Run_Cmd (did you change PB_Stop_NC from XIO to XIC on Rung 0?).' };
      st.bools.PB_Start_NO = false;
      evalProgram(rungs, st, 20);
      evalProgram(rungs, st, 20);
      if (!st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Conveyor dropped when PB_Start_NO was released! Add a parallel BRANCH on Rung 1 with XIC Conv_Run_Cmd.' };
      st.bools.PB_Stop_NC = false;
      evalProgram(rungs, st, 20);
      if (st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Pressing PB_Stop_NC (0) failed to stop Conv_Run_Cmd!' };
      st.bools.PB_Stop_NC = true;
      evalProgram(rungs, st, 20);
      if (st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Conveyor restarted automatically after releasing Stop!' };
      return { passed: true, hint: 'MISSION 01 PASSED! NC Stop uses XIC, Start seals in cleanly, and Stop drops it safely.' };
    },
  },
  {
    id: 'm2_network',
    num: '02',
    title: 'Go Online! Fix Laptop Subnet & Ping PLC',
    layer: 'NETWORK',
    brief: 'Your Laptop IP (192.168.50.99) is on the wrong subnet and your cable is unplugged! Open Network Layer, plug in the laptop cable, set a unique 192.168.1.x IP, Ping 192.168.1.10, and Go Online.',
    setup(sim) {
      sim.rungs = createDefaultProgram();
      sim.elec = createDefaultElectrical();
      sim.net = createDefaultNetwork();
      sim.net.laptop.ip = '192.168.50.99';
      sim.net.laptop.mask = '255.255.255.0';
      sim.net.laptop.cableConnected = false;
      sim.net.onlineToPlc = false;
      sim.net.lastPingSuccessIp = null;
      sim.mode = 'RUN';
    },
    grade(sim) {
      const st = evaluateNetwork(sim.net);
      if (!sim.net.laptop.cableConnected) return { passed: false, hint: 'Click the Laptop Ethernet cable on the Network view to plug it in first.' };
      if (st.conflictWith) return { passed: false, hint: `IP Conflict with ${st.conflictWith.toUpperCase()}! Pick a unique host IP on 192.168.1.x (e.g., 192.168.1.99).` };
      if (!st.plcReachable) return { passed: false, hint: 'Laptop is still not on the same subnet as UrsaPLC (192.168.1.10 / 255.255.255.0).' };
      if (sim.net.lastPingSuccessIp !== sim.net.devices.plc.ip) return { passed: false, hint: 'Run Ping 192.168.1.10 to verify connectivity!' };
      if (!sim.net.onlineToPlc) return { passed: false, hint: 'Click "Go Online with UrsaPLC" now that Ping succeeded!' };
      return { passed: true, hint: 'MISSION 02 PASSED! Subnet fixed, zero IP conflict, Ping replied, and Laptop is Online with UrsaPLC.' };
    },
  },
  {
    id: 'm3_vfd60hz',
    num: '03',
    title: '60 Hz / 0 RPM — Open Motor Disconnect',
    layer: 'PLANT + METERS',
    brief: 'VFD reads 60.0 Hz with NO FAULT, yet the conveyor is dead! (1) Select Clamp Meter and click Motor Output (T1) to verify 0.0 A. (2) Press PB_STOP so VFD hits 0 Hz BEFORE touching the output disconnect! (3) Close Local Disconnect, press PB_START, and run for 2s.',
    setup(sim) {
      sim.rungs = createDefaultProgram();
      sim.elec = createDefaultElectrical();
      sim.net = createDefaultNetwork();
      sim.elec.localDisconnectClosed = false;
      sim.elec.audit.stoppedDriveBeforeDisconnect = true;
      sim.plc.bools.Conv_Run_Cmd = true;
      sim.vfd.actualHz = 60.0;
      sim.vfd.motorRunningSec = 0;
      sim.mode = 'RUN';
    },
    grade(sim) {
      if (!sim.elec.audit.clampedZeroAmps) return { passed: false, hint: 'Select Clamp Meter and click Motor Output (T1) while VFD is at 60 Hz to verify 0.0 A first!' };
      if (!sim.elec.audit.stoppedDriveBeforeDisconnect) return { passed: false, hint: 'SAFETY VIOLATION: Never close a VFD output disconnect while the drive is running! Click Restart Mission and press PB_STOP first.' };
      if (!sim.elec.localDisconnectClosed) return { passed: false, hint: 'Press PB_STOP (wait for 0 Hz), then switch Local Motor Disconnect CLOSED.' };
      if (sim.vfd.motorRunningSec < 2.0) return { passed: false, hint: 'Press PB_START and let the conveyor run cleanly for 2 seconds!' };
      return { passed: true, hint: 'MISSION 03 PASSED! Verified 0.0 A with Clamp Meter, stopped VFD before closing output disconnect, and restored production safely.' };
    },
  },
  {
    id: 'm4_discrepancy',
    num: '04',
    title: 'Dual-Channel E-Stop Discrepancy Fault',
    layer: 'PLANT + METERS',
    brief: 'Cat-3 Safety Relay tripped on CH1/CH2 Discrepancy! (1) Use Multimeter to probe BOTH CH1 (S11-S12) and CH2 (S21-S22) to find the dead channel. (2) Repair the broken wire. (3) Press Safety Reset, then PB_START.',
    setup(sim) {
      sim.rungs = createDefaultProgram();
      sim.elec = createDefaultElectrical();
      sim.net = createDefaultNetwork();
      sim.elec.ch1WireBroken = true;
      sim.elec.safetyRelayLatched = false;
      sim.elec.discrepancyFault = true;
      sim.plc.bools.Conv_Run_Cmd = false;
      sim.vfd.actualHz = 0;
      sim.mode = 'RUN';
    },
    grade(sim) {
      if (!sim.elec.audit.probedCh1 || !sim.elec.audit.probedCh2) {
        return { passed: false, hint: 'Use the Multimeter to probe BOTH CH1 (S11-S12) and CH2 (S21-S22) on the Safety Relay!' };
      }
      if (sim.elec.ch1WireBroken) return { passed: false, hint: 'CH1 measured 0.0 VDC! Click "Repair CH1 Wire" on the Physical Workbench.' };
      if (!sim.elec.safetyRelayLatched) return { passed: false, hint: 'CH1 & CH2 are both 24V now — press SAFETY RESET (S33-S34) to re-energize K1/K2!' };
      if (sim.vfd.motorRunningSec < 1.0) return { passed: false, hint: 'Safety Relay is healthy! Press PB_START to restart the conveyor.' };
      return { passed: true, hint: 'MISSION 04 PASSED! Probed both channels, isolated CH1 open wire, repaired, reset Cat-3 relay, and restarted cleanly.' };
    },
  },
  {
    id: 'm5_jamtimer',
    num: '05',
    title: 'Build a 4-Second TON Photoeye Jam Stop',
    layer: 'LADDER IDE',
    brief: 'Rung 2 is incomplete! Open Ladder IDE → EDIT mode → add XIC PE_01_Blocked and a TON timer named Jam_Timer (Preset 4000 ms) to Rung 2 so a 4s blocked photoeye trips Jam_Timer.DN and halts Rung 1. Switch to RUN and click Verify Mission.',
    setup(sim) {
      sim.rungs = createStarterNoJamTimerProgram();
      sim.elec = createDefaultElectrical();
      sim.net = createDefaultNetwork();
      sim.plc.bools.Conv_Run_Cmd = true;
      sim.mode = 'RUN';
    },
    grade(sim) {
      const rungs = cloneRungs(sim.rungs);
      const st = {
        bools: { Safety_Relay_OK: true, PB_Stop_NC: true, PB_Start_NO: false, PE_01_Blocked: false, VFD_Faulted: false, Permissives_OK: true, Conv_Run_Cmd: false },
        timers: {}, counters: {},
      };
      prescanProgram(rungs, st);
      st.bools.PB_Start_NO = true; evalProgram(rungs, st, 50);
      st.bools.PB_Start_NO = false; evalProgram(rungs, st, 50);
      if (!st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Conveyor failed to start cleanly before jam test.' };

      st.bools.PE_01_Blocked = true;
      for (let i = 0; i < 38; i++) evalProgram(rungs, st, 100);
      if (!st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Tripped too early (< 3.8s)! Make sure Jam_Timer preset is 4000 ms.' };

      st.bools.PE_01_Blocked = false;
      evalProgram(rungs, st, 100);
      st.bools.PE_01_Blocked = true;
      for (let i = 0; i < 30; i++) evalProgram(rungs, st, 100);
      if (!st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Timer did not reset when PE_01 cleared! Use a non-retentive TON triggered by PE_01_Blocked.' };

      for (let i = 0; i < 12; i++) evalProgram(rungs, st, 100);
      if (st.bools.Conv_Run_Cmd) return { passed: false, hint: 'Conveyor kept running after 4.2s continuous jam! Add XIC PE_01_Blocked -> TON Jam_Timer (4000 ms) on Rung 2.' };

      return { passed: true, hint: 'MISSION 05 PASSED! Verified 3.8s pass, TON reset on clear, and automatic 4.0s jam shutdown!' };
    },
  },
  {
    id: 'm6_irtest',
    num: '06',
    title: 'Safe Motor Insulation Resistance (IR) Test',
    layer: 'PLANT + METERS',
    brief: 'Suspected wet motor windings! Follow exact safety sequence: (1) Press PB_STOP → Open Main 480V Disconnect → Apply LOTO Lock. (2) Multimeter Live-Dead-Live: probe 240V Proving Unit → probe L1-L2 (0V) & DC Bus (<10V) → re-probe Proving Unit. (3) Unhook Motor Leads from VFD! (4) Run IR Tester (500V/1000V) on Motor Terminals.',
    setup(sim) {
      sim.rungs = createDefaultProgram();
      sim.elec = createDefaultElectrical();
      sim.net = createDefaultNetwork();
      sim.elec.motorWindingHealthMOhm = 1.8;
      sim.plc.bools.Conv_Run_Cmd = true;
      sim.vfd.actualHz = 60.0;
      sim.mode = 'RUN';
    },
    grade(sim) {
      const a = sim.elec.audit;
      if (sim.elec.vfdIgbtFried || a.irTriedWhileConnected) {
        return { passed: false, hint: 'FAILED ($5,000 SMOKE TEST): You blasted high DC voltage into the connected VFD! Click Restart Mission and UNHOOK motor leads from VFD first.' };
      }
      if (sim.elec.mainDisconnectClosed || !sim.elec.lotoApplied) {
        return { passed: false, hint: 'Step 1: Press PB_STOP, open Main 480V Disconnect, and Apply LOTO Lock!' };
      }
      if (!a.probedLiveBefore || !a.verifiedZeroVolts || !a.verifiedBusDischarged || !a.probedLiveAfter) {
        return { passed: false, hint: 'Step 2 (Live-Dead-Live): Select Multimeter -> probe Proving Unit -> probe L1-L2 (0V) & DC Bus (<10V) -> probe Proving Unit again!' };
      }
      if (sim.elec.motorLeadsConnectedToVfd) {
        return { passed: false, hint: 'Step 3: Click "Unhook Motor Leads from VFD" before IR testing so you don\'t fry the IGBTs!' };
      }
      if (!a.irTestedMotorSafe) {
        return { passed: false, hint: 'Step 4: Select IR Tester (500V/1000V) and click Motor Terminal Box (T1-T2) to read the failing 1.8 MOhm winding!' };
      }
      return { passed: true, hint: 'MISSION 06 PASSED! Flawless LOTO, Live-Dead-Live, DC Bus check, VFD isolation, and caught the failing 1.8 MOhm motor safely!' };
    },
  },
  {
    id: 'm7_analog420',
    num: '07',
    title: '4–20 mA Live-Zero Broken Loop Fault',
    layer: 'PLANT + METERS',
    brief: 'Tank level reads UNDERRANGE (AI_Underrange = 1)! (1) Select Clamp Meter and click the 4-20mA Analog Loop test point to verify 0.00 mA (broken wire vs. 4.0 mA empty). (2) Click "Repair 4-20mA Wire" so healthy live-zero current returns!',
    setup(sim) {
      sim.rungs = createDefaultProgram();
      sim.elec = createDefaultElectrical();
      sim.net = createDefaultNetwork();
      sim.elec.analogWireBroken = true;
      sim.elec.analogProcessPct = 42.0;
      sim.mode = 'RUN';
    },
    grade(sim) {
      if (!sim.elec.audit.clampedZeroMa) {
        return { passed: false, hint: 'Select Clamp Meter and click the 4-20mA Analog Loop test point to confirm 0.00 mA first!' };
      }
      if (sim.elec.analogWireBroken || getAnalogLoopMa(sim.elec) < 4.0) {
        return { passed: false, hint: 'Loop reads 0.00 mA (<3.6 mA underrange fault). Click "Repair 4-20mA Wire" on the Physical Workbench!' };
      }
      return { passed: true, hint: `MISSION 07 PASSED! Diagnosed 0.00 mA broken loop vs. 4.0 mA live-zero and restored ${getAnalogLoopMa(sim.elec).toFixed(2)} mA!` };
    },
  },
];
