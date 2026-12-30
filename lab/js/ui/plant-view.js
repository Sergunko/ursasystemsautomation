// Top-Down Singulator & Linear Sorter Plan View + Hardware & Virtual Meters UI
import { probeTestPoint } from '../core/electrical.js';
import { spawnParcel, MAX_PARCELS } from '../core/store.js';
import {
  drawDumperScene, getDumperHitboxes,
  drawWiringScene, getWiringHitboxes,
  drawSorterQuestScene, getQuestHitboxes,
  drawDatacenterScene, getDatacenterHitboxes,
  drawMfgScene, getMfgHitboxes,
} from './scenes-extra.js';

// Logical CAD Plan View space: 1000 x 260 (rendered with 1:1 uniform isotropic scale -> NEVER squishes!)
const LOGICAL_W = 1000;
const LOGICAL_H = 260;

const SCENES = {
  sorter: {
    option: 'Linear Sorter', device: 'vfd2',
    title: 'CELL 01 — TOP-DOWN SINGULATOR & LINEAR SORTER PLAN VIEW',
    hint: '(Click & hold any parcel to jam/drag • Click devices to inspect)',
  },
  tank: {
    option: 'Pump & Tank + Stacklight', device: 'tank',
    title: 'CELL 01 — PUMP & TANK LEVEL PROCESS + 3-TIER STACKLIGHT',
    hint: '(Click valves & Alarm_Active to test • Click devices to inspect)',
  },
  dumper: {
    option: 'Cart Dumper + Guards', device: 'dmp_dumper',
    title: 'CELL 01 — BULK CART DUMPER: GATE INTERLOCK + SAFETY PULL-CORD',
    hint: '(Click gate, pull-cord, raise & cart controls • Safety Reset after a trip)',
  },
  wiring: {
    option: 'VFD Wiring + LOTO', device: 'wir_vfd',
    title: 'CELL 01 — 3-PHASE VFD, KNIFE SWITCH LOTO, MOTOR & SPRING BRAKE',
    hint: '(Open knife switch → LOTO → DC bus < 10V, then click wiring)',
  },
  quest: {
    option: 'Sorter Shift Quest', device: 'qst_scan',
    title: 'CELL 01 — MINI BARCODE SORTER SHIFT QUEST',
    hint: '(Watch the event log • Click a faulted module to repair it)',
  },
  datacenter: {
    option: 'Data Center Cooling', device: 'dc_hall',
    title: 'CELL 01 — DATA CENTER COOLING: N+1 CRAH UNITS + COOLING TOWER',
    hint: '(Break the CRAH_1 belt, raise heat load or drain the basin • Click devices to inspect)',
  },
  manufacturing: {
    option: 'Vision Reject Line', device: 'mfg_vision',
    title: 'CELL 01 — VISION INSPECTION + PNEUMATIC REJECT CONVEYOR',
    hint: '(Watch good vs defect parts • Click devices to inspect)',
  },
};
const EXTRA_HITBOXES = {
  dumper: getDumperHitboxes, wiring: getWiringHitboxes, quest: getQuestHitboxes,
  datacenter: getDatacenterHitboxes, manufacturing: getMfgHitboxes,
};
const EXTRA_DRAW = {
  dumper: drawDumperScene, wiring: drawWiringScene, quest: drawSorterQuestScene,
  datacenter: drawDatacenterScene, manufacturing: drawMfgScene,
};

