// Extra plant scenes (ISA-101 matte dark, 1000 x 260 logical space): Dumper, Wiring/LOTO, Sorter Quest
import { wiringSafeToTouch } from '../core/store.js';

const C = {
  panel: '#151922', deep: '#0f1217', edge: '#2c3340', steel: '#4b5563',
  text: '#d1d5db', dim: '#8b95a5', off: '#64748b',
  green: '#22c55e', amber: '#eab308', red: '#ef4444', blue: '#3b82f6', hi: '#60a5fa',
};

// ---------------------------------------------------------------------------
// Shared drawing helpers
// ---------------------------------------------------------------------------
function text(ctx, str, x, y, color = C.dim, size = 10, align = 'left') {
  ctx.fillStyle = color;
  ctx.font = `bold ${size}px Consolas, monospace`;
  ctx.textAlign = align;
  ctx.fillText(str, x, y);
  ctx.textAlign = 'left';
}

function box(ctx, x, y, w, h, stroke = C.edge, fill = C.panel, lw = 1.5) {
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5);
  ctx.fill();
  ctx.stroke();
}

function line(ctx, pts, color, width = 2) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

function dot(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

const hit = (hb, x, y, w, h) => Object.assign(hb, { x, y, w, h });
const outline = (ctx, sim, hb) => {
  const found = hb.find(h => h.id === sim.ui.selectedDevice);
  if (!found) return;
  ctx.strokeStyle = C.hi;
  ctx.lineWidth = 1.2;
  ctx.setLineDash([5, 3]);
  ctx.strokeRect(found.x - 3, found.y - 3, found.w + 6, found.h + 6);
  ctx.setLineDash([]);
};

// ---------------------------------------------------------------------------
// 1. BULK CART DUMPER
// ---------------------------------------------------------------------------
export function getDumperHitboxes(sim) {
  const d = sim.dumper;
  const toggleCord = () => { d.pullCordTripped = !d.pullCordTripped; };
  return [
    hit({ id: 'safety' }, 18, 14, 178, 40),
    hit({ id: 'dmp_gate', action: () => { d.gateClosed = !d.gateClosed; } }, 18, 62, 178, 38),
    hit({ id: 'dmp_cord', action: toggleCord }, 18, 108, 178, 38),
    hit({ id: 'dmp_dumper', action: () => { d.raiseBtnHoldMs = 1800; } }, 18, 154, 178, 38),
    hit({ id: 'dmp_cart', action: () => { d.cartInPlace = !d.cartInPlace; } }, 18, 200, 178, 38),
    hit({ id: 'dmp_cord', action: toggleCord }, 896, 170, 80, 54),
    hit({ id: 'dmp_dumper' }, 226, 14, 334, 224),
  ];
}

export function drawDumperScene(ctx, sim, stepInfo) {
  const d = sim.dumper;
  const t = sim.ui.tickTime;
  const bools = sim.plc.bools;
  const ok = stepInfo.safetyOk;
  const needsReset = !ok && stepInfo.ch1Ok && stepInfo.ch2Ok;

  // Left: safety status + controls
  box(ctx, 18, 14, 178, 40, ok ? C.green : C.red);
  dot(ctx, 30, 28, 4, ok ? C.green : C.red);
  text(ctx, 'CAT-3 SAFETY RELAY', 40, 31, C.text);
  text(ctx, ok ? 'K1/K2 ON • STO OK' : (needsReset ? 'PRESS SAFETY RESET' : 'TRIPPED • STO OPEN'),
    30, 46, ok ? C.green : (needsReset ? C.amber : C.red), 9.5);

  const button = (y, label, color) => {
    box(ctx, 18, y, 178, 38, color);
    dot(ctx, 31, y + 19, 4, color);
    text(ctx, label, 42, y + 23, C.text);
  };
  button(62, `SAFETY GATE: ${d.gateClosed ? 'CLOSED' : 'OPEN'}`, d.gateClosed ? C.green : C.red);
  button(108, `PULL-CORD: ${d.pullCordTripped ? 'TRIPPED' : 'OK'}`, d.pullCordTripped ? C.red : C.green);
  button(154, 'HOLD TO RAISE DUMPER', d.raiseBtnHoldMs > 0 ? C.amber : C.off);
  button(200, `CART IN PLACE: ${d.cartInPlace ? 'YES' : 'NO'}`, d.cartInPlace ? C.green : C.off);

  // Center: safety cage
  box(ctx, 226, 14, 334, 224, C.edge, C.deep);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  for (let x = 248; x < 560; x += 22) line(ctx, [[x, 16], [x, 236]], 'rgba(148, 163, 184, 0.12)', 1);

  // Hinged gate (left wall): swings out toward the operator when open
  const gate = d.gateClosed
    ? [[228, 54], [240, 54], [240, 230], [228, 230]]
    : [[228, 54], [201, 38], [201, 246], [228, 230]];
  ctx.fillStyle = 'rgba(234, 179, 8, 0.14)';
  ctx.beginPath();
  gate.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
  line(ctx, [...gate, gate[0]], C.amber, 2);
  dot(ctx, 228, 60, 2.5, C.text);
  dot(ctx, 228, 224, 2.5, C.text);
  box(ctx, 244, 42, 10, 16, C.steel);
  dot(ctx, 249, 50, 3.5, d.gateClosed ? C.green : C.red);
  text(ctx, d.gateClosed ? 'MAG SW: CLOSED' : 'MAG SW: GATE OPEN', 260, 54, d.gateClosed ? C.green : C.red, 9.5);
  text(ctx, `DUMPS: ${d.dumpCount}`, 550, 32, C.text, 12, 'right');

  // Base frame + hydraulic cylinder
  const px = 440;
  const py = 170;
  const rad = d.tiltDeg * Math.PI / 180;
  ctx.fillStyle = C.edge;
  ctx.fillRect(320, 218, 160, 10);
  line(ctx, [[px - 10, 218], [px, py]], C.steel, 10);
  const armX = px - 55 * Math.cos(rad);
  const armY = py - 55 * Math.sin(rad);
  line(ctx, [[360, 218], [armX, armY]], C.steel, 8);
  line(ctx, [[(360 + armX) / 2, (218 + armY) / 2], [armX, armY]], '#cbd5e1', 4);

  // Tilt cradle (pivot at right edge) carrying the bulk parcel cart
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(rad);
  line(ctx, [[-104, 0], [0, 0], [0, -74]], C.amber, 6);
  if (d.cartInPlace) {
    box(ctx, -94, -54, 84, 46, '#94a3b8', '#1f242e', 2);
    if (d.tiltDeg < 80) {
      ctx.fillStyle = '#8a6436';
      for (const [bx, by, bw, bh] of [[-88, -70, 26, 16], [-60, -74, 22, 20], [-36, -67, 24, 13]]) {
        ctx.fillRect(bx, by, bw, bh);
      }
    }
    dot(ctx, -82, -5, 4, C.off);
    dot(ctx, -22, -5, 4, C.off);
  }
  ctx.restore();
  dot(ctx, px, py, 5, C.text);

  // Cart_In_Place_PE
  const seen = d.cartInPlace && d.tiltDeg < 8;
  box(ctx, 300, 156, 14, 14, seen ? C.amber : C.steel);
  if (d.tiltDeg < 8) line(ctx, [[314, 163], [seen ? 346 : 436, 163]], seen ? C.amber : 'rgba(239, 68, 68, 0.5)', 1.5);
  text(ctx, `Cart_In_Place_PE=${bools.Cart_In_Place_PE ? 1 : 0}`, 250, 194, seen ? C.amber : C.dim, 9.5);
  text(ctx, `TILT ${Math.round(d.tiltDeg)}°  •  Dumper_Raise_Cmd=${bools.Dumper_Raise_Cmd ? 1 : 0}`,
    250, 210, bools.Dumper_Raise_Cmd ? C.green : C.dim, 9.5);

  // Right: outfeed conveyor
  const running = Boolean(stepInfo.motorTurning && ok);
  box(ctx, 585, 112, 390, 56, C.steel, C.deep, 2);
  const offset = running ? (t * 60) % 26 : 0;
  for (let x = 592 + offset; x < 970; x += 26) line(ctx, [[x, 117], [x, 163]], running ? 'rgba(96, 165, 250, 0.4)' : '#222733', 1.5);
  text(ctx, `OUTFEED CONVEYOR ${running ? 'RUNNING' : 'STOPPED'}`, 585, 102, running ? C.green : C.dim);
  if (d.cartInPlace && d.tiltDeg > 80) {
    ctx.fillStyle = '#8a6436';
    for (let i = 0; i < 4; i++) {
      const k = (t * 1.2 + i * 0.25) % 1;
      ctx.fillRect(525 + k * 100, 86 + k * k * 50, 20, 14);
    }
  }

  // Safety pull-cord along the side rail
  const cordY = 192;
  const sag = d.pullCordTripped ? 14 : 0;
  for (const x of [600, 700, 800]) line(ctx, [[x, 168], [x, cordY]], C.steel, 3);
  line(ctx, [[592, cordY], [600, cordY]], C.red, 3);
  const spring = [[600, cordY]];
  for (let i = 1; i <= 8; i++) spring.push([600 + i * 4, cordY + (i % 2 ? -5 : 5)]);
  spring.push([636, cordY]);
  line(ctx, spring, '#cbd5e1', 1.5);
  ctx.strokeStyle = C.red;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(636, cordY);
  ctx.quadraticCurveTo(766, cordY + sag * 2, 896, cordY);
  ctx.stroke();
  text(ctx, 'SAFETY PULL-CORD', 640, 214, C.red, 9.5);

  box(ctx, 896, 170, 80, 54, d.pullCordTripped ? C.red : C.amber, '#2a2410', 2);
  text(ctx, 'CORD SW', 904, 184, C.text, 9.5);
  dot(ctx, 964, 181, 4, d.pullCordTripped ? C.red : C.green);
  ctx.fillStyle = C.blue;
  ctx.fillRect(908, d.pullCordTripped ? 190 : 204, 16, d.pullCordTripped ? 20 : 6);
  text(ctx, d.pullCordTripped ? 'RESET' : 'OK', 932, 208, d.pullCordTripped ? C.hi : C.green, 9.5);

  if (d.raiseBtnHoldMs > 0 && !bools.Dumper_Raise_Cmd && sim.mode === 'RUN') {
    text(ctx, 'No Dumper_Raise_Cmd: ladder must drive it from Raise_Dumper_PB + guards', 585, 240, C.amber, 9.5);
  }
  outline(ctx, sim, getDumperHitboxes(sim));
}

// ---------------------------------------------------------------------------
// 2. VFD + KNIFE SWITCH LOTO + MOTOR + FAIL-SAFE SPRING BRAKE
// ---------------------------------------------------------------------------
function say(sim, msg, status) {
  sim.wiring.lastActionMsg = msg;
  sim.wiring.lastActionStatus = status;
}

function touchWires(sim, what, change) {
  if (!wiringSafeToTouch(sim)) {
    sim.wiring.liveWorkViolation = true;
    const why = sim.wiring.knifeSwitchClosed ? 'knife switch is CLOSED'
      : (!sim.wiring.lotoLocked ? 'no LOTO lock applied' : `DC bus still ${Math.round(sim.vfd.dcBusV)} V`);
    say(sim, `LIVE WORK VIOLATION: cannot touch ${what} (${why}).`, 'danger');
    return;
  }
  say(sim, change(), 'ok');
}

export function getWiringHitboxes(sim) {
  const w = sim.wiring;
  return [
    hit({ id: 'wir_knife', action: () => {
      if (w.lotoLocked) return say(sim, 'LOCKED OUT: remove the LOTO lock before closing the knife switch.', 'warn');
      w.knifeSwitchClosed = !w.knifeSwitchClosed;
      say(sim, w.knifeSwitchClosed ? 'Knife switch CLOSED. 480V applied.' : 'Knife switch OPEN. Apply LOTO and let the DC bus discharge.', 'info');
    } }, 95, 48, 96, 86),
    hit({ id: 'wir_knife', action: () => {
      if (w.knifeSwitchClosed) return say(sim, 'Open the knife switch before applying a LOTO lock.', 'warn');
      w.lotoLocked = !w.lotoLocked;
      say(sim, w.lotoLocked ? 'LOTO lock APPLIED. Verify DC bus < 10 V before touching wires.' : 'LOTO lock removed.', 'info');
    } }, 95, 148, 96, 36),
    hit({ id: 'wir_line', action: () => touchWires(sim, 'line L1-L2-L3', () => {
      w.lineWired = !w.lineWired;
      return `Line L1-L2-L3 ${w.lineWired ? 'landed' : 'removed'}.`;
    }) }, 200, 54, 96, 76),
    hit({ id: 'wir_vfd' }, 304, 38, 150, 148),
    hit({ id: 'wir_motor', action: () => touchWires(sim, 'motor T1-T2-T3', () => {
      w.motorWired = !w.motorWired;
      return `Motor leads T1-T2-T3 ${w.motorWired ? 'landed' : 'removed'}.`;
    }) }, 462, 54, 126, 76),
    hit({ id: 'wir_motor', action: () => touchWires(sim, 'motor phases', () => {
      w.phasesSwapped = !w.phasesSwapped;
      return `T1 and T2 ${w.phasesSwapped ? 'SWAPPED' : 'restored'}. Restore power and check rotation.`;
    }) }, 462, 148, 126, 36),
    hit({ id: 'wir_motor' }, 600, 48, 142, 120),
    hit({ id: 'wir_brake' }, 760, 38, 216, 148),
    hit({ id: 'wir_brake', action: () => touchWires(sim, 'brake coil', () => {
      w.brakeWired = !w.brakeWired;
      return `Brake coil ${w.brakeWired ? 'wired to BR1' : 'disconnected (spring stays locked)'}.`;
    }) }, 760, 194, 216, 36),
  ];
}

export function drawWiringScene(ctx, sim, stepInfo) {
  const w = sim.wiring;
  const v = sim.vfd;
  const live = w.knifeSwitchClosed;
  const lineLive = live && w.lineWired;
  const driving = Boolean(lineLive && stepInfo.safetyOk && v.actualHz > 0.5 && !v.faulted);
  const released = Boolean(stepInfo.brakeReleased);
  const phase = (on) => (on ? C.amber : C.steel);
  const ys = [68, 92, 116];

  text(ctx, '3-PHASE VFD • KNIFE SWITCH LOTO • MOTOR • FAIL-SAFE BRAKE', 18, 20, C.text, 11);
  text(ctx, '480V 3Φ', 18, 40, C.dim);
  ys.forEach((y, i) => {
    text(ctx, `L${i + 1}`, 60, y + 3, C.amber);
    line(ctx, [[76, y], [95, y]], C.amber);
  });

  // Knife disconnect
  box(ctx, 95, 48, 96, 86, live ? C.amber : C.green);
  text(ctx, '480V KNIFE SW', 143, 60, C.text, 9.5, 'center');
  ys.forEach(y => {
    dot(ctx, 116, y + 4, 3, C.amber);
    dot(ctx, 166, y + 4, 3, phase(live));
    line(ctx, [[116, y + 4], live ? [166, y + 4] : [154, y - 10]], '#cbd5e1', 3);
  });
  text(ctx, live ? 'CLOSED' : 'OPEN (OFF)', 143, 131, live ? C.amber : C.green, 9.5, 'center');
  box(ctx, 95, 148, 96, 36, w.lotoLocked ? C.red : C.edge, w.lotoLocked ? '#3a1618' : C.panel);
  text(ctx, w.lotoLocked ? 'LOTO LOCKED' : 'LOTO LOCK', 143, 170, w.lotoLocked ? C.red : C.dim, 10, 'center');

  // Line conductors
  box(ctx, 200, 54, 96, 76, w.lineWired ? C.edge : C.red);
  ys.forEach(y => {
    line(ctx, [[191, y], [200, y]], phase(live));
    if (w.lineWired) line(ctx, [[200, y], [304, y]], phase(live), 2.5);
    else {
      line(ctx, [[200, y], [232, y]], phase(live), 2.5);
      line(ctx, [[264, y], [304, y]], C.steel, 2.5);
    }
  });
  text(ctx, w.lineWired ? 'LINE L1-L2-L3' : 'LINE OPEN', 248, 128, w.lineWired ? C.dim : C.red, 9.5, 'center');

  // UrsaDrive VFD
  box(ctx, 304, 38, 150, 148, driving ? C.green : C.steel, '#12161e', 2);
  text(ctx, 'UrsaDrive VFD', 379, 54, C.text, 11, 'center');
  box(ctx, 316, 62, 126, 34, C.edge, '#0a1a12');
  text(ctx, v.dcBusV > 50 ? `${v.actualHz.toFixed(1)} Hz` : 'OFF', 379, 85, v.dcBusV > 50 ? C.green : C.off, 17, 'center');
  text(ctx, `DC BUS ${Math.round(v.dcBusV)} V`, 316, 114, v.dcBusV >= 10 ? C.amber : C.green);
  text(ctx, v.faulted ? `FAULT ${v.faultCode}` : (stepInfo.safetyOk ? 'STO OK' : 'STO OPEN'),
    316, 130, v.faulted || !stepInfo.safetyOk ? C.red : C.dim);
  text(ctx, 'BRAKE RELAY', 316, 150);
  dot(ctx, 326, 166, 3, C.text);
  dot(ctx, 366, 166, 3, C.text);
  line(ctx, [[326, 166], driving ? [366, 166] : [362, 154]], driving ? C.green : C.off, 2.5);
  text(ctx, 'R1A/R1C', 376, 170, driving ? C.green : C.off, 9.5);

  // Motor leads T1-T2-T3
  box(ctx, 462, 54, 126, 76, w.motorWired ? C.edge : C.red);
  const out = [ys[0], ys[1], ys[2]];
  if (w.phasesSwapped) { out[0] = ys[1]; out[1] = ys[0]; }
  const motorColor = driving ? C.green : C.steel;
  ys.forEach((y, i) => {
    line(ctx, [[454, y], [480, y], [516, out[i]]], motorColor, 2.5);
    if (w.motorWired) line(ctx, [[516, out[i]], [600, out[i]]], motorColor, 2.5);
    else line(ctx, [[552, out[i]], [600, out[i]]], C.steel, 2.5);
    text(ctx, `T${i + 1}`, 466, y - 3, C.dim, 9);
  });
  text(ctx, w.motorWired ? 'MOTOR T1-T2-T3' : 'LEADS OPEN', 525, 128, w.motorWired ? C.dim : C.red, 9.5, 'center');
  box(ctx, 462, 148, 126, 36, w.phasesSwapped ? C.amber : C.edge);
  text(ctx, 'SWAP T1 ↔ T2', 525, 170, w.phasesSwapped ? C.amber : C.text, 10, 'center');

  // Motor + shaft
  const turning = Boolean(stepInfo.motorEnergized && released);
  const rev = w.rotationDir === -1;
  const color = turning ? (rev ? C.amber : C.green) : C.red;
  box(ctx, 600, 48, 142, 120, color, '#161a22', 2);
  text(ctx, '3Φ INDUCTION MOTOR', 671, 61, C.text, 9.5, 'center');
  ctx.strokeStyle = C.steel;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(671, 106, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.save();
  ctx.translate(671, 106);
  ctx.rotate(w.motorShaftAngle);
  line(ctx, [[0, 0], [0, -28]], color, 4);
  line(ctx, [[-7, -19], [0, -29], [7, -19]], color, 3);
  ctx.restore();
  dot(ctx, 671, 106, 5, C.text);
  text(ctx, turning ? (rev ? 'REVERSE (CCW!)' : 'FORWARD (CW)') : (released ? '0 RPM' : 'BRAKE LOCKED / 0 RPM'),
    671, 158, color, 10.5, 'center');
  line(ctx, [[742, 106], [760, 106]], '#94a3b8', 7);

  // Fail-safe spring brake + rectifier
  box(ctx, 760, 38, 216, 148, released ? C.green : C.red, '#12161e', 2);
  text(ctx, 'FAIL-SAFE SPRING BRAKE', 868, 53, C.text, 10, 'center');
  const coil = released ? C.green : C.off;
  const feed = driving && w.brakeWired ? C.amber : C.steel;
  box(ctx, 772, 66, 46, 36, C.steel);
  text(ctx, 'BR1', 795, 82, C.text, 10, 'center');
  text(ctx, 'AC→DC', 795, 95, C.dim, 9, 'center');
  if (w.brakeWired) line(ctx, [[818, 84], [842, 84]], feed, 2.5);
  else {
    line(ctx, [[818, 84], [826, 84]], feed, 2.5);
    text(ctx, '✕', 834, 88, C.red, 12, 'center');
  }
  for (let i = 0; i < 5; i++) {
    ctx.strokeStyle = coil;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(848 + i * 10, 84, 6, Math.PI, 0);
    ctx.stroke();
  }
  // Armature is pulled toward the coil when powered, spring pushes it onto the disc otherwise
  const armY = released ? 100 : 112;
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(842, armY, 56, 7);
  line(ctx, [[910, 68], [904, 74], [916, 80], [904, 86], [916, 92], [904, 98], [910, armY + 4], [898, armY + 4]], '#cbd5e1', 1.6);
  ctx.fillStyle = released ? C.steel : C.red;
  ctx.fillRect(832, 119, 76, 8);
  text(ctx, 'DISC', 916, 126, C.dim, 9);
  text(ctx, '0V = SPRING LOCKED', 772, 150, released ? C.off : C.red, 10.5);
  text(ctx, 'POWERED = RELEASED', 772, 167, released ? C.green : C.off, 10.5);
  text(ctx, w.brakeWired ? 'COIL WIRED' : 'COIL UNWIRED', 964, 180, w.brakeWired ? C.dim : C.red, 9, 'right');
  box(ctx, 760, 194, 216, 36, w.brakeWired ? C.green : C.red);
  text(ctx, `WIRE BRAKE COIL: ${w.brakeWired ? 'WIRED' : 'OPEN'}`, 868, 216, C.text, 10, 'center');

  text(ctx, wiringSafeToTouch(sim) ? 'SAFE TO TOUCH WIRES' : 'DO NOT TOUCH WIRES', 18, 216,
    wiringSafeToTouch(sim) ? C.green : C.amber, 11);
  if (w.liveWorkViolation) text(ctx, '⚠ LIVE-WORK VIOLATION LOGGED', 200, 216, C.red, 11);

  const statusColor = { info: C.text, ok: C.green, warn: C.amber, danger: C.red }[w.lastActionStatus] || C.text;
  box(ctx, 18, 236, 958, 20, statusColor === C.text ? C.edge : statusColor, C.deep);
  text(ctx, w.lastActionMsg, 28, 250, statusColor, 10);
  outline(ctx, sim, getWiringHitboxes(sim));
}

// ---------------------------------------------------------------------------
// 3. MINI BARCODE SORTER SHIFT QUEST
// ---------------------------------------------------------------------------
export function getQuestHitboxes(sim) {
  const q = sim.quest;
  const repair = (key, msg) => () => {
    if (!q[key]) return;
    q[key] = false;
    q.log.push(msg);
    if (q.log.length > 8) q.log.splice(0, q.log.length - 8);
  };
  return [
    hit({ id: 'qst_infeed', action: repair('singulatorFault', 'REPAIRED: Singulator speed ratio restored, parcel gap OK') }, 22, 126, 178, 64),
    hit({ id: 'qst_scan', action: repair('scannerFault', 'REPAIRED: SCAN_01 lens cleaned, reads restored') }, 222, 104, 96, 102),
    hit({ id: 'qst_lane1', action: repair('lane1Fault', 'REPAIRED: Lane 1 pop-up transfer mechanism cleared') }, 450, 14, 78, 172),
    hit({ id: 'qst_lane2' }, 635, 14, 78, 172),
    hit({ id: 'qst_jp' }, 836, 126, 144, 66),
  ];
}

export function drawSorterQuestScene(ctx, sim) {
  const q = sim.quest;
  const t = sim.ui.tickTime;
  const blink = Math.floor(t * 3) % 2 === 0;

  text(ctx, 'MINI BARCODE SORTER — SHIFT QUEST', 22, 24, C.text, 12);
  text(ctx, 'Click a faulted module to inspect & repair', 22, 40);

  // Main sorter belt
  box(ctx, 204, 130, 628, 56, C.steel, C.deep, 2);
  for (let x = 210 + (t * 135) % 26; x < 828; x += 26) line(ctx, [[x, 135], [x, 181]], 'rgba(96, 165, 250, 0.3)', 1.5);

  // 90° transfer spurs
  const lane = (x, name, code, count, fault) => {
    box(ctx, x, 14, 78, 116, fault ? C.red : C.steel, C.panel, 2);
    for (let y = 56; y < 128; y += 12) line(ctx, [[x + 8, y], [x + 70, y]], '#252c38', 3);
    box(ctx, x, 130, 78, 56, fault ? C.red : C.green, 'rgba(8, 10, 14, 0.85)');
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = fault ? '#3a1618' : '#163524';
      ctx.fillRect(x + 10 + i * 17, 134, 8, 48);
    }
    text(ctx, `${name} ${code} 90°`, x + 39, 27, C.text, 9.5, 'center');
    text(ctx, `${code}: ${count}`, x + 39, 43, fault ? C.red : C.green, 11, 'center');
    if (fault) {
      text(ctx, 'MECH JAM', x + 39, 92, blink ? C.red : C.amber, 11, 'center');
      text(ctx, '(FAIL-TO-', x + 39, 106, C.red, 9.5, 'center');
      text(ctx, 'DIVERT!)', x + 39, 118, C.red, 9.5, 'center');
    }
  };
  lane(450, 'LANE 1', 'ATL', q.sortedL1, q.lane1Fault);
  lane(635, 'LANE 2', 'DAL', q.sortedL2, false);

  // Infeed singulator
  const sf = q.singulatorFault;
  box(ctx, 22, 126, 178, 64, sf ? (blink ? C.red : C.amber) : C.steel, C.panel, 2);
  text(ctx, 'INFEED SINGULATOR', 111, 120, C.dim, 10, 'center');
  for (let x = 30 + (t * 90) % 24; x < 194; x += 24) line(ctx, [[x, 134], [x, 182]], '#252c38', 1.5);

  // End chute
  box(ctx, 836, 126, 144, 66, C.amber, '#1f1b10');
  text(ctx, 'JACKPOT /', 908, 146, C.amber, 11, 'center');
  text(ctx, 'PROBLEM SOLVE', 908, 160, C.amber, 11, 'center');
  text(ctx, `JP: ${q.jackpotCount}`, 908, 182, C.text, 12, 'center');

  // Parcels (x = centre; y goes negative up a spur)
  for (const p of q.packages) {
    const unread = p.scratched || p.scanResult === 'NO-READ' || p.scanResult === 'MULTI-READ';
    const label = unread ? '???' : p.dest;
    const y = 158 + p.y;
    box(ctx, p.x - 21, y - 16, 42, 32, p.failedDivert || unread ? C.amber : (p.divertingLane ? C.green : '#b48246'), '#2c241b', 1.8);
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(p.x - 15, y - 8, 30, 16);
    text(ctx, label, p.x, y + 4, '#0f172a', 11, 'center');
  }

  if (sf) {
    box(ctx, 26, 82, 170, 30, C.red, '#3a1618');
    text(ctx, 'GAP FAULT (MULTI-READ!)', 111, 101, blink ? C.red : C.amber, 10, 'center');
  }

  // Barcode tunnel SCAN_01 (frame drawn over the belt so parcels pass through)
  const cf = q.scannerFault;
  box(ctx, 222, 104, 96, 102, cf ? (blink ? C.red : C.amber) : C.hi, 'rgba(21, 25, 34, 0.35)', 2);
  line(ctx, [[270, 130], [270, 186]], cf ? 'rgba(234, 179, 8, 0.5)' : C.red, 1.5 + Math.abs(Math.sin(t * 9)));
  text(ctx, 'SCAN_01', 270, 118, C.text, 10, 'center');
  if (cf) {
    text(ctx, 'LENS DIRTY', 270, 90, C.red, 10, 'center');
    text(ctx, '(NO-READ!)', 270, 101, C.amber, 10, 'center');
  }

  // Live event log
  box(ctx, 20, 198, 804, 54, C.edge, '#0a0c10');
  text(ctx, 'LIVE SORTER EVENT LOG', 814, 209, C.off, 9, 'right');
  q.log.slice(-3).forEach((entry, i) => {
    const color = /FAIL-TO-DIVERT/.test(entry) ? C.red
      : (/MULTI-READ|NO-READ/.test(entry) ? C.amber : (/SORTED|REPAIRED/.test(entry) ? C.green : C.dim));
    text(ctx, entry, 28, 220 + i * 13, color, 10);
  });
  outline(ctx, sim, getQuestHitboxes(sim));
}

// ---------------------------------------------------------------------------
// 4. DATA CENTER COOLING: N+1 CRAH UNITS + EVAPORATIVE COOLING TOWER
// ---------------------------------------------------------------------------
function fan(ctx, x, y, r, angle, color) {
  ctx.strokeStyle = C.steel;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const a = angle + i * Math.PI / 2;
    line(ctx, [[x, y], [x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4)]], color, 4);
  }
  dot(ctx, x, y, 3.5, C.text);
}

