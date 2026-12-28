// Electrical Netlist, Safety LOTO State, and Virtual Test Instruments
// Tools: HAND | MULTIMETER (AC/DC V + Proving Unit) | CLAMP (Amps / mA) | IR_TESTER (500V / 1000V DC)

export function createDefaultElectrical() {
  return {
    // Power & LOTO Isolation
    mainDisconnectClosed: true,     // 480VAC Main Panel Disconnect feeding UrsaDrive 500
    lotoApplied: false,             // Personal Lock & Tag on Main Disconnect
    localDisconnectClosed: true,    // Local Motor Disconnect between VFD output & motor
    motorLeadsConnectedToVfd: true, // Physical T1/T2/T3 leads landed on VFD output terminals
    motorWindingHealthMOhm: 185,    // Healthy dry motor ~185 MOhm (degraded fault = 1.8 MOhm)
    vfdIgbtFried: false,            // Blown if user runs IR Tester while motorLeadsConnectedToVfd === true!

    // Dual-Channel Cat-3 Safety Relay
    estopPressed: false,
    estopCycledSinceRepair: true,
    ch1WireBroken: false,
    ch2WireBroken: false,
    safetyRelayLatched: true,
    discrepancyFault: false,

    // Mechanical
    brakeLocked: false,
    boxJammedOnPe: false,

    // 4-20mA Analog Sensor Loop (Tank Level / Speed Reference Transmitter)
    analogLoopPower24V: true,
    analogWireBroken: false,
    analogProcessPct: 42.0, // 0..100% -> 4.0..20.0 mA

    // Virtual Instrument State & Live-Dead-Live Verification Tracker
    activeTool: 'HAND',       // 'HAND' | 'MULTIMETER' | 'CLAMP' | 'IR_TESTER'
    irVoltage: 500,           // 500V default (IEEE 43 for <1,000V motors); 1000V selectable but warns
    lastReading: {
      tool: 'HAND',
      point: '—',
      value: 'Select a tool to probe test points',
      status: 'info',
    },
    // Safety verification audit log (for Mission 3, 4, 6, 7 grading)
    audit: {
      probedLiveBefore: false,
      verifiedZeroVolts: false,
      verifiedBusDischarged: false,
      probedLiveAfter: false,
      probedCh1: false,
      probedCh2: false,
      clampedZeroAmps: false,
      clampedZeroMa: false,
      irTestedMotorSafe: false,
      stoppedDriveBeforeDisconnect: true,
      irTriedWhileConnected: false,
    },
  };
}

export function getAnalogLoopMa(elec) {
  if (!elec.analogLoopPower24V || elec.analogWireBroken) return 0.0;
  return 4.0 + (Math.max(0, Math.min(100, elec.analogProcessPct)) / 100.0) * 16.0;
}