export function initPlantView(sim, onStateChanged) {
  const $ = id => document.getElementById(id);
  const viewport = $('plantViewport');
  const canvas = $('plantCanvas');
  const ctx = canvas.getContext('2d');

  let cssW = 960;
  let cssH = 256;
  let dpr = window.devicePixelRatio || 1;

  function syncCanvasSize() {
    const rect = viewport.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;
    cssW = rect.width;
    cssH = rect.height;
    dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => syncCanvasSize());
    ro.observe(viewport);
  }
  window.addEventListener('resize', syncCanvasSize);
  syncCanvasSize();

  // Hitboxes in 1000x260 logical space so clicking any device on the top-down drawing inspects it!
  const HITBOXES = [
    { id: 'safety', x: 18,  y: 12,  w: 175, h: 48 },
    { id: 'rio',    x: 208, y: 12,  w: 175, h: 48 },
    { id: 'vfd1',   x: 195, y: 206, w: 130, h: 44 },
    { id: 'pe1',    x: 356, y: 98,  w: 40,  h: 112 },
    { id: 'vfd2',   x: 505, y: 206, w: 145, h: 44 },
    { id: 'pe2',    x: 656, y: 98,  w: 40,  h: 112 },
    { id: 'divert', x: 696, y: 14,  w: 230, h: 202 },
  ];

  // Tank scene: valve / alarm toggles drawn on the canvas, plus device inspection
  const TANK_HITBOXES = [
    { id: 'safety', x: 18,  y: 14,  w: 176, h: 44 },
    { id: 'tank',   x: 18,  y: 72,  w: 174, h: 38, action: () => { sim.tank.inflowOpen = !sim.tank.inflowOpen; } },
    { id: 'tank',   x: 18,  y: 120, w: 174, h: 38, action: () => { sim.tank.drainOpen = !sim.tank.drainOpen; } },
    { id: 'tank',   x: 18,  y: 168, w: 174, h: 38, action: () => { sim.plc.bools.Alarm_Active = !sim.plc.bools.Alarm_Active; } },
    { id: 'tank',   x: 245, y: 34,  w: 210, h: 190 },
    { id: 'tank',   x: 515, y: 150, w: 80,  h: 100 },
  ];

  function getTransform() {
    const scale = Math.min(cssW / LOGICAL_W, cssH / LOGICAL_H);
    const ox = (cssW - LOGICAL_W * scale) * 0.5;
    const oy = (cssH - LOGICAL_H * scale) * 0.5;
    return { scale, ox, oy };
  }

  // Parcel click-and-hold / drag, plus device inspection
  let drag = null;    // { box, pointerId, offsetX }
  let pointer = null; // last hover position in logical space

  function toLogical(ev) {
    const rect = canvas.getBoundingClientRect();
    const { scale, ox, oy } = getTransform();
    return {
      lx: (ev.clientX - rect.left - ox) / scale,
      ly: (ev.clientY - rect.top - oy) / scale,
    };
  }

  function parcelAt(lx, ly) {
    if (sim.ui.scene !== 'sorter') return null;
    for (let i = sim.conv.boxes.length - 1; i >= 0; i--) {
      const b = sim.conv.boxes[i];
      const cy = 160 - b.h * 0.5 + (b.y || 0);
      if (lx >= b.x && lx <= b.x + b.w && ly >= cy && ly <= cy + b.h) return b;
    }
    return null;
  }

  function deviceAt(lx, ly) {
    const extra = EXTRA_HITBOXES[sim.ui.scene];
    const list = extra ? extra(sim) : (sim.ui.scene === 'tank' ? TANK_HITBOXES : HITBOXES);
    return list.find(hb => lx >= hb.x && lx <= hb.x + hb.w && ly >= hb.y && ly <= hb.y + hb.h);
  }

  function updateCursor() {
    let cursor = 'default';
    if (drag) cursor = 'grabbing';
    else if (pointer && parcelAt(pointer.lx, pointer.ly)) cursor = 'grab';
    else if (pointer && deviceAt(pointer.lx, pointer.ly)) cursor = 'pointer';
    canvas.style.cursor = cursor;
  }

  function releaseParcel(ev) {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    drag.box.held = false;
    drag = null;
    updateCursor();
  }

  canvas.style.touchAction = 'none'; // let touch drags move parcels instead of scrolling

  canvas.addEventListener('pointerdown', (ev) => {
    if (drag || ev.button !== 0) return;
    pointer = toLogical(ev);
    const box = parcelAt(pointer.lx, pointer.ly);
    if (box) {
      ev.preventDefault();
      box.held = true;
      box.diverting = false;
      box.y = 0;
      drag = { box, pointerId: ev.pointerId, offsetX: pointer.lx - box.x };
      canvas.setPointerCapture(ev.pointerId);
    } else {
      const hb = deviceAt(pointer.lx, pointer.ly);
      if (hb) {
        if (hb.action) hb.action();
        sim.ui.selectedDevice = hb.id;
        onStateChanged();
      }
    }
    updateCursor();
  });

  canvas.addEventListener('pointermove', (ev) => {
    pointer = toLogical(ev);
    if (drag && ev.pointerId === drag.pointerId) {
      drag.box.x = Math.max(18, Math.min(910, pointer.lx - drag.offsetX));
    }
    updateCursor();
  });

  canvas.addEventListener('pointerup', releaseParcel);
  canvas.addEventListener('pointercancel', releaseParcel);
  canvas.addEventListener('lostpointercapture', releaseParcel);
  canvas.addEventListener('pointerleave', () => { pointer = null; updateCursor(); });

  $('btnSpawnParcel').addEventListener('click', () => spawnParcel(sim));

  // Plant scene selector (built here if the page still ships the old two-button switch)
  if (!$('sceneSelect')) {
    const select = document.createElement('select');
    select.id = 'sceneSelect';
    select.className = 'btn btn-sm';
    select.setAttribute('aria-label', 'Plant scene');
    for (const [value, scene] of Object.entries(SCENES)) select.add(new Option(scene.option, value));
    document.querySelector('.scene-switch').replaceChildren(select);
  }
  // Add any registered scene the page's static dropdown doesn't list
  for (const [value, scene] of Object.entries(SCENES)) {
    const select = $('sceneSelect');
    if (![...select.options].some(o => o.value === value)) select.add(new Option(scene.option, value));
  }

  function syncSceneUi() {
    const scene = SCENES[sim.ui.scene] || SCENES.sorter;
    $('sceneSelect').value = sim.ui.scene;
    $('cellTitleTxt').textContent = scene.title;
    $('cellHintTxt').textContent = scene.hint;
  }
  function setScene(scene) {
    const key = SCENES[scene] ? scene : 'sorter';
    sim.ui.scene = key;
    if (drag) { drag.box.held = false; drag = null; }
    sim.ui.selectedDevice = SCENES[key].device;
    syncSceneUi();
    updateCursor();
    onStateChanged();
  }
  $('sceneSelect').addEventListener('change', () => setScene($('sceneSelect').value));
  // Initial sync only: onStateChanged is not usable until the other views exist
  syncSceneUi();

  // Virtual Test Instruments
  document.querySelectorAll('.tool-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      sim.elec.activeTool = btn.dataset.tool;
      document.querySelectorAll('.tool-btn').forEach(b => b.classList.toggle('active', b === btn));
      $('irVoltRow').style.display = sim.elec.activeTool === 'IR_TESTER' ? 'flex' : 'none';
      $('mrPoint').textContent = `INSTRUMENT: ${sim.elec.activeTool.replace('_', ' ')}`;
      $('mrVal').textContent = sim.elec.activeTool === 'HAND'
        ? 'Use Power & Wiring switches on the left, or pick a meter to probe terminals.'
        : 'Click any Panel Terminal Test Point on the right to measure.';
      $('meterReadout').className = 'meter-lcd';
    });
  });

  function syncIrBtns() {
    $('ir500').classList.toggle('btn-amber', sim.elec.irVoltage === 500);
    $('ir1000').classList.toggle('btn-amber', sim.elec.irVoltage === 1000);
  }
  $('ir500').addEventListener('click', () => { sim.elec.irVoltage = 500; syncIrBtns(); });
  $('ir1000').addEventListener('click', () => { sim.elec.irVoltage = 1000; syncIrBtns(); });
  syncIrBtns();

  document.querySelectorAll('.probe-pt').forEach(pt => {
    pt.addEventListener('click', () => {
      const res = probeTestPoint(sim, pt.dataset.probe);
      $('mrPoint').textContent = res.point;
      $('mrVal').textContent = res.value;
      $('meterReadout').className = 'meter-lcd ' + (res.status || '');
      onStateChanged();
    });
  });

  // Operator Bar Controls
  $('hzSlider').addEventListener('input', () => {
    sim.vfd.targetHz = Number($('hzSlider').value);
    $('hzRefLbl').textContent = `${sim.vfd.targetHz.toFixed(1)} Hz`;
  });

  $('btnStart').addEventListener('click', () => {
    sim.ui.pbStartHoldMs = 450;
  });

  if ($('btnFaultReset')) {
    $('btnFaultReset').addEventListener('click', () => {
      const jamTimer = sim.plc.timers.Jam_Timer;
      if (jamTimer && !sim.elec.boxJammedOnPe) {
        jamTimer.dn = false;
        jamTimer.acc = 0;
      }
      if (!sim.elec.brakeLocked && !sim.elec.vfdIgbtFried) {
        sim.vfd.faulted = false;
        sim.vfd.faultCode = 'NONE';
        sim.vfd.overloadAccumMs = 0;
      }
      onStateChanged();
    });
  }

  $('btnStop').addEventListener('pointerdown', () => { sim.ui.pbStopPressed = true; });
  $('btnStop').addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault(); // no page scroll while the button is held
    sim.ui.pbStopPressed = true;
  });
  $('btnStop').addEventListener('keyup', () => { sim.ui.pbStopPressed = false; });
  $('btnStop').addEventListener('blur', () => { sim.ui.pbStopPressed = false; });
  window.addEventListener('pointerup', () => { sim.ui.pbStopPressed = false; });
  window.addEventListener('pointercancel', () => { sim.ui.pbStopPressed = false; });

  $('btnEstop').addEventListener('click', () => {
    sim.elec.estopPressed = !sim.elec.estopPressed;
    if (sim.elec.estopPressed) sim.elec.safetyRelayLatched = false;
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

  // Hardware & Wiring Switches
  $('actMainDisc').addEventListener('click', () => {
    if (!sim.elec.mainDisconnectClosed && sim.elec.lotoApplied) {
      $('mrPoint').textContent = 'LOCKED OUT (LOTO)';
      $('mrVal').textContent = 'Remove your personal LOTO Lock before closing Main 480V Disconnect!';
      $('meterReadout').className = 'meter-lcd warn';
      return;
    }
    sim.elec.mainDisconnectClosed = !sim.elec.mainDisconnectClosed;
    onStateChanged();
  });

  $('actLoto').addEventListener('click', () => {
    if (sim.elec.mainDisconnectClosed) {
      $('mrPoint').textContent = 'LOTO SEQUENCE';
      $('mrVal').textContent = 'Open Main 480V Disconnect to OFF before applying your personal LOTO Lock!';
      $('meterReadout').className = 'meter-lcd warn';
      return;
    }
    sim.elec.lotoApplied = !sim.elec.lotoApplied;
    onStateChanged();
  });

  $('actLocalDisc').addEventListener('click', () => {
    if (sim.vfd.actualHz > 1.0 && sim.elec.mainDisconnectClosed) {
      sim.elec.audit.stoppedDriveBeforeDisconnect = false;
      $('mrPoint').textContent = 'SAFETY / DRIVE WARNING';
      $('mrVal').textContent = 'Always STOP the VFD (0 Hz) before operating a downstream motor disconnect!';
      $('meterReadout').className = 'meter-lcd danger';
    }
    sim.elec.localDisconnectClosed = !sim.elec.localDisconnectClosed;
    onStateChanged();
  });

  $('actMotorLeads').addEventListener('click', () => {
    if (sim.elec.mainDisconnectClosed || !sim.elec.lotoApplied || sim.vfd.dcBusV > 10) {
      $('mrPoint').textContent = 'HAZARDOUS ENERGY';
      $('mrVal').textContent = 'Open Main 480V Disconnect, apply your LOTO Lock, and let DC Bus discharge (<10V) before unhooking motor leads!';
      $('meterReadout').className = 'meter-lcd danger';
      return;
    }
    sim.elec.motorLeadsConnectedToVfd = !sim.elec.motorLeadsConnectedToVfd;
    onStateChanged();
  });

  $('actSensors24V').addEventListener('click', () => {
    sim.elec.sensors24VWired = !sim.elec.sensors24VWired;
    onStateChanged();
  });

  $('actDivertWire').addEventListener('click', () => {
    sim.elec.divertSolenoidWired = !sim.elec.divertSolenoidWired;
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

  function updateInspector(stepInfo) {
    const sel = sim.ui.selectedDevice || 'vfd2';
    const e = sim.elec;
    const v = sim.vfd;
    const ns = stepInfo.netStatus;
    let title = 'UrsaDrive VFD_2';
    let detail = '';

    if (sel === 'vfd1') {
      title = 'Singulator VFD_1';
      detail = `${sim.net.devices.vfd1.ip} • ${ns.vfd1CommOk ? 'ENET OK' : 'COMM LOSS'} • ${v.singulatorActualHz.toFixed(1)} Hz`;
    } else if (sel === 'vfd2') {
      title = 'Main Sorter VFD_2';
      const st = e.vfdIgbtFried ? 'IGBT FRIED' : (!e.localDisconnectClosed ? 'LOCAL DISC OPEN' : `${v.motorRpm} RPM`);
      detail = `${sim.net.devices.vfd2.ip} • ${ns.vfd2CommOk ? 'ENET OK' : 'COMM LOSS'} • ${v.actualHz.toFixed(1)} Hz • ${v.outputAmps.toFixed(1)} A • ${st}`;
    } else if (sel === 'pe1') {
      title = 'Photoeye PE_01 (Gap)';
      detail = !e.sensors24VWired ? 'NO 24VDC POWER!' : (!ns.rioCommOk ? 'RIO OFFLINE!' : `PLC Tag PE_01_Blocked = ${sim.plc.bools.PE_01_Blocked ? '1 (BLOCKED)' : '0 (CLEAR)'}`);
    } else if (sel === 'pe2') {
      title = 'Photoeye PE_02 (Divert)';
      detail = !e.sensors24VWired ? 'NO 24VDC POWER!' : (!ns.rioCommOk ? 'RIO OFFLINE!' : `PLC Tag PE_02_Blocked = ${sim.plc.bools.PE_02_Blocked ? '1 (BLOCKED)' : '0 (CLEAR)'}`);
    } else if (sel === 'divert') {
      title = 'Pop-Up Right-Angle Transfer';
      detail = !e.divertSolenoidWired ? 'SOLENOID UNWIRED!' : (!ns.rioCommOk ? 'RIO OFFLINE!' : `Divert_Sol_Cmd = ${sim.plc.bools.Divert_Sol_Cmd ? '1 (POPPED UP -> SPUR A)' : '0 (RECESSED -> LANE B)'}`);
    } else if (sel === 'tank') {
      title = 'TANK_01 / PUMP_1';
      detail = `Level ${sim.tank.levelPct.toFixed(1)}% • Low_LS=${sim.plc.bools.Tank_Low_LS ? 1 : 0} High_LS=${sim.plc.bools.Tank_High_LS ? 1 : 0} • Pump_Run_Cmd=${sim.plc.bools.Pump_Run_Cmd ? 1 : 0}`;
    } else if (sel === 'rio') {
      title = 'Remote I/O Block';
      detail = `${sim.net.devices.rio.ip} • ${ns.rioCommOk ? 'LINK OK' : 'OFFLINE'} • 24VDC Sensors: ${e.sensors24VWired ? 'OK' : 'OPEN'}`;
    } else if (sel === 'safety') {
      title = 'Cat-3 Safety Relay';
      detail = `CH1=${stepInfo.ch1Ok ? '24V' : '0V'} CH2=${stepInfo.ch2Ok ? '24V' : '0V'} • STO=${stepInfo.safetyOk ? 'CLOSED' : 'OPEN'}`;
    } else if (sel.startsWith('dc_') || sel.startsWith('mfg_')) {
      const b = sim.plc.bools;
      const dc = sim.datacenter;
      const mfg = sim.mfg;
      const n = tag => `${tag}=${b[tag] ? 1 : 0}`;
      [title, detail] = {
        dc_crah1: ['CRAH_1 (Lead)', `${n('CRAH_1_Run_Cmd')} • ${n('CRAH_1_Airflow_OK')} • ${n('CRAH_1_Fault')}`],
        dc_crah2: ['CRAH_2 (Standby N+1)', n('CRAH_2_Run_Cmd')],
        dc_hall: ['Data Hall Cold Aisle', `Supply ${dc.supplyTempF.toFixed(1)} °F • ${n('DC_High_Temp_Alarm')}`],
        dc_load: ['IT Heat Load', dc.heatLoadHigh ? 'PEAK' : 'NORMAL'],
        dc_basin: ['Tower Water Basin', `Level ${dc.basinLevelPct.toFixed(1)}% • ${n('Basin_Low_LS')} • ${n('Basin_High_LS')} • ${n('Tower_Makeup_Valve')}`],
        dc_tower: ['Evaporative Cooling Tower', `Condenser ${dc.condenserTempF.toFixed(1)} °F • ${n('Tower_Fan_High_Cmd')} • Basin ${dc.basinLevelPct.toFixed(1)}%`],
        mfg_vision: ['Vision Camera Tunnel', `${n('Part_Present_PE')} • ${n('Part_Bad_Flag')} • ${n('Part_Good_Pulse')}`],
        mfg_reject: ['Pneumatic Reject Cylinder', `${n('Reject_Sol_Cmd')} • Stroke ${Math.round(mfg.pistonExt * 100)}% • Rejected ${mfg.badRejected}`],
        mfg_belt: ['Indexing Belt', `${n('Conv_Run_Cmd')} • Parts ${mfg.parts.length}`],
        mfg_chute: ['Good Chute', `Good ${mfg.goodShipped} • Escaped Bad ${mfg.badEscaped}`],
      }[sel] || [title, detail];
    }
    $('inspectorTitle').textContent = title;
    $('inspectorDetail').textContent = detail;
  }

  let lastSyncedScene = null;
  function renderPlant(stepInfo) {
    syncCanvasSize();
    if (sim.ui.scene !== lastSyncedScene) {
      lastSyncedScene = sim.ui.scene;
      sim.ui.selectedDevice = (SCENES[sim.ui.scene] || SCENES.sorter).device;
      syncSceneUi();
    }
    const e = sim.elec;
    const v = sim.vfd;
    const ma = stepInfo.ma;

    // Top KPIs & Operator Bar
    $('kpiVfd1').textContent = e.mainDisconnectClosed ? `${v.singulatorActualHz.toFixed(1)} Hz` : 'OFF';
    $('kpiVfd2').textContent = e.mainDisconnectClosed ? `${v.actualHz.toFixed(1)} Hz` : 'OFF';
    $('kpiBus').textContent = `${Math.round(v.dcBusV)} VDC`;
    $('kpiAmps').textContent = `${v.outputAmps.toFixed(1)} A`;
    $('kpiSorted').textContent = `${sim.conv.divertedCount} / ${sim.conv.straightCount}`;

    $('btnEstop').classList.toggle('tripped', e.estopPressed);
    $('btnEstop').textContent = e.estopPressed ? 'E-STOP TRIPPED (PULL)' : 'E-STOP (2× NC)';
    $('btnSafetyReset').classList.toggle('needs-reset', !stepInfo.safetyOk && stepInfo.ch1Ok && stepInfo.ch2Ok);

    updateInspector(stepInfo);

    const beltFull = sim.conv.boxes.length >= MAX_PARCELS;
    $('btnSpawnParcel').disabled = beltFull;
    $('btnSpawnParcel').title = beltFull ? `Parcel limit reached (${MAX_PARCELS})` : 'Spawn a new parcel onto Bulk Infeed';
    updateCursor(); // parcels move under a stationary pointer

    // Hardware Tab Telemetry & Switch States
    $('plantAnalogLbl').textContent = `${ma.toFixed(2)} mA` + (ma < 3.6 ? ' (FAULT)' : '');
    $('plantAnalogLbl').style.color = ma < 3.6 ? '#ef4444' : '#e5e7eb';

    $('vfdHz').textContent = e.mainDisconnectClosed ? `${v.actualHz.toFixed(1)} Hz` : 'OFF';
    $('vfdBus').textContent = `${Math.round(v.dcBusV)} VDC`;
    $('vfdVac').textContent = `${v.outputVolts} VAC`;
    $('vfdAmp').textContent = `${v.outputAmps.toFixed(1)} A`;
    $('vfdAmp').style.color = v.outputAmps > 12 ? '#ef4444' : (v.outputAmps > 0.1 ? '#22c55e' : '#8b95a5');
    $('vfdRpm').textContent = String(v.motorRpm);
    $('vfdSto').textContent = stepInfo.safetyOk ? 'CLOSED' : 'OPEN';
    $('vfdSto').style.color = stepInfo.safetyOk ? '#22c55e' : '#ef4444';

    const fltText = e.vfdIgbtFried ? 'IGBT FRIED' : (v.faulted ? v.faultCode : (!stepInfo.netStatus.vfd2CommOk ? 'COMM LOSS' : (!stepInfo.safetyOk ? 'STO OPEN' : 'NO FAULT')));
    $('vfdFlt').textContent = fltText;
    $('vfdFlt').style.color = fltText === 'NO FAULT' ? '#22c55e' : '#ef4444';

    $('ch1Lbl').textContent = stepInfo.ch1Ok ? '24V' : '0V';
    $('ch1Lbl').style.color = stepInfo.ch1Ok ? '#22c55e' : '#ef4444';
    $('ch2Lbl').textContent = stepInfo.ch2Ok ? '24V' : '0V';
    $('ch2Lbl').style.color = stepInfo.ch2Ok ? '#22c55e' : '#ef4444';
    $('srStatus').textContent = e.discrepancyFault ? 'DISCREPANCY' : (stepInfo.safetyOk ? 'K1/K2 ON' : (stepInfo.ch1Ok && stepInfo.ch2Ok ? 'AWAIT RESET' : 'TRIPPED'));
    $('srStatus').style.color = stepInfo.safetyOk ? '#22c55e' : (stepInfo.ch1Ok && stepInfo.ch2Ok ? '#eab308' : '#ef4444');

    const setSw = (id, text, cls) => {
      const el = $(id);
      el.textContent = text;
      el.className = 'sw-btn' + (cls ? ' ' + cls : '');
    };
    setSw('actMainDisc', `Main 480V Disconnect: ${e.mainDisconnectClosed ? 'CLOSED' : 'OPEN (OFF)'}`, e.mainDisconnectClosed ? '' : 'off');
    setSw('actLoto', `Personal LOTO Lock: ${e.lotoApplied ? 'APPLIED' : 'OFF'}`, e.lotoApplied ? 'warn' : '');
    setSw('actLocalDisc', `Local Motor Disconnect (M2): ${e.localDisconnectClosed ? 'CLOSED' : 'OPEN'}`, e.localDisconnectClosed ? '' : 'off');
    setSw('actMotorLeads', `VFD_2 Motor Leads (T1-T3): ${e.motorLeadsConnectedToVfd ? 'LANDED' : 'ISOLATED (UNHOOKED)'}`, e.motorLeadsConnectedToVfd ? '' : 'safe');
    setSw('actSensors24V', `24VDC Field Sensors Power: ${e.sensors24VWired ? 'WIRED' : 'UNWIRED (OPEN)'}`, e.sensors24VWired ? '' : 'off');
    setSw('actDivertWire', `Divert Valve Solenoid Wire: ${e.divertSolenoidWired ? 'WIRED' : 'UNWIRED (OPEN)'}`, e.divertSolenoidWired ? '' : 'off');
    setSw('actToggleJam', `Parcel Jam on PE_01: ${e.boxJammedOnPe ? 'ACTIVE' : 'OFF'}`, e.boxJammedOnPe ? 'off' : '');
    setSw('actToggleBrake', `Motor Brake Locked: ${e.brakeLocked ? 'LOCKED' : 'OFF'}`, e.brakeLocked ? 'off' : '');

    $('actRepairCh1').style.display = e.ch1WireBroken ? 'block' : 'none';
    $('actRepairAnalog').style.display = e.analogWireBroken ? 'block' : 'none';

    // ========================================================================
    // DRAW TOP-DOWN 2D CAD / SCADA PLAN VIEW (1:1 UNIFORM SCALE, ZERO SQUISH)
    // ========================================================================
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#0c0e12';
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle 28px background CAD grid in screen space
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
    ctx.lineWidth = 1;
    for (let gx = 0; gx < cssW; gx += 28) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, cssH); ctx.stroke(); }
    for (let gy = 0; gy < cssH; gy += 28) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(cssW, gy); ctx.stroke(); }

    const { scale, ox, oy } = getTransform();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    const sel = sim.ui.selectedDevice || 'vfd2';
    const ns = stepInfo.netStatus;

    if (sim.ui.scene === 'tank') {
      drawTankScene(ctx, sim, stepInfo, sel === 'safety');
      ctx.restore();
      return;
    }
    const drawExtra = EXTRA_DRAW[sim.ui.scene];
    if (drawExtra) {
      drawExtra(ctx, sim, stepInfo);
      ctx.restore();
      return;
    }

    // --- 1. TOP-LEFT FIELD MODULES: CAT-3 SAFETY RELAY & REMOTE I/O BLOCK ---
    drawModuleBox(ctx, 18, 14, 174, 44, 'CAT-3 SAFETY RELAY',
      `CH1:${stepInfo.ch1Ok ? '24V' : '0V'} CH2:${stepInfo.ch2Ok ? '24V' : '0V'} STO:${stepInfo.safetyOk ? 'OK' : 'OPEN'}`,
      stepInfo.safetyOk ? '#22c55e' : '#ef4444', sel === 'safety');

    const rioOk = stepInfo.rioActive;
    drawModuleBox(ctx, 206, 14, 184, 44, 'REMOTE I/O (.1.15)',
      !ns.rioCommOk ? 'ENET/IP OFFLINE' : (!e.sensors24VWired ? '24VDC SENSORS OPEN' : '24VDC + ENET HEALTHY'),
      rioOk ? '#22c55e' : '#eab308', sel === 'rio');

    // Faint field I/O trunk lines from RIO to PE_01, PE_02 & Divert Solenoid
    ctx.strokeStyle = rioOk ? 'rgba(34, 197, 94, 0.25)' : 'rgba(234, 179, 8, 0.2)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(298, 58); ctx.lineTo(298, 82); ctx.lineTo(700, 82);
    ctx.moveTo(375, 82); ctx.lineTo(375, 114);
    ctx.moveTo(675, 82); ctx.lineTo(675, 114);
    ctx.stroke();
    ctx.setLineDash([]);

    // --- 2. TAKEAWAY SPUR A (strictly 90° to the sorter) ---
    ctx.fillStyle = '#141820';
    ctx.strokeStyle = '#333b4a';
    ctx.lineWidth = 2;
    ctx.fillRect(700, 14, 84, 114);
    ctx.strokeRect(700, 14, 84, 114);

    // Horizontal gravity rollers
    ctx.strokeStyle = '#252c38';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let ry = 24; ry < 124; ry += 13) {
      ctx.moveTo(705, ry);
      ctx.lineTo(779, ry);
    }
    ctx.stroke();

    ctx.fillStyle = '#8b95a5';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText(`SPUR A (90° TRANSFER: ${sim.conv.divertedCount})`, 794, 32);
    ctx.fillStyle = '#5c6472';
    ctx.font = '10px Consolas, monospace';
    ctx.fillText('GRAVITY TAKEAWAY', 794, 46);

    // --- 3. ZONE 1: BULK INFEED CHUTE (x = 18..122, y = 124..196) ---
    ctx.fillStyle = '#141820';
    ctx.strokeStyle = '#323946';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(18, 118);
    ctx.lineTo(122, 128);
    ctx.lineTo(122, 192);
    ctx.lineTo(18, 202);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#6b7280';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText('BULK INFEED', 28, 110);

    // --- 4. ZONE 2: SINGULATOR BELT (VFD_1 • 35 Hz) (x = 126..354, y = 128..192) ---
    drawTopDownBelt(ctx, 126, 128, 228, 64, sim.conv.beltOffset1, stepInfo.motor1Turning && !e.boxJammedOnPe);
    ctx.fillStyle = '#8b95a5';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText('SINGULATOR BELT (35 Hz)', 148, 118);

    // Singulator Drive Motor M1 / VFD_1 (bottom-mounted plan view)
    drawDriveHousing(ctx, 200, 206, 128, 40,
      'M1 • VFD_1 (.31)',
      !ns.vfd1CommOk ? 'COMM LOSS' : `${v.singulatorActualHz.toFixed(0)} Hz`,
      stepInfo.motor1Turning ? '#22c55e' : (!ns.vfd1CommOk ? '#ef4444' : '#64748b'),
      sel === 'vfd1');

    // --- 5. ZONE 3: MAIN SORTER BELT (VFD_2 • 60 Hz) (x = 364..955, y = 128..192) ---
    drawTopDownBelt(ctx, 364, 128, 591, 64, sim.conv.beltOffset2, stepInfo.motorTurning && !e.boxJammedOnPe);
    ctx.fillStyle = '#8b95a5';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.fillText('MAIN SORTER BELT (60 Hz)', 455, 118);
    ctx.fillText(`LANE B (STRAIGHT: ${sim.conv.straightCount}) →`, 828, 212);

    // Pop-up right-angle transfer embedded in the belt bed below Spur A
    drawPopUpDivertBed(ctx, 700, 132, 84, 56, sim.ui.tickTime * 60,
      stepInfo.divertActive, e.divertSolenoidWired, sel === 'divert');

    // Main Sorter Drive Motor M2 / VFD_2 (bottom-mounted plan view)
    const m2Status = e.vfdIgbtFried ? 'IGBT FRIED!'
      : (!e.localDisconnectClosed ? 'DISC OPEN (0A)'
        : (e.brakeLocked ? 'BRAKE LOCKED!'
          : (!ns.vfd2CommOk ? 'COMM LOSS' : `${v.actualHz.toFixed(0)} Hz • ${v.outputAmps.toFixed(1)}A`)));
    const m2Col = (e.vfdIgbtFried || e.brakeLocked || !ns.vfd2CommOk) ? '#ef4444'
      : (!e.localDisconnectClosed ? '#eab308' : (stepInfo.motorTurning ? '#22c55e' : '#64748b'));
    drawDriveHousing(ctx, 505, 206, 154, 40, 'M2 • VFD_2 (.30)', m2Status, m2Col, sel === 'vfd2');

    // --- 6. THRU-BEAM PHOTOEYES PE_01 (x=375) & PE_02 (x=675) ---
    drawTopDownPhotoeye(ctx, sim.conv.pe1X, 'PE_01', sim.plc.bools.PE_01_Blocked, rioOk, sel === 'pe1');
    drawTopDownPhotoeye(ctx, sim.conv.pe2X, 'PE_02', sim.plc.bools.PE_02_Blocked, rioOk, sel === 'pe2');

    // Jam Timer bar next to PE_01 when accumulating
    const jt = sim.plc.timers.Jam_Timer;
    if (jt && jt.acc > 40) {
      const pct = Math.min(1, jt.acc / (jt.preset || 4000));
      ctx.fillStyle = '#1f242d';
      ctx.fillRect(392, 98, 76, 6);
      ctx.fillStyle = jt.dn ? '#ef4444' : '#eab308';
      ctx.fillRect(392, 98, 76 * pct, 6);
    }

    // --- 7. PARCELS (TOP-DOWN CARTONS WITH SHIPPING LABELS) ---
    for (let i = 0; i < sim.conv.boxes.length; i++) {
      const b = sim.conv.boxes[i];
      if (b.x + b.w < 14 || b.x > 975) continue;
      const cx = b.x;
      const cy = 160 - b.h * 0.5 + (b.y || 0);
      const jammed = e.boxJammedOnPe && i === 0;

      ctx.save();
      // Kraft cardboard top-down box
      ctx.fillStyle = jammed ? '#3b1818' : '#2c241b';
      ctx.strokeStyle = b.held ? '#eab308' : (jammed ? '#ef4444' : (b.diverting ? '#22c55e' : '#b48246'));
      ctx.lineWidth = b.held ? 2.8 : 1.8;
      ctx.beginPath();
      ctx.roundRect(cx, cy, b.w, b.h, 4);
      ctx.fill();
      ctx.stroke();

      // Center tape seam (top-down carton detail!)
      ctx.strokeStyle = 'rgba(255,255,255,0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx + 3, cy + b.h * 0.5);
      ctx.lineTo(cx + b.w - 3, cy + b.h * 0.5);
      ctx.stroke();

      // Barcode shipping label
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(cx + 8, cy + 6, Math.max(28, b.w - 20), 13);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 9px Consolas, monospace';
      ctx.fillText(jammed ? 'JAM!' : b.label, cx + 11, cy + 16);

      if (b.held) {
        ctx.fillStyle = '#eab308';
        ctx.fillRect(cx + b.w * 0.5 - 17, cy + b.h - 15, 34, 12);
        ctx.fillStyle = '#0f172a';
        ctx.fillText('HELD', cx + b.w * 0.5 - 10, cy + b.h - 6);
      }
      ctx.restore();
    }

    ctx.restore();
  }

  return { renderPlant };
}

