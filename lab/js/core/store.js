// Unified 3-Layer Plant + Network + PLC Simulation Store (10ms Scan Cycle)
import { createDefaultProgram, evalProgram, prescanProgram } from './ladder.js';
import { createDefaultNetwork, evaluateNetwork } from './network.js';
import { createDefaultElectrical, getAnalogLoopMa } from './electrical.js';

export function createSimulationStore() {
  return {
    mode: 'RUN', // 'RUN' | 'EDIT'
    rungs: createDefaultProgram(),
    powerMap: {},
    plc: {
      bools: {
        Safety_Relay_OK: true,
        PB_Stop_NC: true,
        PB_Start_NO: false,
        PE_01_Blocked: false,
        VFD_Faulted: false,
        Permissives_OK: true,
        Conv_Run_Cmd: true,
        AI_Underrange: false,
        User_Bit_1: false,
        User_Bit_2: false,
      },
      timers: {
        Jam_Timer: { preset: 4000, acc: 0, en: false, tt: false, dn: false },
      },
      counters: {
        Box_Counter: { preset: 100, acc: 0, cu: false, dn: false, prevIn: false },
      },
    },
    elec: createDefaultElectrical(),
    net: createDefaultNetwork(),
    vfd: {
      targetHz: 60.0,
      actualHz: 45.0,
      dcBusV: 652.0,
      outputVolts: 360,
      outputAmps: 4.0,
      motorRpm: 1310,
      faulted: false,
      faultCode: 'NONE',
      overloadAccumMs: 0,
      motorRunningSec: 0,
    },
    conv: {
      beltOffset: 0,
      rollerAngle: 0,
      peX: 520,
      width: 780,
      boxes: [
        { x: 90, w: 72, h: 46, label: 'USA-01' },
        { x: 325, w: 64, h: 40, label: 'URSA-2' },
        { x: 565, w: 78, h: 48, label: 'CTRL-9' },
      ],
    },
    ui: {
      pbStartHoldMs: 0,
      pbStopPressed: false,
      tickTime: 0,
    },
    mission: {
      activeId: 'free',
      completed: {},
      statusText: 'Free Sandbox Mode — Explore Physical, Network, and Editable Ladder Logic layers.',
      statusType: 'info',
    },
  };
}