export function getDatacenterHitboxes(sim) {
  const dc = sim.datacenter;
  return [
    hit({ id: 'safety' }, 18, 14, 178, 40),
    hit({ id: 'dc_crah1', action: () => { dc.crah1AirflowDamperOpen = !dc.crah1AirflowDamperOpen; } }, 18, 62, 178, 40),
    hit({ id: 'dc_load', action: () => { dc.heatLoadHigh = !dc.heatLoadHigh; } }, 18, 110, 178, 40),
    hit({ id: 'dc_basin', action: () => { dc.basinLevelPct = Math.max(15, dc.basinLevelPct - 25); } }, 18, 158, 178, 38),
    hit({ id: 'dc_crah1' }, 222, 36, 170, 92),
    hit({ id: 'dc_crah2' }, 222, 138, 170, 92),
    hit({ id: 'dc_hall' }, 402, 36, 180, 194),
    hit({ id: 'dc_tower' }, 612, 14, 366, 224),
  ];
}

export function drawDatacenterScene(ctx, sim, stepInfo) {
  const dc = sim.datacenter;
  const { bools, reals } = sim.plc;
  const ok = stepInfo.safetyOk;
  const needsReset = !ok && stepInfo.ch1Ok && stepInfo.ch2Ok;

  // Left: safety status + field controls
  box(ctx, 18, 14, 178, 40, ok ? C.green : C.red);
  dot(ctx, 30, 28, 4, ok ? C.green : C.red);
  text(ctx, 'CAT-3 SAFETY RELAY', 40, 31, C.text);
  text(ctx, ok ? 'K1/K2 ON • STO OK' : (needsReset ? 'PRESS SAFETY RESET' : 'TRIPPED • STO OPEN'),
    30, 46, ok ? C.green : (needsReset ? C.amber : C.red), 9.5);

  const button = (y, h, label, color) => {
    box(ctx, 18, y, 178, h, color);
    dot(ctx, 31, y + h / 2, 4, color);
    text(ctx, label, 42, y + h / 2 + 4, C.text);
  };
  const damper = dc.crah1AirflowDamperOpen;
  button(62, 40, `CRAH_1 AIRFLOW: ${damper ? 'OK' : 'BELT BROKEN'}`, damper ? C.green : C.red);
  button(110, 40, `IT HEAT LOAD: ${dc.heatLoadHigh ? 'PEAK' : 'NORMAL'}`, dc.heatLoadHigh ? C.amber : C.green);
  button(158, 38, 'DRAIN BASIN (-25%)', C.blue);

  // Center: data hall cold aisle
  box(ctx, 214, 14, 376, 224, C.edge, C.deep);
  text(ctx, 'DATA HALL — COLD AISLE', 222, 29, C.text, 11);

  const crah = (y, name, running, spinning, angle, proofText, proofColor, fault) => {
    box(ctx, 222, y, 170, 92, fault ? C.red : (spinning ? C.green : C.steel));
    text(ctx, name, 230, y + 15, C.text);
    fan(ctx, 258, y + 52, 26, angle, spinning ? C.green : C.off);
    text(ctx, `Run_Cmd=${running ? 1 : 0}`, 292, y + 42, running ? C.green : C.dim, 9.5);
    text(ctx, proofText, 292, y + 58, proofColor, 9.5);
    text(ctx, spinning ? 'SUPPLY AIR →' : 'NO AIRFLOW', 292, y + 76, spinning ? C.hi : C.off, 9.5);
  };
  const air1 = Boolean(ok && bools.CRAH_1_Run_Cmd && damper);
  const air2 = Boolean(ok && bools.CRAH_2_Run_Cmd);
  crah(36, 'CRAH_1 LEAD', bools.CRAH_1_Run_Cmd, air1, dc.fanAngle1,
    `ΔP Airflow_OK=${bools.CRAH_1_Airflow_OK ? 1 : 0}`, bools.CRAH_1_Airflow_OK ? C.green : C.red, bools.CRAH_1_Fault);
  crah(138, 'CRAH_2 STANDBY N+1', bools.CRAH_2_Run_Cmd, air2, dc.fanAngle2,
    air2 ? 'BACKUP ACTIVE' : 'STANDING BY', air2 ? C.amber : C.dim, false);

  const hot = bools.DC_High_Temp_Alarm;
  box(ctx, 402, 36, 180, 194, hot ? C.red : C.steel);
  text(ctx, 'SERVER RACK COLD AISLE', 492, 52, C.text, 10, 'center');
  for (let r = 0; r < 4; r++) {
    const x = 414 + r * 40;
    box(ctx, x, 62, 34, 92, C.edge, C.deep);
    for (let u = 0; u < 8; u++) {
      line(ctx, [[x + 5, 71 + u * 11], [x + 22, 71 + u * 11]], C.steel, 3);
      dot(ctx, x + 28, 71 + u * 11, 1.8, hot ? C.red : (dc.heatLoadHigh ? C.amber : C.green));
    }
  }
  text(ctx, `${reals.Supply_Temp_F.toFixed(1)} °F`, 492, 183, hot ? C.red : C.hi, 22, 'center');
  text(ctx, 'Supply_Temp_F', 492, 197, C.dim, 9.5, 'center');
  text(ctx, `DC_High_Temp_Alarm=${hot ? 1 : 0}`, 492, 219, hot ? C.red : C.dim, 10, 'center');

  // Right: evaporative cooling tower + sump basin
  box(ctx, 612, 14, 366, 224, C.edge, C.deep);
  text(ctx, 'EVAPORATIVE COOLING TOWER', 620, 29, C.text, 11);
  const fanHigh = Boolean(bools.Tower_Fan_High_Cmd && ok);
  box(ctx, 634, 80, 140, 90, C.steel, C.panel, 2);
  fan(ctx, 704, 56, 22, dc.towerFanAngle, fanHigh ? C.green : C.off);
  for (let y = 92; y < 128; y += 9) line(ctx, [[642, y], [766, y]], '#252c38', 3);
  for (let i = 0; i < 9; i++) {
    const k = (sim.ui.tickTime * 1.4 + i * 0.37) % 1;
    dot(ctx, 648 + i * 14, 130 + k * 36, 1.8, C.hi);
  }

  const level = Math.max(0, Math.min(100, reals.Basin_Level_Pct));
  const depth = 56 * level / 100;
  ctx.fillStyle = C.blue;
  ctx.fillRect(634, 232 - depth, 140, depth);
  box(ctx, 634, 176, 140, 56, C.steel, 'transparent', 2);
  for (const pct of [80, 30]) {
    const y = 232 - 56 * pct / 100;
    line(ctx, [[634, y], [786, y]], '#cbd5e1', 1);
  }
  text(ctx, `${level.toFixed(0)}%`, 704, 214, '#f8fafc', 16, 'center');

  text(ctx, `Condenser_Temp_F ${reals.Condenser_Temp_F.toFixed(1)} °F`, 800, 54,
    reals.Condenser_Temp_F >= 85 ? C.amber : C.text);
  text(ctx, `Tower_Fan_High_Cmd=${bools.Tower_Fan_High_Cmd ? 1 : 0}`, 800, 74, fanHigh ? C.green : C.dim);
  text(ctx, `Basin_Level_Pct ${level.toFixed(1)}%`, 800, 104, C.text);
  text(ctx, `Basin_High_LS (80%)=${bools.Basin_High_LS ? 1 : 0}`, 800, 190, bools.Basin_High_LS ? C.amber : C.dim);
  text(ctx, `Basin_Low_LS (30%)=${bools.Basin_Low_LS ? 1 : 0}`, 800, 218, bools.Basin_Low_LS ? C.amber : C.red);

  // Make-up water line into the basin
  const makeup = Boolean(bools.Tower_Makeup_Valve && ok);
  line(ctx, [[970, 130], [786, 130], [786, 184], [774, 184]], makeup ? C.blue : C.steel, 4);
  box(ctx, 868, 121, 18, 18, makeup ? C.green : C.steel);
  text(ctx, `Tower_Makeup_Valve=${bools.Tower_Makeup_Valve ? 1 : 0}`, 800, 155, makeup ? C.green : C.dim);

  outline(ctx, sim, getDatacenterHitboxes(sim));
}