function drawTopDownBelt(ctx, x, y, w, h, offset, moving) {
  // Outer steel side-rails
  ctx.fillStyle = '#161a22';
  ctx.strokeStyle = '#363e4d';
  ctx.lineWidth = 2;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  // Inner dark PVC conveyor belt surface
  ctx.fillStyle = '#0f1217';
  ctx.fillRect(x + 3, y + 5, w - 6, h - 10);

  // Moving vertical belt cleats/slats (plan view!)
  ctx.strokeStyle = moving ? 'rgba(96, 165, 250, 0.38)' : '#222733';
  ctx.lineWidth = 1.5;
  for (let bx = x + 10 + offset; bx < x + w - 8; bx += 26) {
    ctx.beginPath();
    ctx.moveTo(bx, y + 7);
    ctx.lineTo(bx, y + h - 7);
    ctx.stroke();
  }

  // Head & tail crowned pulleys
  ctx.fillStyle = '#252b36';
  ctx.fillRect(x + 2, y + 4, 6, h - 8);
  ctx.fillRect(x + w - 8, y + 4, 6, h - 8);
}

function drawPopUpDivertBed(ctx, x, y, w, h, travel, active, wired, selected) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Bed housing
  ctx.fillStyle = '#080a0e';
  ctx.fillRect(x, y, w, h);

  // 4 narrow lift belts running 90° to the main belt
  for (let s = 0; s < 4; s++) {
    const bx = x + 12 + s * 20;
    ctx.fillStyle = active ? '#22c55e' : '#232936';
    ctx.fillRect(bx - 5, y + 3, 10, h - 6);

    if (active) {
      // Upward-moving chevron treads
      ctx.strokeStyle = '#052e16';
      ctx.lineWidth = 1.8;
      for (let cy = y + h - (travel % 13); cy > y - 6; cy -= 13) {
        ctx.beginPath();
        ctx.moveTo(bx - 4, cy + 4);
        ctx.lineTo(bx, cy);
        ctx.lineTo(bx + 4, cy + 4);
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  // Housing frame: red dashed when the solenoid wire is open
  ctx.strokeStyle = !wired ? '#ef4444' : '#363e4d';
  ctx.lineWidth = !wired ? 1.8 : 1.2;
  if (!wired) ctx.setLineDash([5, 3]);
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);

  if (selected) {
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x - 4, y - 8, w + 8, h + 16);
  }
}