export function probeTestPoint(sim, pointId) {
  const elec = sim.elec;
  const vfd = sim.vfd;
  const tool = elec.activeTool;

  const setRes = (point, value, status = 'info') => {
    elec.lastReading = { tool, point, value, status };
    return elec.lastReading;
  };

  if (tool === 'HAND') {
    return setRes(pointId, 'Switch to Multimeter, Clamp Meter, or IR Tester to measure this point.', 'info');
  }

  // --- TRUE-RMS MULTIMETER (AC/DC V) ---
  if (tool === 'MULTIMETER') {
    if (pointId === 'PROVING_UNIT') {
      if (!elec.audit.verifiedZeroVolts) {
        elec.audit.probedLiveBefore = true;
        return setRes('240V Proving Unit (LIVE #1)', '240.0 VAC — Meter Verified GOOD (Step 1 of Live-Dead-Live)', 'ok');
      } else {
        elec.audit.probedLiveAfter = true;
        return setRes('240V Proving Unit (LIVE #2)', '240.0 VAC — Meter Re-Verified GOOD (Live-Dead-Live Complete!)', 'ok');
      }
    }
    if (pointId === 'MAIN_480V') {
      const v = elec.mainDisconnectClosed ? 480.2 : 0.0;
      if (v === 0 && !elec.mainDisconnectClosed) elec.audit.verifiedZeroVolts = true;
      return setRes('VFD Line Input (L1-L2)', `${v.toFixed(1)} VAC` + (v === 0 ? ' (DEAD — Zero Energy Verified)' : ' (LIVE 480VAC!)'), v === 0 ? 'ok' : 'warn');
    }
    if (pointId === 'DC_BUS') {
      const v = vfd.dcBusV;
      if (v < 10) elec.audit.verifiedBusDischarged = true;
      return setRes('VFD Internal DC Bus (+ / -)', `${Math.round(v)} VDC` + (v < 10 ? ' (SAFE — Capacitors Discharged)' : ' (HAZARDOUS DC BUS!)'), v < 10 ? 'ok' : 'danger');
    }
    if (pointId === 'VFD_OUT_T1T2') {
      const v = (elec.mainDisconnectClosed && !elec.vfdIgbtFried && vfd.actualHz > 0.2) ? Math.round((vfd.actualHz / 60) * 480) : 0;
      return setRes('VFD Output T1-T2 (LPF True-RMS)', `${v} VAC @ ${vfd.actualHz.toFixed(1)} Hz`, v > 0 ? 'ok' : 'info');
    }
    if (pointId === 'MOTOR_BOX_T1T2') {
      const livePath = elec.mainDisconnectClosed && elec.motorLeadsConnectedToVfd && elec.localDisconnectClosed && !elec.vfdIgbtFried && vfd.actualHz > 0.2;
      const v = livePath ? Math.round((vfd.actualHz / 60) * 480) : 0;
      return setRes('Motor Terminal Box (T1-T2)', `${v} VAC` + (!elec.localDisconnectClosed ? ' (Open Local Disconnect!)' : ''), v > 0 ? 'ok' : 'warn');
    }
    if (pointId === 'ESTOP_CH1') {
      elec.audit.probedCh1 = true;
      const ok = !elec.estopPressed && !elec.ch1WireBroken;
      return setRes('Safety Relay CH1 (S11-S12)', ok ? '24.1 VDC (Closed / Healthy)' : '0.0 VDC (OPEN CIRCUIT!)', ok ? 'ok' : 'danger');
    }
    if (pointId === 'ESTOP_CH2') {
      elec.audit.probedCh2 = true;
      const ok = !elec.estopPressed && !elec.ch2WireBroken;
      return setRes('Safety Relay CH2 (S21-S22)', ok ? '24.1 VDC (Closed / Healthy)' : '0.0 VDC (OPEN CIRCUIT!)', ok ? 'ok' : 'danger');
    }
    if (pointId === 'ANALOG_LOOP') {
      const v = elec.analogLoopPower24V ? (elec.analogWireBroken ? 24.0 : 18.4) : 0.0;
      return setRes('4-20mA Loop Power (+24V)', `${v.toFixed(1)} VDC — Use Clamp Meter (mA) to read loop current!`, 'info');
    }
    return setRes(pointId, '0.0 V', 'info');
  }

  // --- CLAMP METER (AC AMPS & DC mA) ---
  if (tool === 'CLAMP') {
    if (pointId === 'VFD_OUT_T1T2' || pointId === 'MOTOR_BOX_T1T2') {
      const a = vfd.outputAmps;
      if (vfd.actualHz > 5 && a < 0.1) elec.audit.clampedZeroAmps = true;
      const note = a < 0.1 && vfd.actualHz > 5
        ? ' (0.0A while running -> OPEN CIRCUIT downstream!)'
        : (a > 12 ? ' (LOCKED ROTOR -> Check Brake / Gearbox!)' : ' (Normal running current)');
      return setRes('Motor Lead Clamp (Phase T1)', `${a.toFixed(1)} A AC${note}`, a > 12 ? 'danger' : (a < 0.1 && vfd.actualHz > 5 ? 'warn' : 'ok'));
    }
    if (pointId === 'ANALOG_LOOP') {
      const ma = getAnalogLoopMa(elec);
      if (ma < 0.5) elec.audit.clampedZeroMa = true;
      const note = ma < 3.6
        ? ' (UNDERRANGE FAULT <3.6mA — Broken Wire or Dead Transmitter!)'
        : ` (Healthy Live-Zero Signal = ${elec.analogProcessPct.toFixed(0)}%)`;
      return setRes('4-20mA Process Clamp', `${ma.toFixed(2)} mA DC${note}`, ma < 3.6 ? 'danger' : 'ok');
    }
    return setRes(pointId, 'Clamp onto Motor Leads (T1) or the 4-20mA Analog Loop.', 'info');
  }

  // --- INSULATION RESISTANCE (IR) TESTER (500V / 1000V DC) ---
  if (tool === 'IR_TESTER') {
    if (pointId !== 'MOTOR_BOX_T1T2' && pointId !== 'VFD_OUT_T1T2') {
      return setRes(pointId, 'Connect IR Tester to Motor Terminals (T1/T2/T3 to Bare Metal Frame).', 'info');
    }
    // CRITICAL SAFETY CHECK 1: Must NOT be live!
    if (elec.mainDisconnectClosed) {
      return setRes('IR TEST BLOCKED — LIVE 480VAC!', 'LOCK OUT Main 480V Disconnect and verify ZERO volts before IR testing!', 'danger');
    }
    // CRITICAL SAFETY CHECK 2: Motor leads MUST be disconnected from VFD!
    if (elec.motorLeadsConnectedToVfd) {
      elec.vfdIgbtFried = true;
      elec.audit.irTriedWhileConnected = true;
      sim.vfd.faulted = true;
      sim.vfd.faultCode = 'IGBT-SHORT';
      return setRes(
        `IR TEST (${elec.irVoltage}V DC) -> VFD STILL CONNECTED!!`,
        `$5,000 SMOKE TEST! ${elec.irVoltage}VDC blasted backward into UrsaDrive 500 and FRIED THE IGBTs! (Always unhook motor leads from VFD first!)`,
        'danger'
      );
    }
    // CRITICAL SAFETY CHECK 3: Leads are unhooked, so the VFD output terminals no longer reach the motor
    if (pointId === 'VFD_OUT_T1T2') {
      return setRes(
        'IR TEST BLOCKED — WRONG TEST POINT!',
        `Motor leads are unhooked — probe the Motor Terminal Box (T1-T2), NOT the VFD output terminals! Never put ${elec.irVoltage}V DC onto VFD output terminals — it can destroy the IGBTs!`,
        'danger'
      );
    }
    // Isolated motor: only a 500 VDC test is correct for this 480V (<1,000V) winding
    const correctVoltage = elec.irVoltage === 500;
    if (correctVoltage) elec.audit.irTestedMotorSafe = true;
    const mohm = elec.motorWindingHealthMOhm;
    const healthy = mohm >= 100;
    const reading = `${mohm.toFixed(1)} MOhm — ` + (healthy ? 'HEALTHY DRY INSULATION (>100 MOhm)' : 'FAILED / WET INSULATION (<5 MOhm IEEE 43 Baseline!)') + ' [Windings Auto-Discharged]';
    const point = `Motor T1/T2/T3 -> Frame (${elec.irVoltage}V DC)`;
    if (!correctVoltage) {
      return setRes(point, `${reading} Warning: IEEE 43 specifies 500 VDC for <1,000V motors — switch IR Tester to 500V!`, 'warn');
    }
    return setRes(point, reading, healthy ? 'ok' : 'danger');
  }

  return setRes(pointId, '—', 'info');
}