// ---------------------------------------------------------------------------
// 5. DISCRETE MANUFACTURING: VISION INSPECTION + PNEUMATIC REJECT
// ---------------------------------------------------------------------------
export function getMfgHitboxes() {
  return [
    hit({ id: 'mfg_vision' }, 296, 76, 48, 112),
    hit({ id: 'mfg_reject' }, 344, 36, 104, 214),
    hit({ id: 'mfg_belt' }, 36, 126, 809, 56),
    hit({ id: 'mfg_chute' }, 852, 120, 126, 68),
  ];
}

export function drawMfgScene(ctx, sim, stepInfo) {
  const mfg = sim.mfg;
  const { bools } = sim.plc;
  const ok = stepInfo.safetyOk;
  const running = Boolean(ok && bools.Conv_Run_Cmd);
  const firing = Boolean(bools.Reject_Sol_Cmd && ok);

  text(ctx, 'VISION INSPECTION + PNEUMATIC REJECT CONVEYOR', 36, 24, C.text, 12);
  text(ctx, `INDEXING BELT ${running ? 'RUNNING' : 'STOPPED'} • STO ${ok ? 'OK' : 'OPEN'}`, 36, 42,
    running ? C.green : (ok ? C.dim : C.red));

  // Indexing belt
  box(ctx, 36, 126, 809, 56, C.steel, C.deep, 2);
  for (let x = 42 + mfg.beltOffset; x < 840; x += 26) {
    line(ctx, [[x, 131], [x, 177]], running ? 'rgba(96, 165, 250, 0.35)' : '#222733', 1.5);
  }

  // Good chute at the discharge end
  box(ctx, 852, 120, 126, 68, C.green, '#10251a');
  text(ctx, 'GOOD CHUTE', 915, 138, C.green, 11, 'center');
  text(ctx, `GOOD: ${mfg.goodShipped}`, 915, 158, C.text, 11, 'center');
  text(ctx, `ESCAPED BAD: ${mfg.badEscaped}`, 915, 176, mfg.badEscaped ? C.red : C.dim, 10, 'center');

  // Reject bin below the cylinder
  box(ctx, 344, 190, 104, 60, C.red, '#261215');
  text(ctx, 'REJECT BIN', 396, 214, C.red, 11, 'center');
  text(ctx, `REJECTED: ${mfg.badRejected}`, 396, 234, C.text, 11, 'center');

  // Parts (x = centre), hidden while still queued upstream or once inside the chute
  for (const p of mfg.parts) {
    if (p.x < 54 || p.x > 850) continue;
    const color = p.bad ? C.red : C.green;
    box(ctx, p.x - 18, 138, 36, 32, color, p.bad ? '#3a1618' : '#163524', 2);
    if (p.bad) {
      ctx.fillStyle = C.deep;
      ctx.beginPath();
      ctx.moveTo(p.x + 3, 137);
      ctx.lineTo(p.x + 10, 148);
      ctx.lineTo(p.x + 17, 137);
      ctx.fill();
    }
    text(ctx, p.bad ? 'DEFECT' : 'GOOD', p.x, 164, color, 9, 'center');
  }

  // Vision camera tunnel (drawn over the belt so parts pass through)
  const seen = bools.Part_Present_PE;
  box(ctx, 296, 76, 48, 112, seen ? C.amber : C.hi, 'rgba(21, 25, 34, 0.3)', 2);
  box(ctx, 308, 84, 24, 16, C.steel);
  dot(ctx, 320, 100, 4, bools.Part_Bad_Flag ? C.red : (seen ? C.green : C.off));
  if (seen) line(ctx, [[320, 104], [302, 134], [338, 134], [320, 104]], 'rgba(234, 179, 8, 0.7)', 1.2);
  text(ctx, 'VISION CAM', 320, 70, C.text, 10, 'center');
  text(ctx, `Part_Present_PE=${seen ? 1 : 0}`, 290, 204, seen ? C.amber : C.dim, 9.5, 'right');
  text(ctx, `Part_Bad_Flag=${bools.Part_Bad_Flag ? 1 : 0}`, 290, 220, bools.Part_Bad_Flag ? C.red : C.dim, 9.5, 'right');
  text(ctx, `Part_Good_Pulse=${bools.Part_Good_Pulse ? 1 : 0}`, 290, 236, bools.Part_Good_Pulse ? C.green : C.dim, 9.5, 'right');

  // Pneumatic reject cylinder: rod strokes down across the belt
  const stroke = 58 * Math.max(0, Math.min(1, mfg.pistonExt));
  box(ctx, 374, 54, 44, 66, firing ? C.amber : C.steel, C.panel, 2);
  line(ctx, [[396, 96], [396, 122 + stroke]], '#cbd5e1', 7);
  ctx.fillStyle = firing ? C.amber : C.off;
  ctx.fillRect(376, 118 + stroke, 40, 7);
  text(ctx, 'REJECT CYL', 396, 48, C.text, 10, 'center');
  text(ctx, `Reject_Sol_Cmd=${bools.Reject_Sol_Cmd ? 1 : 0}`, 428, 74, firing ? C.amber : C.dim);

  outline(ctx, sim, getMfgHitboxes(sim));
}