function drawTopDownPhotoeye(ctx, px, label, blocked, powered, selected) {
  // Emitter (top rail) & Reflector/Receiver (bottom rail)
  ctx.fillStyle = '#1f242e';
  ctx.strokeStyle = selected ? '#60a5fa' : (powered ? '#64748b' : '#ef4444');
  ctx.lineWidth = 1.6;
  ctx.fillRect(px - 6, 114, 12, 12);
  ctx.strokeRect(px - 6, 114, 12, 12);
  ctx.fillRect(px - 6, 194, 12, 12);
  ctx.strokeRect(px - 6, 194, 12, 12);

  if (powered) {
    ctx.strokeStyle = blocked ? '#eab308' : 'rgba(239, 68, 68, 0.45)';
    ctx.lineWidth = blocked ? 2.2 : 1.3;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(px, 126);
    ctx.lineTo(px, blocked ? 156 : 194);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.fillStyle = !powered ? '#ef4444' : (blocked ? '#eab308' : '#8b95a5');
  ctx.font = 'bold 9.5px Consolas, monospace';
  ctx.fillText(label, px - 14, 109);
}

function drawDriveHousing(ctx, x, y, w, h, title, sub, statusCol, selected) {
  // Drive shaft stub into bottom conveyor pulley
  ctx.fillStyle = '#475569';
  ctx.fillRect(x + 22, y - 14, 8, 14);

  ctx.fillStyle = '#161a22';
  ctx.strokeStyle = selected ? '#60a5fa' : '#323946';
  ctx.lineWidth = selected ? 2 : 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5);
  ctx.fill();
  ctx.stroke();

  // Status LED dot
  ctx.fillStyle = statusCol;
  ctx.beginPath();
  ctx.arc(x + 11, y + 14, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#d1d5db';
  ctx.font = 'bold 10px Consolas, monospace';
  ctx.fillText(title, x + 20, y + 17);

  ctx.fillStyle = statusCol;
  ctx.font = '9.5px Consolas, monospace';
  ctx.fillText(sub, x + 20, y + 32);
}

function drawModuleBox(ctx, x, y, w, h, title, sub, statusCol, selected) {
  ctx.fillStyle = '#151922';
  ctx.strokeStyle = selected ? '#60a5fa' : '#2c3340';
  ctx.lineWidth = selected ? 2 : 1.4;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = statusCol;
  ctx.beginPath();
  ctx.arc(x + 11, y + 15, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#d1d5db';
  ctx.font = 'bold 9.5px Consolas, monospace';
  ctx.fillText(title, x + 20, y + 18);

  ctx.fillStyle = statusCol;
  ctx.font = '9px Consolas, monospace';
  ctx.fillText(sub, x + 12, y + 34);
}

function drawTankScene(ctx, sim, stepInfo, safetySelected) {
  const tank = sim.tank;
  const bools = sim.plc.bools;
  const pumping = !!(bools.Pump_Run_Cmd && stepInfo.safetyOk);
  const level = Math.max(0, Math.min(100, tank.levelPct));
  const travel = sim.ui.tickTime * 40;

  const text = (str, x, y, color = '#8b95a5', size = 10, align = 'left') => {
    ctx.fillStyle = color;
    ctx.font = `bold ${size}px Consolas, monospace`;
    ctx.textAlign = align;
    ctx.fillText(str, x, y);
    ctx.textAlign = 'left';
  };
  const circle = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); };
  const pipe = (pts) => {
    ctx.lineJoin = 'round';
    for (const [color, width] of [['#363e4d', 10], ['#161a22', 6]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
  };
  // Green chevrons travelling along a straight run
  const flow = (x1, y1, x2, y2) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(Math.atan2(y2 - y1, x2 - x1));
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 1.8;
    for (let d = travel % 24; d < len; d += 24) {
      ctx.beginPath();
      ctx.moveTo(d - 3, -3);
      ctx.lineTo(d + 1, 0);
      ctx.lineTo(d - 3, 3);
      ctx.stroke();
    }
    ctx.restore();
  };

  // Left: safety module + clickable controls (same rects as TANK_HITBOXES)
  drawModuleBox(ctx, 18, 14, 174, 44, 'CAT-3 SAFETY RELAY',
    `CH1:${stepInfo.ch1Ok ? '24V' : '0V'} CH2:${stepInfo.ch2Ok ? '24V' : '0V'} STO:${stepInfo.safetyOk ? 'OK' : 'OPEN'}`,
    stepInfo.safetyOk ? '#22c55e' : '#ef4444', safetySelected);

  const button = (y, label, on, color) => {
    ctx.fillStyle = '#151922';
    ctx.strokeStyle = on ? color : '#2c3340';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(18, y, 174, 38, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = on ? color : '#475569';
    circle(31, y + 19, 4);
    ctx.fill();
    text(label, 43, y + 23, on ? '#e5e7eb' : '#8b95a5');
  };
  button(72, `INFLOW VALVE: ${tank.inflowOpen ? 'OPEN' : 'CLOSED'}`, tank.inflowOpen, '#22c55e');
  button(120, `DRAIN VALVE: ${tank.drainOpen ? 'OPEN' : 'CLOSED'}`, tank.drainOpen, '#22c55e');
  button(168, `ALARM_ACTIVE: ${bools.Alarm_Active ? 'ON' : 'OFF'}`, bools.Alarm_Active, '#ef4444');

  // Pipework (drawn first so the vessel and pump sit on top)
  pipe([[215, 18], [330, 18], [330, 34]]);
  if (tank.inflowOpen) flow(218, 18, 326, 18);
  pipe([[330, 224], [330, 242], [500, 242], [500, 188], [530, 188]]);
  pipe([[555, 165], [555, 116], [725, 116]]);
  if (pumping) {
    flow(336, 242, 494, 242);
    flow(555, 158, 555, 120);
    flow(562, 116, 722, 116);
  }
  text('DISCHARGE →', 640, 104);

  // TANK_01
  ctx.fillStyle = '#0f1217';
  ctx.fillRect(245, 34, 170, 190);
  const liquidH = 190 * level / 100;
  const surface = 224 - liquidH;
  if (liquidH > 0) {
    ctx.fillStyle = '#3b82f6';
    ctx.beginPath();
    ctx.moveTo(245, 224);
    for (let x = 245; x <= 415; x += 10) {
      const wave = Math.sin(x * 0.09 + sim.ui.tickTime * 3) * Math.min(2, liquidH);
      ctx.lineTo(x, Math.max(34, Math.min(224, surface + wave)));
    }
    ctx.lineTo(415, 224);
    ctx.closePath();
    ctx.fill();
  }
  if (tank.inflowOpen) {
    ctx.fillStyle = 'rgba(59, 130, 246, 0.6)';
    ctx.fillRect(327, 34, 6, Math.max(0, surface - 34));
    flow(330, 36, 330, Math.max(36, surface));
  }
  ctx.strokeStyle = '#4b5563';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(245, 34, 170, 190);
  for (const pct of [20, 80]) {
    const y = 224 - 190 * pct / 100;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(245, y);
    ctx.lineTo(261, y);
    ctx.stroke();
    text(`${pct}%`, 265, y + 3, '#cbd5e1');
  }
  ctx.fillStyle = 'rgba(12, 14, 18, 0.75)';
  ctx.fillRect(292, 114, 76, 30);
  text(`${level.toFixed(0)}%`, 330, 137, '#f8fafc', 24, 'center');
  text('TANK_01', 237, 46, '#d1d5db', 10, 'right');

  // Side-mounted float switches
  const floatSwitch = (y, name, pct, wet) => {
    const color = wet ? '#eab308' : '#64748b';
    ctx.fillStyle = color;
    ctx.fillRect(415, y - 2, 6, 4);
    circle(425, y, 5);
    ctx.fill();
    text(name, 434, y - 1, color, 9.5);
    text(`(${pct}%) = ${wet ? 1 : 0}`, 434, y + 11, color, 9.5);
  };
  floatSwitch(72, 'Tank_High_LS', 80, bools.Tank_High_LS);
  floatSwitch(186, 'Tank_Low_LS', 20, bools.Tank_Low_LS);

  // PUMP_1
  ctx.fillStyle = '#161a22';
  ctx.strokeStyle = pumping ? '#22c55e' : '#4b5563';
  ctx.lineWidth = 2.5;
  circle(555, 188, 28);
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.translate(555, 188);
  ctx.rotate(tank.impellerAngle);
  ctx.strokeStyle = pumping ? '#22c55e' : '#64748b';
  ctx.lineWidth = 3;
  for (let i = 0; i < 5; i++) {
    ctx.rotate(Math.PI * 2 / 5);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(12, -3, 17, 11);
    ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = '#d1d5db';
  circle(555, 188, 4);
  ctx.fill();
  text(`PUMP_1 ${pumping ? 'RUNNING' : 'STOPPED'}`, 592, 192, pumping ? '#22c55e' : '#8b95a5');

  // 3-tier stacklight tower
  ctx.fillStyle = '#475569';
  ctx.fillRect(809, 196, 12, 22);
  ctx.fillRect(787, 218, 56, 10);
  ctx.fillRect(803, 28, 24, 10);
  const lens = (y, on, color, dim, label, tag) => {
    ctx.save();
    if (on) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
    }
    ctx.fillStyle = on ? color : dim;
    ctx.beginPath();
    ctx.roundRect(790, y, 50, 50, 6);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#363e4d';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    text(label, 854, y + 22, on ? color : '#8b95a5', 11);
    text(tag, 854, y + 37, '#64748b', 9.5);
  };
  lens(38, bools.Tank_High_Alarm, '#ef4444', '#3a1618', 'HIGH ALARM', 'Tank_High_Alarm');
  lens(92, bools.Beacon_Light, '#eab308', '#3a2f10', 'BEACON', 'Beacon_Light');
  lens(146, bools.Pump_Run_Cmd, '#22c55e', '#10301c', 'PUMP RUN', 'Pump_Run_Cmd');
}
