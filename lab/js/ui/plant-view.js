// Layer 1 UI: Physical Workbench Canvas, VFD, Cat-3 Safety Relay, LOTO & Virtual Instruments
import { getAnalogLoopMa, probeTestPoint } from '../core/electrical.js';

export function initPlantView(sim, onStateChanged) {
  const $ = id => document.getElementById(id);
  const canvas = $('plantCanvas');
  const ctx = canvas.getContext('2d');

  // Tool Dock
  document.querySelectorAll('.tool-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      sim.elec.activeTool = btn.dataset.tool;
      document.querySelectorAll('.tool-btn').forEach(b => b.classList.toggle('active', b === btn));
      $('irVoltRow').style.display = sim.elec.activeTool === 'IR_TESTER' ? 'flex' : 'none';
      $('mrPoint').textContent = `TOOL: ${sim.elec.activeTool.replace('_', ' ')}`;
      $('mrVal').textContent = sim.elec.activeTool === 'HAND'
        ? 'Use Physical Switches & Repairs below, or pick a meter to probe.'
        : 'Click any Electrical Test Point below to measure.';
      $('meterReadout').className = 'meter-readout';
    });
  });

  $('ir500').addEventListener('click', () => { sim.elec.irVoltage = 500; syncIrBtns(); });
  $('ir1000').addEventListener('click', () => { sim.elec.irVoltage = 1000; syncIrBtns(); });
  function syncIrBtns() {
    $('ir500').classList.toggle('btn-amber', sim.elec.irVoltage === 500);
    $('ir1000').classList.toggle('btn-amber', sim.elec.irVoltage === 1000);
  }
  syncIrBtns();

  // Clickable Test Points
  document.querySelectorAll('.probe-pt').forEach(pt => {
    pt.addEventListener('click', () => {
      const res = probeTestPoint(sim, pt.dataset.probe);
      $('mrPoint').textContent = res.point;
      $('mrVal').textContent = res.value;
      $('meterReadout').className = 'meter-readout ' + (res.status || '');
      onStateChanged();
    });
  });

  // VFD Speed Slider & Pushbuttons (Pointer events for mobile + desktop!)
  $('hzSlider').addEventListener('input', () => {
    sim.vfd.targetHz = Number($('hzSlider').value);
    $('hzRefLbl').textContent = sim.vfd.targetHz.toFixed(1) + ' Hz';
  });

  $('btnStart').addEventListener('click', () => {
    sim.ui.pbStartHoldMs = 450;
    if (sim.plc.timers.Jam_Timer && sim.plc.timers.Jam_Timer.dn) {
      sim.plc.timers.Jam_Timer.dn = false;
      sim.plc.timers.Jam_Timer.acc = 0;
    }
    if (sim.vfd.faulted && !sim.elec.brakeLocked && !sim.elec.vfdIgbtFried) {
      sim.vfd.faulted = false;
      sim.vfd.faultCode = 'NONE';
      sim.vfd.overloadAccumMs = 0;
    }
  });

  $('btnStop').addEventListener('pointerdown', () => { sim.ui.pbStopPressed = true; });
  window.addEventListener('pointerup', () => { sim.ui.pbStopPressed = false; });
  window.addEventListener('pointercancel', () => { sim.ui.pbStopPressed = false; });

  // Dual-Channel E-Stop & Monitored Safety Reset
  $('btnEstop').addEventListener('click', () => {
    sim.elec.estopPressed = !sim.elec.estopPressed;
    if (sim.elec.estopPressed) {
      sim.elec.safetyRelayLatched = false;
    }
    onStateChanged();
  });

  $('btnSafetyReset').addEventListener('click', () => {
    const ch1 = !sim.elec.estopPressed && !sim.elec.ch1WireBroken;
    const ch2 = !sim.elec.estopPressed && !sim.elec.ch2WireBroken;
    if (ch1 && ch2) {
      sim.elec.safetyRelayLatched = true;
      sim.elec.discrepancyFault = false;
    }
    onStateChanged();
  });

  // Physical Switches, LOTO, Isolation & Repairs
  $('actMainDisc').addEventListener('click', () => {
    if (!sim.elec.mainDisconnectClosed && sim.elec.lotoApplied) {
      $('mrPoint').textContent = 'LOCKED OUT (LOTO)';
      $('mrVal').textContent = 'Remove your personal LOTO Lock before re-closing Main 480V Disconnect!';
      $('meterReadout').className = 'meter-readout warn';
      return;
    }
    sim.elec.mainDisconnectClosed = !sim.elec.mainDisconnectClosed;
    onStateChanged();
  });

  $('actLoto').addEventListener('click', () => {
    if (sim.elec.mainDisconnectClosed) {
      $('mrPoint').textContent = 'LOTO RULE';
      $('mrVal').textContent = 'Open Main 480V Disconnect to OFF before applying your personal LOTO Lock!';
      $('meterReadout').className = 'meter-readout warn';
      return;
    }
    sim.elec.lotoApplied = !sim.elec.lotoApplied;
    onStateChanged();
  });

  $('actLocalDisc').addEventListener('click', () => {
    if (sim.vfd.actualHz > 1.0 && sim.elec.mainDisconnectClosed) {
      sim.elec.audit.stoppedDriveBeforeDisconnect = false;
      $('mrPoint').textContent = 'SAFETY / DRIVE WARNING';
      $('mrVal').textContent = 'Always STOP the VFD (0 Hz) before switching a downstream output disconnect!';
      $('meterReadout').className = 'meter-readout danger';
    }
    sim.elec.localDisconnectClosed = !sim.elec.localDisconnectClosed;
    onStateChanged();
  });

  $('actMotorLeads').addEventListener('click', () => {
    if (sim.elec.mainDisconnectClosed || sim.vfd.dcBusV > 10) {
      $('mrPoint').textContent = 'HAZARDOUS ENERGY!';
      $('mrVal').textContent = 'Open Main 480V Disconnect and wait for DC Bus to discharge (<10V) before touching motor leads!';
      $('meterReadout').className = 'meter-readout danger';
      return;
    }
    sim.elec.motorLeadsConnectedToVfd = !sim.elec.motorLeadsConnectedToVfd;
    onStateChanged();
  });

  $('actRepairCh1').addEventListener('click', () => {
    sim.elec.ch1WireBroken = false;
    onStateChanged();
  });

  $('actRepairAnalog').addEventListener('click', () => {
    sim.elec.analogWireBroken = false;
    onStateChanged();
  });

  $('actToggleJam').addEventListener('click', () => {
    sim.elec.boxJammedOnPe = !sim.elec.boxJammedOnPe;
    onStateChanged();
  });

  $('actToggleBrake').addEventListener('click', () => {
    sim.elec.brakeLocked = !sim.elec.brakeLocked;
    if (!sim.elec.brakeLocked && sim.vfd.faultCode === 'OL-07') {
      sim.vfd.faulted = false;
      sim.vfd.faultCode = 'NONE';
      sim.vfd.overloadAccumMs = 0;
    }
    onStateChanged();
  });

  function renderPlant(stepInfo) {
    const e = sim.elec;
    const v = sim.vfd;
    const ma = stepInfo.ma;

    // Update numeric readouts
    $('plantAnalogLbl').textContent = `4-20mA Loop: ${ma.toFixed(2)} mA` + (ma < 3.6 ? ' [UNDERRANGE!]' : '');
    $('plantAnalogLbl').style.color = ma < 3.6 ? '#ef4444' : '#f59e0b';

    $('vfdHz').textContent = e.mainDisconnectClosed ? `${v.actualHz.toFixed(1)} Hz` : 'OFF';
    $('vfdBus').textContent = `${Math.round(v.dcBusV)} V`;
    $('vfdVac').textContent = `${v.outputVolts} V`;
    $('vfdAmp').textContent = `${v.outputAmps.toFixed(1)} A`;
    $('vfdAmp').style.color = v.outputAmps > 12 ? '#ef4444' : (v.outputAmps > 0.1 ? '#22c55e' : '#94a3b8');
    $('vfdRpm').textContent = String(v.motorRpm);
    $('vfdSto').textContent = stepInfo.safetyOk ? 'CLOSED' : 'OPEN!';
    $('vfdSto').style.color = stepInfo.safetyOk ? '#22c55e' : '#ef4444';
    $('vfdBox').textContent = String(sim.plc.counters.Box_Counter ? sim.plc.counters.Box_Counter.acc : 0);

    const fltText = e.vfdIgbtFried ? 'IGBT FRIED!' : (v.faulted ? v.faultCode : (!stepInfo.netStatus.vfdCommOk ? 'COMM LOSS' : (!stepInfo.safetyOk ? 'SAFE OFF' : 'NO FAULT')));
    $('vfdFlt').textContent = fltText;
    $('vfdFlt').style.color = fltText === 'NO FAULT' ? '#22c55e' : '#ef4444';

    // Safety Relay
    $('ch1Lbl').textContent = stepInfo.ch1Ok ? '24V' : '0V';
    $('ch1Lbl').style.color = stepInfo.ch1Ok ? '#22c55e' : '#ef4444';
    $('ch2Lbl').textContent = stepInfo.ch2Ok ? '24V' : '0V';
    $('ch2Lbl').style.color = stepInfo.ch2Ok ? '#22c55e' : '#ef4444';
    $('srStatus').textContent = e.discrepancyFault ? 'DISCREPANCY!' : (stepInfo.safetyOk ? 'K1/K2 ON' : (stepInfo.ch1Ok && stepInfo.ch2Ok ? 'NEED RESET' : 'TRIPPED'));
    $('srStatus').style.color = stepInfo.safetyOk ? '#22c55e' : (stepInfo.ch1Ok && stepInfo.ch2Ok ? '#22d3ee' : '#ef4444');
    $('btnEstop').classList.toggle('tripped', e.estopPressed);
    $('btnEstop').textContent = e.estopPressed ? 'E-STOP TRIPPED (2× 0V) — PULL' : 'E-STOP (2× NC) — PUSH';
    $('btnSafetyReset').classList.toggle('btn-amber', !stepInfo.safetyOk && stepInfo.ch1Ok && stepInfo.ch2Ok);

    // Physical Switch Buttons
    $('actMainDisc').textContent = `Main 480V Disc: ${e.mainDisconnectClosed ? 'CLOSED' : 'OPEN (OFF)'}`;
    $('actMainDisc').classList.toggle('btn-red', !e.mainDisconnectClosed);
    $('actLoto').textContent = `LOTO Lock: ${e.lotoApplied ? 'LOCKED ON' : 'OFF'}`;
    $('actLoto').classList.toggle('btn-amber', e.lotoApplied);
    $('actLocalDisc').textContent = `Local Motor Disc: ${e.localDisconnectClosed ? 'CLOSED' : 'OPEN'}`;
    $('actLocalDisc').classList.toggle('btn-red', !e.localDisconnectClosed);
    $('actMotorLeads').textContent = `Motor Leads on VFD: ${e.motorLeadsConnectedToVfd ? 'LANDED' : 'UNHOOKED'}`;
    $('actMotorLeads').classList.toggle('btn-green', !e.motorLeadsConnectedToVfd);
    $('actRepairCh1').style.display = e.ch1WireBroken ? 'inline-flex' : 'none';
    $('actRepairAnalog').style.display = e.analogWireBroken ? 'inline-flex' : 'none';
    $('actToggleJam').classList.toggle('btn-red', e.boxJammedOnPe);
    $('actToggleBrake').classList.toggle('btn-red', e.brakeLocked);

    // Draw 2.5D Industrial Conveyor + Safety Dual-Channel + Power Path Canvas
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Grid
    ctx.strokeStyle = 'rgba(148,163,184,0.05)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y < h; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

    ctx.font = 'bold 11px Consolas, monospace';

    // Dual-Channel Safety Wires (Top Left)
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('CH1 (NC):', 14, 24);
    ctx.strokeStyle = stepInfo.ch1Ok ? '#22c55e' : '#ef4444';
    ctx.lineWidth = 2.5;
    if (e.ch1WireBroken) {
      ctx.beginPath(); ctx.moveTo(84, 20); ctx.lineTo(148, 20); ctx.lineTo(156, 13); ctx.stroke();
      ctx.strokeStyle = '#475569';
      ctx.beginPath(); ctx.moveTo(176, 27); ctx.lineTo(184, 20); ctx.lineTo(248, 20); ctx.stroke();
      ctx.fillStyle = '#ef4444'; ctx.fillText('OPEN!', 256, 24);
    } else {
      ctx.beginPath(); ctx.moveTo(84, 20); ctx.lineTo(248, 20); ctx.stroke();
      ctx.fillStyle = stepInfo.ch1Ok ? '#22c55e' : '#ef4444'; ctx.fillText(stepInfo.ch1Ok ? '24V' : '0V', 256, 24);
    }

    ctx.fillStyle = '#94a3b8';
    ctx.fillText('CH2 (NC):', 14, 44);
    ctx.strokeStyle = stepInfo.ch2Ok ? '#22c55e' : '#ef4444';
    ctx.beginPath(); ctx.moveTo(84, 40); ctx.lineTo(248, 40); ctx.stroke();
    ctx.fillStyle = stepInfo.ch2Ok ? '#22c55e' : '#ef4444'; ctx.fillText(stepInfo.ch2Ok ? '24V' : '0V', 256, 44);

    // Power Path Strip (Top Right: Main Disc -> LOTO -> VFD -> Leads -> Local Disc -> Motor)
    const chips = [
      { lbl: e.mainDisconnectClosed ? '480V ON' : (e.lotoApplied ? 'LOTO LOCK' : '480V OFF'), col: e.lotoApplied ? '#f59e0b' : (e.mainDisconnectClosed ? '#22c55e' : '#ef4444') },
      { lbl: e.vfdIgbtFried ? 'IGBT FRIED!' : `BUS ${Math.round(v.dcBusV)}V`, col: e.vfdIgbtFried ? '#ef4444' : (v.dcBusV < 10 ? '#22c55e' : '#22d3ee') },
      { lbl: e.motorLeadsConnectedToVfd ? 'LEADS ON' : 'ISOLATED', col: e.motorLeadsConnectedToVfd ? '#94a3b8' : '#22c55e' },
      { lbl: e.localDisconnectClosed ? 'DISC ON' : 'DISC OPEN', col: e.localDisconnectClosed ? '#22c55e' : '#ef4444' },
    ];
    chips.forEach((c, i) => {
      const cx = 315 + i * 112;
      ctx.fillStyle = '#0f1623'; ctx.strokeStyle = c.col; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(cx, 10, 104, 34, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = c.col; ctx.fillText(c.lbl, cx + 10, 31);
    });

    // Photoeye PE_01 + Jam Timer bar
    const peX = sim.conv.peX;
    const peBlocked = sim.plc.bools.PE_01_Blocked;
    ctx.fillStyle = '#1e293b'; ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.5;
    ctx.fillRect(peX - 10, 62, 20, 20); ctx.strokeRect(peX - 10, 62, 20, 20);
    ctx.strokeStyle = peBlocked ? '#f59e0b' : '#ef4444';
    ctx.setLineDash([4, 4]); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(peX, 82); ctx.lineTo(peX, peBlocked ? 120 : 168); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = peBlocked ? '#f59e0b' : '#64748b';
    ctx.fillText(peBlocked ? 'PE_01: 1 (BLOCKED)' : 'PE_01: 0 (CLEAR)', peX + 14, 76);

    const jt = sim.plc.timers.Jam_Timer;
    if (jt && jt.acc > 50) {
      const pct = Math.min(1, jt.acc / (jt.preset || 4000));
      ctx.fillStyle = '#1e293b'; ctx.fillRect(peX + 14, 84, 130, 7);
      ctx.fillStyle = jt.dn ? '#ef4444' : '#f59e0b'; ctx.fillRect(peX + 14, 84, 130 * pct, 7);
    }

    // Conveyor Belt & Rollers
    const beltY = 168;
    ctx.fillStyle = '#1e293b'; ctx.strokeStyle = '#334155'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(22, beltY, w - 44, 34, 17); ctx.fill(); ctx.stroke();

    ctx.strokeStyle = (stepInfo.motorTurning && !e.boxJammedOnPe) ? '#22d3ee' : '#475569';
    ctx.lineWidth = 2;
    for (let bx = 40 + sim.conv.beltOffset; bx < w - 40; bx += 28) {
      ctx.beginPath(); ctx.moveTo(bx, beltY + 3); ctx.lineTo(bx + 7, beltY + 11); ctx.stroke();
    }
    for (let rx = 46; rx <= w - 46; rx += 58) {
      ctx.fillStyle = '#0f172a'; ctx.strokeStyle = '#64748b'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(rx, beltY + 17, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = stepInfo.motorTurning ? '#f59e0b' : '#475569';
      ctx.beginPath();
      ctx.moveTo(rx, beltY + 17);
      ctx.lineTo(rx + Math.cos(sim.conv.rollerAngle) * 8, beltY + 17 + Math.sin(sim.conv.rollerAngle) * 8);
      ctx.stroke();
    }

    // Boxes
    sim.conv.boxes.forEach((b, idx) => {
      const by = beltY - b.h;
      const jammed = e.boxJammedOnPe && idx === 0;
      ctx.fillStyle = jammed ? '#3b1515' : '#292218';
      ctx.strokeStyle = jammed ? '#ef4444' : '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(b.x, by, b.w, b.h, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f8fafc'; ctx.fillRect(b.x + 8, by + 7, b.w - 16, 12);
      ctx.fillStyle = '#0f172a'; ctx.font = 'bold 9px Consolas, monospace';
      ctx.fillText(jammed ? 'JAMMED!' : b.label, b.x + 11, by + 16);
    });

    // Bottom Live Diagnostic Line
    ctx.font = 'bold 11px Consolas, monospace';
    let foot = 'CONVEYOR READY — PRESS PB_START';
    let fcol = '#94a3b8';
    if (e.vfdIgbtFried) { foot = 'URSADRIVE 500 IGBTs FRIED ($5,000 SMOKE TEST) — RESTART MISSION TO REPLACE DRIVE'; fcol = '#ef4444'; }
    else if (!e.mainDisconnectClosed) { foot = `MAIN 480V DISCONNECT OPEN (${e.lotoApplied ? 'LOCKED OUT' : 'NOT LOCKED'}) | DC BUS: ${Math.round(v.dcBusV)}VDC`; fcol = '#f59e0b'; }
    else if (!stepInfo.netStatus.vfdCommOk) { foot = 'ETHERNET/IP COMM LOSS TO VFD — CHECK LAYER 2 NETWORK CABLES & SUBNET'; fcol = '#ef4444'; }
    else if (!stepInfo.safetyOk) { foot = 'CAT-3 SAFETY RELAY OPEN — HARDWIRED VFD STO DROPPED MOTOR TORQUE'; fcol = '#ef4444'; }
    else if (!e.localDisconnectClosed && v.actualHz > 1) { foot = `LOCAL MOTOR DISCONNECT OPEN! VFD: ${v.actualHz.toFixed(1)}Hz | AMPS: 0.0A | MOTOR: 0 RPM`; fcol = '#f59e0b'; }
    else if (e.brakeLocked && v.actualHz > 1) { foot = `LOCKED MOTOR BRAKE! LOCKED ROTOR CURRENT: ${v.outputAmps.toFixed(1)}A (OL-07 TRIPPING...)`; fcol = '#ef4444'; }
    else if (stepInfo.motorTurning) { foot = `MOTOR RUNNING: ${v.motorRpm} RPM | ${v.outputAmps.toFixed(1)}A | 4-20mA LOOP: ${ma.toFixed(2)} mA`; fcol = '#22c55e'; }
    ctx.fillStyle = fcol;
    ctx.fillText(foot, 22, 228);
  }

  return { renderPlant };
}