export function stepSimulation(sim, dtMs) {
  const dt = Math.min(0.05, dtMs / 1000);
  sim.ui.tickTime += dt;

  // 1. Evaluate Networking Layer
  const netStatus = evaluateNetwork(sim.net);

  // 2. Evaluate Dual-Channel Cat-3 Safety Relay
  const e = sim.elec;
  const ch1Ok = !e.estopPressed && !e.ch1WireBroken;
  const ch2Ok = !e.estopPressed && !e.ch2WireBroken;
  if (!ch1Ok || !ch2Ok) {
    e.safetyRelayLatched = false;
    if (ch1Ok !== ch2Ok) e.discrepancyFault = true;
  }
  const safetyOk = e.safetyRelayLatched && ch1Ok && ch2Ok;

  // 3. Analog 4-20mA Loop
  const ma = getAnalogLoopMa(e);
  const aiUnderrange = ma < 3.6;

  // 4. Update PLC Input Image Table from Physical World
  if (sim.ui.pbStartHoldMs > 0) {
    sim.ui.pbStartHoldMs = Math.max(0, sim.ui.pbStartHoldMs - dtMs);
  }
  sim.plc.bools.Safety_Relay_OK = safetyOk;
  sim.plc.bools.PB_Start_NO = sim.ui.pbStartHoldMs > 0;
  sim.plc.bools.PB_Stop_NC = !sim.ui.pbStopPressed;
  sim.plc.bools.VFD_Faulted = sim.vfd.faulted || !netStatus.vfdCommOk;
  sim.plc.bools.AI_Underrange = aiUnderrange;

  // 5. Execute PLC Ladder Logic Scan (when in RUN mode)
  if (sim.mode === 'RUN') {
    sim.powerMap = evalProgram(sim.rungs, sim.plc, dtMs);
  }

  // 6. VFD Electrical & Mechanical Physics
  const v = sim.vfd;
  const prevHz = v.actualHz;

  // Main 480VAC feeds DC Bus (decays slowly over ~2.5s when locked out so user sees capacitors discharging!)
  if (e.mainDisconnectClosed && !e.vfdIgbtFried) {
    const deceling = (prevHz - v.actualHz) > 0.25 && safetyOk;
    const goalBus = deceling ? 736 : 652 + Math.sin(sim.ui.tickTime * 5) * 2.5;
    v.dcBusV += (goalBus - v.dcBusV) * Math.min(1, dt * 6);
  } else {
    // Capacitors discharge smoothly to 0V when main 480V is opened
    v.dcBusV = Math.max(0, v.dcBusV - 290 * dt);
  }

  const vfdCmdRun = Boolean(
    e.mainDisconnectClosed &&
    !e.vfdIgbtFried &&
    safetyOk &&
    netStatus.vfdCommOk &&
    !v.faulted &&
    sim.plc.bools.Conv_Run_Cmd
  );

  const goalHz = vfdCmdRun ? v.targetHz : 0;
  const rampRate = safetyOk ? 42 : 105;
  if (v.actualHz < goalHz) v.actualHz = Math.min(goalHz, v.actualHz + rampRate * dt);
  else if (v.actualHz > goalHz) v.actualHz = Math.max(goalHz, v.actualHz - rampRate * dt);

  v.outputVolts = (e.mainDisconnectClosed && !e.vfdIgbtFried) ? Math.round((v.actualHz / 60) * 480) : 0;

  const hasMotorPath = e.localDisconnectClosed && e.motorLeadsConnectedToVfd && e.mainDisconnectClosed && !e.vfdIgbtFried;
  const motorTurning = v.actualHz > 0.5 && hasMotorPath && !e.brakeLocked;

  if (v.actualHz > 0.3 && e.mainDisconnectClosed && !e.vfdIgbtFried) {
    if (!hasMotorPath) {
      v.outputAmps = 0.0;
      v.motorRpm = 0;
    } else if (e.brakeLocked) {
      v.outputAmps = 19.2 + Math.sin(sim.ui.tickTime * 25) * 0.4;
      v.motorRpm = 0;
      v.overloadAccumMs += dtMs;
      if (v.overloadAccumMs >= 4500 && !v.faulted) {
        v.faulted = true;
        v.faultCode = 'OL-07';
      }
    } else {
      v.outputAmps = 1.5 + (v.actualHz / 60) * 3.1 + Math.sin(sim.ui.tickTime * 7) * 0.06;
      v.motorRpm = Math.round((v.actualHz / 60) * 1750);
    }
  } else {
    v.outputAmps = 0.0;
    v.motorRpm = 0;
  }

  if (motorTurning) v.motorRunningSec += dt;
  else v.motorRunningSec = 0;

  // 7. Conveyor Belt & Photoeye
  const beltSpeed = (motorTurning && !e.boxJammedOnPe) ? (v.actualHz / 60) * 170 : 0;
  sim.conv.beltOffset = (sim.conv.beltOffset + beltSpeed * dt) % 28;
  if (motorTurning) sim.conv.rollerAngle += ((v.actualHz / 60) * 170 / 18) * dt;

  let peHit = false;
  sim.conv.boxes.forEach((b, idx) => {
    if (e.boxJammedOnPe && idx === 0) {
      b.x = sim.conv.peX - b.w * 0.5;
    } else {
      b.x += beltSpeed * dt;
      if (b.x > sim.conv.width + 20) b.x = -b.w - 30;
    }
    if (b.x <= sim.conv.peX && (b.x + b.w) >= sim.conv.peX) peHit = true;
  });
  sim.plc.bools.PE_01_Blocked = peHit;

  return { netStatus, ch1Ok, ch2Ok, safetyOk, ma, motorTurning };
}

export function setPlcMode(sim, newMode) {
  if (newMode === 'RUN' && sim.mode !== 'RUN') {
    prescanProgram(sim.rungs, sim.plc);
  }
  sim.mode = newMode;
}
