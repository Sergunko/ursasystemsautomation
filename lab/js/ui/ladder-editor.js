// PLC Ladder Logic Editor — Continuous Seamless SVG Schematic Wires + Drag-and-Drop (OFFLINE/EDIT only)
import { buildCrossReference, cloneRungs, getBoolTag, getNumericTag, isNumericLiteral, COMPARE_TYPES } from '../core/ladder.js';
import { setPlcMode } from '../core/store.js';
import { getAnalogLoopMa } from '../core/electrical.js';

const BOOL_TAGS = [
  'Safety_Relay_OK',
  'PB_Stop_NC',
  'PB_Start_NO',
  'PE_01_Blocked',
  'PE_02_Blocked',
  'VFD_Faulted',
  'Permissives_OK',
  'Conv_Run_Cmd',
  'Divert_Sol_Cmd',
  'Jam_Timer.DN',
  'Jam_Timer.EN',
  'Jam_Timer.TT',
  'Box_Counter.DN',
  'AI_Underrange',
  'User_Bit_1',
  'User_Bit_2',
  'Tank_Low_LS',
  'Tank_High_LS',
  'Pump_Run_Cmd',
  'Tank_High_Alarm',
  'Alarm_Active',
  'Beacon_Light',
  'Flash_On_Tmr.DN',
  'Flash_Off_Tmr.DN',
  'Start_PB_Alt',
  'ONS_1',
  'ONS_2',
  'Gate_Closed_OK',
  'PullCord_OK',
  'Cart_In_Place_PE',
  'Raise_Dumper_PB',
  'Dumper_Raise_Cmd',
  'CRAH_1_Airflow_OK',
  'CRAH_1_Fault',
  'CRAH_1_Run_Cmd',
  'CRAH_2_Run_Cmd',
  'DC_High_Temp_Alarm',
  'Basin_Low_LS',
  'Basin_High_LS',
  'Tower_Makeup_Valve',
  'Tower_Fan_High_Cmd',
  'Part_Present_PE',
  'Part_Bad_Flag',
  'Part_Good_Pulse',
  'Reject_Sol_Cmd',
  'Batch_Done_Lamp',
  'Reject_Hold_Tmr.DN',
  'Reject_Hold_Tmr.TT',
  'Part_Counter.DN',
];
const TIMER_TAGS = ['Jam_Timer', 'Delay_Timer', 'Flash_On_Tmr', 'Flash_Off_Tmr', 'Reject_Hold_Tmr', 'Airflow_Fail_Tmr'];
const COUNTER_TAGS = ['Box_Counter', 'Part_Counter'];
const OUTPUT_BOOL_TAGS = [
  'Permissives_OK', 'Conv_Run_Cmd', 'Divert_Sol_Cmd', 'User_Bit_1', 'User_Bit_2',
  'Pump_Run_Cmd', 'Tank_High_Alarm', 'Beacon_Light', 'Dumper_Raise_Cmd',
  'CRAH_1_Run_Cmd', 'CRAH_2_Run_Cmd', 'DC_High_Temp_Alarm', 'Tower_Makeup_Valve',
  'Tower_Fan_High_Cmd', 'Reject_Sol_Cmd', 'Batch_Done_Lamp',
];
const NUMERIC_TAGS = [
  'Tank_Level_Pct', 'VFD_2_Hz', 'Analog_mA',
  'Box_Counter.ACC', 'Box_Counter.PRE', 'Part_Counter.ACC',
  'Jam_Timer.ACC', 'Jam_Timer.PRE', 'Delay_Timer.ACC', 'Flash_On_Tmr.ACC', 'Flash_Off_Tmr.ACC',
  'Supply_Temp_F', 'Condenser_Temp_F', 'Basin_Level_Pct', 'Reject_Hold_Tmr.ACC',
];
const OUTPUT_TYPES = new Set(['OTE', 'OTL', 'OTU', 'TON', 'TOF', 'CTU', 'RES']);
const TYPE_OPTIONS = ['XIC', 'XIO', 'ONS', 'EQU', 'GRT', 'LES', 'GEQ', 'LEQ', 'OTE', 'OTL', 'OTU', 'TON', 'TOF', 'CTU', 'RES'];
const BIT_TYPES = new Set(['XIC', 'XIO', 'OTE', 'OTL', 'OTU']);
// Rewritten by the I/O scan every cycle, so toggling them would do nothing
const FIELD_INPUT_TAGS = new Set([
  'Safety_Relay_OK', 'PB_Stop_NC', 'PB_Start_NO', 'PE_01_Blocked', 'PE_02_Blocked', 'VFD_Faulted', 'AI_Underrange',
  'CRAH_1_Airflow_OK', 'CRAH_1_Fault', 'Basin_Low_LS', 'Basin_High_LS',
  'Part_Present_PE', 'Part_Bad_Flag', 'Part_Good_Pulse',
]);
const CMP_SYMBOLS = { EQU: '=', GRT: '>', LES: '<', GEQ: '≥', LEQ: '≤' };
const TAG_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/;
const UNDO_LIMIT = 25;

const SVG_NS = 'http://www.w3.org/2000/svg';

function createNodeFromType(type, rungHintIdx = 0) {
  if (type === 'BRANCH') {
    return {
      type: 'BRANCH',
      legs: [
        [{ type: 'XIC', tag: 'PB_Start_NO' }],
        [{ type: 'XIC', tag: 'Conv_Run_Cmd' }],
      ],
    };
  }
  if (COMPARE_TYPES.has(type)) return { type, tag: 'Tank_Level_Pct', sourceB: 80 };
  if (type === 'TON' || type === 'TOF') return { type, tag: 'Jam_Timer', preset: 4000 };
  if (type === 'CTU') return { type, tag: 'Box_Counter', preset: 100 };
  if (type === 'RES') return { type, tag: 'Jam_Timer' };
  if (type === 'OTE' || type === 'OTL' || type === 'OTU') {
    return { type, tag: rungHintIdx === 3 ? 'Divert_Sol_Cmd' : 'Conv_Run_Cmd' };
  }
  return { type, tag: rungHintIdx === 3 ? 'PE_02_Blocked' : 'PE_01_Blocked' };
}

// Read-only live numeric sources. A later writer of plc.reals[name] overrides the mapping.
function mapLiveReal(reals, name, read) {
  if (Object.hasOwn(reals, name)) return;
  let override;
  Object.defineProperty(reals, name, {
    enumerable: true,
    configurable: true,
    get: () => override ?? read(),
    set: (v) => { override = v; },
  });
}

function formatNum(v) {
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

export function initLadderEditor(sim, onStateChanged) {
  const $ = id => document.getElementById(id);

  let selectedRungIdx = 0;
  let selectedPath = null; // { rungIdx, branchIdx, legIdx, nodeIdx }
  let dragPayload = null;  // Fallback in-memory drag payload alongside dataTransfer
  let undoStack = [];
  let undoOwner = sim.rungs; // program the undo history belongs to
  const customTags = [];

  if (!sim.plc.reals) sim.plc.reals = {};
  mapLiveReal(sim.plc.reals, 'VFD_2_Hz', () => Math.round(sim.vfd.actualHz * 10) / 10);
  mapLiveReal(sim.plc.reals, 'Analog_mA', () => Math.round(getAnalogLoopMa(sim.elec) * 100) / 100);

  // Loading an exercise replaces sim.rungs; its history must not carry over
  function syncRungOwner() {
    if (sim.rungs === undoOwner) return;
    undoOwner = sim.rungs;
    undoStack = [];
    selectedPath = null;
    selectedRungIdx = Math.min(selectedRungIdx, Math.max(0, sim.rungs.length - 1));
  }

  // Call immediately BEFORE mutating sim.rungs
  function pushUndo() {
    syncRungOwner();
    undoStack.push(cloneRungs(sim.rungs));
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
    updateUndoBtn();
  }

  function updateUndoBtn() {
    $('btnUndo').disabled = sim.mode !== 'EDIT' || undoStack.length === 0;
  }

  function undo() {
    syncRungOwner();
    if (sim.mode !== 'EDIT' || undoStack.length === 0) return;
    sim.rungs = undoStack.pop();
    undoOwner = sim.rungs;
    selectedPath = null;
    selectedRungIdx = Math.min(selectedRungIdx, Math.max(0, sim.rungs.length - 1));
    renderLadder(true);
    onStateChanged();
  }

  $('btnUndo').addEventListener('click', undo);

  document.addEventListener('keydown', (ev) => {
    if (sim.mode !== 'EDIT' || !(ev.ctrlKey || ev.metaKey) || ev.shiftKey || ev.key.toLowerCase() !== 'z') return;
    if ($('paneLadder').style.display === 'none') return;
    if (ev.target.closest?.('input, textarea, [contenteditable="true"]')) return; // native text undo
    ev.preventDefault();
    undo();
  });

  // First ONS_n storage bit that no instruction references yet
  function nextOnsTag() {
    const used = buildCrossReference(sim.rungs);
    let n = 1;
    while (Object.hasOwn(used, `ONS_${n}`)) n += 1;
    return `ONS_${n}`;
  }

  function newNodeFor(type, rungIdx) {
    if (type === 'ONS') return { type, tag: nextOnsTag() };
    return createNodeFromType(type, rungIdx);
  }

  function wrapInBranch(pathObj) {
    const r = sim.rungs[pathObj.rungIdx];
    pushUndo();
    r.nodes[pathObj.nodeIdx] = {
      type: 'BRANCH',
      legs: [
        [r.nodes[pathObj.nodeIdx]],
        [{ type: 'XIC', tag: 'Conv_Run_Cmd' }],
      ],
    };
  }

  const canWrapType = type => type === 'XIC' || type === 'XIO' || COMPARE_TYPES.has(type);

  // Change a node's instruction type, moving its operands to something that type can use
  function retypeNode(node, type) {
    const prev = node.type;
    node.type = type;
    if (type === 'TON' || type === 'TOF') { node.tag = 'Jam_Timer'; node.preset = node.preset || 4000; }
    else if (type === 'CTU') { node.tag = 'Box_Counter'; node.preset = node.preset || 100; }
    else if (COMPARE_TYPES.has(type)) {
      if (!COMPARE_TYPES.has(prev)) { node.tag = 'Tank_Level_Pct'; node.sourceB = 80; }
    } else if (type === 'ONS') {
      node.tag = ''; // drop the old operand so it is not counted as an ONS bit
      node.tag = nextOnsTag();
    } else if (COMPARE_TYPES.has(prev) || prev === 'ONS') {
      if (type === 'RES') node.tag = 'Jam_Timer';
      else node.tag = OUTPUT_TYPES.has(type) ? 'Conv_Run_Cmd' : 'PE_01_Blocked';
    }
    if (!COMPARE_TYPES.has(type)) delete node.sourceB;
  }

  // Mode Toggle: Strictly locked in ONLINE / RUN, editable + draggable in OFFLINE / EDIT
  $('btnPlcRun').addEventListener('click', () => {
    setPlcMode(sim, 'RUN');
    selectedPath = null;
    syncModeUi();
    renderLadder(true);
    onStateChanged();
  });

  $('btnPlcEdit').addEventListener('click', () => {
    setPlcMode(sim, 'EDIT');
    syncModeUi();
    renderLadder(true);
    onStateChanged();
  });

  function syncModeUi() {
    const isEdit = sim.mode === 'EDIT';
    $('btnPlcRun').classList.toggle('active', !isEdit);
    $('btnPlcEdit').classList.toggle('active', isEdit);
    $('plcLockHint').textContent = isEdit
      ? 'EDIT MODE: Drag instructions onto rungs (or click to edit Tag/Type/Comment).'
      : 'Locked while Online — switch to OFFLINE / EDIT to drag, add, or edit instructions. Right-click test bits to Toggle.';
    document.querySelectorAll('#idePalette .pal-btn').forEach(b => {
      b.disabled = !isEdit;
      if (b.dataset.add) b.draggable = isEdit;
    });
    syncRungOwner();
    updateUndoBtn();
    $('propBar').style.display = isEdit ? 'flex' : 'none';
  }

  // Palette Drag-Start + Click-to-Insert
  document.querySelectorAll('.pal-btn[data-add]').forEach(btn => {
    btn.addEventListener('dragstart', (ev) => {
      if (sim.mode !== 'EDIT') { ev.preventDefault(); return; }
      dragPayload = { kind: 'palette', type: btn.dataset.add };
      ev.dataTransfer.effectAllowed = 'copy';
      ev.dataTransfer.setData('text/plain', JSON.stringify(dragPayload));
    });
    btn.addEventListener('dragend', () => { dragPayload = null; clearDropIndicator(); });

    btn.addEventListener('click', () => {
      if (sim.mode !== 'EDIT') return;
      const type = btn.dataset.add;
      const rung = sim.rungs[selectedRungIdx];
      if (!rung) return;
      const newNode = newNodeFor(type, selectedRungIdx);

      if (selectedPath && selectedPath.branchIdx !== null && type !== 'BRANCH') {
        const br = rung.nodes[selectedPath.branchIdx];
        if (br && br.type === 'BRANCH') {
          pushUndo();
          br.legs[selectedPath.legIdx].push(newNode);
          renderLadder(true);
          onStateChanged();
          return;
        }
      }

      const isInput = !OUTPUT_TYPES.has(type);
      const last = rung.nodes[rung.nodes.length - 1];
      pushUndo();
      if (isInput && last && OUTPUT_TYPES.has(last.type)) {
        rung.nodes.splice(rung.nodes.length - 1, 0, newNode);
      } else {
        rung.nodes.push(newNode);
      }
      renderLadder(true);
      onStateChanged();
    });
  });

  $('btnAddRung').addEventListener('click', () => {
    if (sim.mode !== 'EDIT') return;
    pushUndo();
    sim.rungs.push({
      id: 'rung_' + Date.now(),
      comment: 'Custom Rung — drag contacts & coils onto wire',
      nodes: [{ type: 'XIC', tag: 'User_Bit_1' }, { type: 'OTE', tag: 'User_Bit_2' }],
    });
    selectedRungIdx = sim.rungs.length - 1;
    selectedPath = null;
    renderLadder(true);
    onStateChanged();
  });

  function readDragPayload(ev) {
    if (dragPayload) return dragPayload;
    try {
      const raw = ev.dataTransfer.getData('text/plain');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  // The node array a path / drop target points into (rung top level or one branch leg)
  function listAt(path) {
    const r = sim.rungs[path.rungIdx];
    if (!r) return null;
    if (path.branchIdx === null) return r.nodes;
    const br = r.nodes[path.branchIdx];
    return br && br.type === 'BRANCH' ? br.legs[path.legIdx] || null : null;
  }

  // Drop empty legs, and unwrap a branch that is left with a single leg
  function collapseBranch(rung, br) {
    for (let i = br.legs.length - 1; i >= 0; i--) {
      if (br.legs[i].length === 0) br.legs.splice(i, 1);
    }
    if (br.legs.length <= 1) {
      rung.nodes.splice(rung.nodes.indexOf(br), 1, ...(br.legs[0] || []));
    }
  }

  function removeNodeAt(path) {
    const list = listAt(path);
    if (!list) return null;
    const rung = sim.rungs[path.rungIdx];
    const br = path.branchIdx === null ? null : rung.nodes[path.branchIdx];
    const [removed] = list.splice(path.nodeIdx, 1);
    if (br) collapseBranch(rung, br);
    return removed;
  }

  function handleDropAt(target, payload) {
    if (sim.mode !== 'EDIT' || !payload) return;
    const rung = sim.rungs[target.rungIdx];
    if (!rung) return;

    if (payload.kind === 'palette') {
      if (target.branchIdx !== null && payload.type === 'BRANCH') return; // keep branches 1-level clean
      const newNode = newNodeFor(payload.type, target.rungIdx);
      pushUndo();
      if (target.branchIdx !== null) {
        const br = rung.nodes[target.branchIdx];
        if (br && br.type === 'BRANCH') {
          br.legs[target.legIdx].splice(target.insertIdx, 0, newNode);
        }
      } else {
        rung.nodes.splice(target.insertIdx, 0, newNode);
      }
      selectedRungIdx = target.rungIdx;
      selectedPath = {
        rungIdx: target.rungIdx,
        branchIdx: target.branchIdx,
        legIdx: target.legIdx,
        nodeIdx: target.insertIdx,
      };
      renderLadder(true);
      onStateChanged();
      return;
    }

    if (payload.kind === 'move' && payload.from) {
      const from = payload.from;
      // Ignore no-op drop on same slot
      if (
        from.rungIdx === target.rungIdx &&
        from.branchIdx === target.branchIdx &&
        from.legIdx === target.legIdx &&
        (target.insertIdx === from.nodeIdx || target.insertIdx === from.nodeIdx + 1)
      ) {
        return;
      }
      const srcList = listAt(from);
      const destList = listAt(target);
      const srcNode = srcList?.[from.nodeIdx];
      if (!srcNode || !destList) return;
      // Disallow moving a BRANCH into a branch leg (no nesting)
      if (srcNode.type === 'BRANCH' && target.branchIdx !== null) return;

      const srcRung = sim.rungs[from.rungIdx];
      const srcBranch = from.branchIdx === null ? null : srcRung.nodes[from.branchIdx];
      const adjIdx = target.insertIdx - (srcList === destList && from.nodeIdx < target.insertIdx ? 1 : 0);

      // Insert before collapsing the source branch, so target indices stay valid
      pushUndo();
      srcList.splice(from.nodeIdx, 1);
      destList.splice(adjIdx, 0, srcNode);
      if (srcBranch) collapseBranch(srcRung, srcBranch);
      selectedRungIdx = target.rungIdx;
      selectedPath = null;
      renderLadder(true);
      onStateChanged();
    }
  }

  function makeDropZone(energized) {
    const dz = document.createElement('div');
    dz.className = 'ld-drop' + (energized ? ' on' : '');
    return dz;
  }

  function clearDropIndicator() {
    document.querySelectorAll('.ld-insert-marker').forEach(m => m.remove());
    document.querySelectorAll('.ld-rung.drag-target').forEach(r => r.classList.remove('drag-target'));
  }

  // Insert index = number of child instructions whose horizontal midpoint is left of the pointer
  function computeInsertIdx(container, clientX) {
    const items = [...container.children].filter(c => c.classList.contains('ld-item'));
    const idx = items.findIndex(item => {
      const box = item.getBoundingClientRect();
      return clientX < box.left + box.width / 2;
    });
    return idx === -1 ? items.length : idx;
  }

  // Make a whole rung track or branch leg an active drop target
  function attachDropTarget(container, target) {
    if (sim.mode !== 'EDIT') return;

    // A BRANCH cannot nest: let it bubble from a leg up to the rung track
    const refuses = (p) => {
      if (target.branchIdx === null) return false;
      if (p.kind === 'palette') return p.type === 'BRANCH';
      return listAt(p.from)?.[p.from.nodeIdx]?.type === 'BRANCH';
    };

    container.addEventListener('dragover', (ev) => {
      if (!dragPayload || refuses(dragPayload)) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.dataTransfer.dropEffect = dragPayload.kind === 'palette' ? 'copy' : 'move';

      clearDropIndicator();
      const idx = computeInsertIdx(container, ev.clientX);
      const slot = [...container.children].filter(c => c.classList.contains('ld-drop'))[idx];
      if (!slot) return;
      const marker = document.createElement('div');
      marker.className = 'ld-insert-marker';
      marker.style.left = `${slot.offsetLeft + slot.offsetWidth / 2 - 1.5}px`;
      container.appendChild(marker);
      container.closest('.ld-rung')?.classList.add('drag-target');
    });

    container.addEventListener('dragleave', (ev) => {
      if (!container.contains(ev.relatedTarget)) clearDropIndicator();
    });

    container.addEventListener('drop', (ev) => {
      const payload = readDragPayload(ev);
      if (!payload || refuses(payload)) return;
      ev.preventDefault();
      ev.stopPropagation();
      clearDropIndicator();
      dragPayload = null;
      handleDropAt({ ...target, insertIdx: computeInsertIdx(container, ev.clientX) }, payload);
    });
  }

  function getSelectedNodeObj() {
    if (!selectedPath) return null;
    const r = sim.rungs[selectedPath.rungIdx];
    if (!r) return null;
    if (selectedPath.branchIdx !== null) {
      const br = r.nodes[selectedPath.branchIdx];
      if (!br || br.type !== 'BRANCH') return null;
      return br.legs[selectedPath.legIdx]?.[selectedPath.nodeIdx] || null;
    }
    return r.nodes[selectedPath.nodeIdx] || null;
  }

  function renderPropBar() {
    const bar = $('propBar');
    bar.innerHTML = '';
    if (sim.mode !== 'EDIT') return;

    const node = getSelectedNodeObj();
    if (!node) {
      const span = document.createElement('span');
      span.style.color = '#9ca3af';
      span.textContent = `Rung ${selectedRungIdx} active — Drag any instruction from the palette onto a rung wire, or click an existing contact/coil to change its Tag or Type.`;
      bar.appendChild(span);
      return;
    }

    const lbl = document.createElement('strong');
    lbl.style.color = '#fde047';
    lbl.textContent = `Instruction: ${node.type}`;
    bar.appendChild(lbl);

    if (TYPE_OPTIONS.includes(node.type)) {
      const makeSelect = (options, value, onPick) => {
        const sel = document.createElement('select');
        options.forEach(v => {
          const o = document.createElement('option');
          o.value = v;
          o.textContent = v;
          if (v === value) o.selected = true;
          sel.appendChild(o);
        });
        sel.addEventListener('change', () => {
          pushUndo();
          onPick(sel.value);
          renderLadder(true);
          onStateChanged();
        });
        return sel;
      };
      const makeLabel = (text) => {
        const span = document.createElement('span');
        span.textContent = text;
        span.style.color = '#8b95a5';
        return span;
      };

      bar.appendChild(makeSelect(TYPE_OPTIONS, node.type, v => retypeNode(node, v)));

      const isCompare = COMPARE_TYPES.has(node.type);
      let pool;
      if (isCompare) pool = [...NUMERIC_TAGS, ...Object.keys(sim.plc.reals)];
      else if (node.type === 'TON' || node.type === 'TOF') pool = [...TIMER_TAGS];
      else if (node.type === 'CTU') pool = [...COUNTER_TAGS];
      else if (node.type === 'RES') pool = [...TIMER_TAGS, ...COUNTER_TAGS];
      else if (node.type === 'ONS') pool = ['ONS_1', 'ONS_2', ...customTags];
      else if (['OTE', 'OTL', 'OTU'].includes(node.type)) pool = [...OUTPUT_BOOL_TAGS, ...customTags];
      else pool = [...BOOL_TAGS, ...customTags];
      pool = [...new Set(pool)];
      if (!pool.includes(node.tag)) pool.unshift(node.tag);

      if (isCompare) bar.appendChild(makeLabel('Src A:'));
      bar.appendChild(makeSelect(pool, node.tag, v => { node.tag = v; }));

      if (isCompare) {
        const bIn = document.createElement('input');
        bIn.type = 'number';
        bIn.step = 'any';
        const isLiteral = isNumericLiteral(node.sourceB);
        bIn.value = isLiteral ? node.sourceB : '';
        if (!isLiteral) bIn.placeholder = String(node.sourceB);
        bIn.style.width = '96px';
        bIn.addEventListener('change', () => {
          if (!isNumericLiteral(bIn.value)) { renderLadder(true); return; }
          pushUndo();
          node.sourceB = Number(bIn.value);
          renderLadder(true);
          onStateChanged();
        });
        bar.append(makeLabel('Src B:'), bIn);
      }

      if (['TON', 'TOF', 'CTU'].includes(node.type)) {
        const pLbl = document.createElement('span');
        pLbl.textContent = 'Preset:';
        pLbl.style.color = '#8b95a5';
        const pIn = document.createElement('input');
        pIn.type = 'number';
        pIn.value = node.preset || 1000;
        pIn.style.width = '88px';
        pIn.addEventListener('change', () => {
          pushUndo();
          node.preset = Math.max(50, Number(pIn.value) || 1000);
          renderLadder(true);
          onStateChanged();
        });
        bar.append(pLbl, pIn);
      }

      if (selectedPath.branchIdx === null && canWrapType(node.type)) {
        const wrapBtn = document.createElement('button');
        wrapBtn.className = 'btn btn-sm btn-amber';
        wrapBtn.textContent = '⑂ Wrap in Parallel Seal-In Branch';
        wrapBtn.addEventListener('click', () => {
          wrapInBranch(selectedPath);
          selectedPath = null;
          renderLadder(true);
          onStateChanged();
        });
        bar.appendChild(wrapBtn);
      }
    }

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-sm btn-red';
    delBtn.textContent = '✕ Delete';
    delBtn.addEventListener('click', () => {
      pushUndo();
      removeNodeAt(selectedPath);
      selectedPath = null;
      renderLadder(true);
      onStateChanged();
    });
    bar.appendChild(delBtn);
  }

  // Build seamless continuous-wire SVG symbol (96 x 36 viewBox, wire strictly at y=18!)
  function buildSchematicSvg(type, wireLeftOn, condOn, wireRightOn) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 96 36');
    svg.setAttribute('preserveAspectRatio', 'none');

    const cWireOff = '#475569';
    const cSymOff = '#94a3b8';
    const cOn = '#22c55e';

    const line = (x1, y1, x2, y2, stroke, width = 2) => {
      const l = document.createElementNS(SVG_NS, 'line');
      l.setAttribute('x1', x1); l.setAttribute('y1', y1);
      l.setAttribute('x2', x2); l.setAttribute('y2', y2);
      l.setAttribute('stroke', stroke);
      l.setAttribute('stroke-width', width);
      l.setAttribute('stroke-linecap', 'butt');
      svg.appendChild(l);
    };

    const isContact = (type === 'XIC' || type === 'XIO');
    const symCol = condOn ? cOn : cSymOff;

    if (isContact) {
      // Energized highlight fill strictly between the two vertical contact plates
      if (condOn) {
        const bg = document.createElementNS(SVG_NS, 'rect');
        bg.setAttribute('x', '36');
        bg.setAttribute('y', '6');
        bg.setAttribute('width', '24');
        bg.setAttribute('height', '24');
        bg.setAttribute('rx', '2');
        bg.setAttribute('fill', 'rgba(34, 197, 94, 0.18)');
        svg.appendChild(bg);
      }
      // Continuous horizontal wires running FLUSH to x=36 and x=60!
      line(0, 18, 36, 18, wireLeftOn ? cOn : cWireOff, 2);
      line(60, 18, 96, 18, wireRightOn ? cOn : cWireOff, 2);

      // Left & right contact plates + tiny horizontal serif feet
      line(36, 6, 36, 30, symCol, 2.5);
      line(32, 6, 36, 6, symCol, 2);
      line(32, 30, 36, 30, symCol, 2);

      line(60, 6, 60, 30, symCol, 2.5);
      line(60, 6, 64, 6, symCol, 2);
      line(60, 30, 64, 30, symCol, 2);

      if (type === 'XIO') {
        line(40, 27, 56, 9, symCol, 2.2);
      }
    } else if (type === 'ONS') {
      // One-shot box: wires run flush into square brackets at y=18
      if (condOn) {
        const bg = document.createElementNS(SVG_NS, 'rect');
        bg.setAttribute('x', '24');
        bg.setAttribute('y', '7');
        bg.setAttribute('width', '48');
        bg.setAttribute('height', '22');
        bg.setAttribute('fill', 'rgba(34, 197, 94, 0.18)');
        svg.appendChild(bg);
      }
      line(0, 18, 24, 18, wireLeftOn ? cOn : cWireOff, 2);
      line(72, 18, 96, 18, wireRightOn ? cOn : cWireOff, 2);

      line(24, 7, 24, 29, symCol, 2.5);
      line(24, 7, 30, 7, symCol, 2);
      line(24, 29, 30, 29, symCol, 2);
      line(72, 7, 72, 29, symCol, 2.5);
      line(66, 7, 72, 7, symCol, 2);
      line(66, 29, 72, 29, symCol, 2);

      const txt = document.createElementNS(SVG_NS, 'text');
      txt.setAttribute('x', '48');
      txt.setAttribute('y', '22');
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('fill', symCol);
      txt.setAttribute('font-size', '12');
      txt.setAttribute('font-weight', 'bold');
      txt.textContent = 'ONS';
      svg.appendChild(txt);
    } else {
      // Output Coils: OTE ( ), OTL (L), OTU (U), RES (R)
      if (condOn) {
        const circ = document.createElementNS(SVG_NS, 'circle');
        circ.setAttribute('cx', '48');
        circ.setAttribute('cy', '18');
        circ.setAttribute('r', '13');
        circ.setAttribute('fill', 'rgba(34, 197, 94, 0.18)');
        svg.appendChild(circ);
      }
      // Horizontal wires flush with coil arc midpoints (x=34 and x=62)!
      line(0, 18, 34, 18, wireLeftOn ? cOn : cWireOff, 2);
      line(62, 18, 96, 18, wireRightOn ? cOn : cWireOff, 2);

      const leftArc = document.createElementNS(SVG_NS, 'path');
      leftArc.setAttribute('d', 'M 40 6 A 14 14 0 0 0 40 30');
      leftArc.setAttribute('fill', 'none');
      leftArc.setAttribute('stroke', symCol);
      leftArc.setAttribute('stroke-width', '2.4');
      leftArc.setAttribute('stroke-linecap', 'round');
      svg.appendChild(leftArc);

      const rightArc = document.createElementNS(SVG_NS, 'path');
      rightArc.setAttribute('d', 'M 56 6 A 14 14 0 0 1 56 30');
      rightArc.setAttribute('fill', 'none');
      rightArc.setAttribute('stroke', symCol);
      rightArc.setAttribute('stroke-width', '2.4');
      rightArc.setAttribute('stroke-linecap', 'round');
      svg.appendChild(rightArc);

      const letter = type === 'OTL' ? 'L' : (type === 'OTU' ? 'U' : (type === 'RES' ? 'R' : ''));
      if (letter) {
        const txt = document.createElementNS(SVG_NS, 'text');
        txt.setAttribute('x', '48');
        txt.setAttribute('y', '22');
        txt.setAttribute('text-anchor', 'middle');
        txt.setAttribute('fill', symCol);
        txt.setAttribute('font-size', '12');
        txt.setAttribute('font-weight', 'bold');
        txt.textContent = letter;
        svg.appendChild(txt);
      }
    }

    return svg;
  }

  function attachEditDragHandlers(el, pathObj, allowBranchWrap) {
    if (sim.mode !== 'EDIT') return;
    el.draggable = true;
    el.addEventListener('dragstart', (ev) => {
      ev.stopPropagation();
      dragPayload = { kind: 'move', from: pathObj };
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', JSON.stringify(dragPayload));
    });
    el.addEventListener('dragend', () => { dragPayload = null; clearDropIndicator(); });

    if (allowBranchWrap) {
      el.addEventListener('dragover', (ev) => {
        const p = dragPayload;
        if (p && p.kind === 'palette' && p.type === 'BRANCH') {
          ev.preventDefault();
          ev.stopPropagation();
          clearDropIndicator();
          el.classList.add('drag-wrap');
        }
      });
      el.addEventListener('dragleave', () => el.classList.remove('drag-wrap'));
      el.addEventListener('drop', (ev) => {
        const p = readDragPayload(ev);
        el.classList.remove('drag-wrap');
        if (p && p.kind === 'palette' && p.type === 'BRANCH') {
          ev.preventDefault();
          ev.stopPropagation();
          wrapInBranch(pathObj);
          dragPayload = null;
          renderLadder(true);
          onStateChanged();
        }
      });
    }
  }

  function makeInstrEl(node, pKey, pathObj) {
    const isEdit = sim.mode === 'EDIT';
    const pState = (!isEdit && sim.powerMap[pKey]) ? sim.powerMap[pKey] : {};
    const isSel = isEdit && selectedPath &&
      selectedPath.rungIdx === pathObj.rungIdx &&
      selectedPath.branchIdx === pathObj.branchIdx &&
      selectedPath.legIdx === pathObj.legIdx &&
      selectedPath.nodeIdx === pathObj.nodeIdx;

    // Timer / Counter Function Block
    if (['TON', 'TOF', 'CTU'].includes(node.type)) {
      const wrap = document.createElement('div');
      wrap.className = 'ld-fb-wrap ld-item';

      const stubL = document.createElement('div');
      stubL.className = 'ld-fb-stub' + (!isEdit && pState.powerBefore ? ' on' : '');

      const box = document.createElement('div');
      const data = node.type === 'CTU'
        ? (sim.plc.counters[node.tag] || { preset: node.preset, acc: 0, cu: false, dn: false })
        : (sim.plc.timers[node.tag] || { preset: node.preset, acc: 0, en: false, tt: false, dn: false });
      box.className = 'fb-box' +
        (isEdit ? ' editable' : '') +
        (!isEdit && data.dn ? ' done' : (!isEdit && pState.condTrue ? ' on' : '')) +
        (isSel ? ' sel' : '');

      const head = document.createElement('div');
      head.className = 'fb-head';
      head.innerHTML = `<span>${node.type}</span><span>${node.tag}</span>`;

      const body = document.createElement('div');
      body.className = 'fb-body';
      const r1 = document.createElement('div');
      r1.className = 'fb-row';
      r1.innerHTML = `<span>Preset</span><strong>${node.type === 'CTU' ? node.preset : node.preset + ' ms'}</strong>`;
      const r2 = document.createElement('div');
      r2.className = 'fb-row';
      r2.innerHTML = `<span>Accum</span><strong>${node.type === 'CTU' ? data.acc : Math.round(data.acc) + ' ms'}</strong>`;

      const bits = document.createElement('div');
      bits.className = 'fb-bits';
      if (node.type === 'CTU') {
        bits.innerHTML = `<span class="fb-bit${data.cu ? ' on' : ''}">.CU</span><span class="fb-bit${data.dn ? ' on' : ''}">.DN</span>`;
      } else {
        bits.innerHTML = `<span class="fb-bit${data.en ? ' on' : ''}">.EN</span><span class="fb-bit${data.tt ? ' on' : ''}">.TT</span><span class="fb-bit${data.dn ? ' red' : ''}">.DN</span>`;
      }

      body.append(r1, r2, bits);
      box.append(head, body);

      box.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectedRungIdx = pathObj.rungIdx;
        if (isEdit) {
          selectedPath = pathObj;
          renderLadder(true);
        }
      });
      attachEditDragHandlers(box, pathObj, false);

      const stubR = document.createElement('div');
      stubR.className = 'ld-fb-stub' + (!isEdit && pState.powerAfter ? ' on' : '');

      wrap.append(stubL, box, stubR);
      return wrap;
    }

    // Comparison Box (wire stubs meet the box flush at Y=36px)
    if (COMPARE_TYPES.has(node.type)) {
      const wrap = document.createElement('div');
      wrap.className = 'ld-fb-wrap ld-cmp-wrap ld-item';

      const stubL = document.createElement('div');
      stubL.className = 'ld-fb-stub' + (!isEdit && pState.powerBefore ? ' on' : '');

      const box = document.createElement('div');
      box.className = 'fb-box cmp-box' +
        (isEdit ? ' editable' : '') +
        (!isEdit && pState.condTrue ? ' on' : '') +
        (isSel ? ' sel' : '');

      const head = document.createElement('div');
      head.className = 'fb-head';
      for (const text of [node.type, `A ${CMP_SYMBOLS[node.type]} B`]) {
        const span = document.createElement('span');
        span.textContent = text;
        head.appendChild(span);
      }

      const body = document.createElement('div');
      body.className = 'fb-body';
      const addRow = (label, value) => {
        const row = document.createElement('div');
        row.className = 'fb-row';
        const l = document.createElement('span');
        l.textContent = label;
        const v = document.createElement('strong');
        v.textContent = value;
        row.append(l, v);
        body.appendChild(row);
      };
      const operand = tag => isNumericLiteral(tag)
        ? String(tag)
        : `${tag} (${formatNum(getNumericTag(sim.plc, String(tag)))})`;
      addRow('Src A:', operand(node.tag));
      addRow('Src B:', operand(node.sourceB));
      box.append(head, body);

      box.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectedRungIdx = pathObj.rungIdx;
        if (isEdit) {
          selectedPath = pathObj;
          renderLadder(true);
        }
      });
      attachEditDragHandlers(box, pathObj, pathObj.branchIdx === null);

      const stubR = document.createElement('div');
      stubR.className = 'ld-fb-stub' + (!isEdit && pState.powerAfter ? ' on' : '');

      wrap.append(stubL, box, stubR);
      return wrap;
    }

    // Contact or Coil Cell (Tag outside on top, continuous SVG wire in middle, mnemonic below)
    const el = document.createElement('div');
    el.className = 'ld-node ld-item' + (isEdit ? ' editable' : '') + (isSel ? ' sel' : '');

    const tg = document.createElement('div');
    tg.className = 'ld-tag';
    tg.textContent = node.tag;

    const svgRow = document.createElement('div');
    svgRow.className = 'ld-svg-row';
    svgRow.appendChild(buildSchematicSvg(
      node.type,
      Boolean(!isEdit && pState.powerBefore),
      // ONS lights with its storage bit (rung-in); the one-scan pulse shows on the right wire
      Boolean(!isEdit && (node.type === 'ONS' ? pState.powerBefore : pState.condTrue)),
      Boolean(!isEdit && pState.powerAfter)
    ));

    const tp = document.createElement('div');
    tp.className = 'ld-type';
    tp.textContent = node.type;

    el.append(tg, svgRow, tp);

    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      selectedRungIdx = pathObj.rungIdx;
      if (isEdit) {
        selectedPath = pathObj;
        renderLadder(true);
      } else if (['User_Bit_1', 'User_Bit_2'].includes(node.tag)) {
        sim.plc.bools[node.tag] = !sim.plc.bools[node.tag];
      }
    });

    if (!isEdit && isToggleable(node)) {
      el.classList.add('toggleable');
      el.dataset.toggleTag = node.tag;
    }

    const canWrap = pathObj.branchIdx === null && canWrapType(node.type);
    attachEditDragHandlers(el, pathObj, canWrap);

    return el;
  }

  function isToggleable(node) {
    const tag = node.tag;
    if (!BIT_TYPES.has(node.type) || !tag || tag.includes('.') || FIELD_INPUT_TAGS.has(tag)) return false;
    // ONS storage bits belong to their instruction
    return !(sim.plc.onsBits && Object.hasOwn(sim.plc.onsBits, tag));
  }

  // Right-click toggle in ONLINE / RUN. Delegated so it survives the periodic re-render.
  $('ladderCanvas').addEventListener('contextmenu', (ev) => {
    const el = ev.target.closest('[data-toggle-tag]');
    if (sim.mode !== 'RUN' || !el) return;
    ev.preventDefault();
    const tag = el.dataset.toggleTag;
    sim.plc.bools[tag] = !getBoolTag(sim.plc, tag);
    renderLadder(true);
  });

  // Custom internal memory bits (Controller Tags tab)
  $('xrefAddForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const input = $('xrefNewTag');
    const msg = $('xrefAddMsg');
    const name = input.value.trim();
    const lower = name.toLowerCase();
    const taken = [
      ...BOOL_TAGS, ...OUTPUT_BOOL_TAGS, ...TIMER_TAGS, ...COUNTER_TAGS, ...NUMERIC_TAGS,
      ...Object.keys(sim.plc.bools), ...Object.keys(sim.plc.timers), ...Object.keys(sim.plc.counters),
      ...Object.keys(sim.plc.reals), ...Object.keys(buildCrossReference(sim.rungs)),
    ].some(t => t.toLowerCase() === lower);

    let error = '';
    if (!TAG_NAME_RE.test(name) || name in Object.prototype) {
      error = 'Use letters, digits and _ (start with a letter or _, max 32).';
    } else if (taken) {
      error = `Tag "${name}" already exists.`;
    }
    msg.classList.toggle('err', Boolean(error));
    if (error) {
      msg.textContent = error;
      return;
    }

    sim.plc.bools[name] = false;
    customTags.push(name);
    input.value = '';
    msg.textContent = `Added BOOL ${name}`;
    renderLadder(true);
    onStateChanged();
  });

  // I/O force table
  const clearForcesBtn = document.createElement('button');
  clearForcesBtn.type = 'button';
  clearForcesBtn.className = 'btn btn-sm btn-amber';
  clearForcesBtn.textContent = 'Clear All Forces';
  clearForcesBtn.style.display = 'none';
  clearForcesBtn.addEventListener('click', () => {
    sim.plc.forces = {};
    renderLadder(true);
    onStateChanged();
  });
  $('xrefAddForm').insertBefore(clearForcesBtn, $('xrefAddMsg'));

  // value: true / false forces the tag, null removes the force
  function setForce(tag, value) {
    if (!sim.plc.forces) sim.plc.forces = {};
    if (value === null) delete sim.plc.forces[tag];
    else {
      sim.plc.forces[tag] = value;
      sim.plc.bools[tag] = value;
    }
    renderLadder(true);
    onStateChanged();
  }

  // The table is rebuilt periodically; hold it still while pressed so clicks are not swallowed
  let xrefPressed = false;
  $('xrefTable').addEventListener('pointerdown', () => { xrefPressed = true; });
  const releaseXref = () => { setTimeout(() => { xrefPressed = false; }, 0); };
  window.addEventListener('pointerup', releaseXref);
  window.addEventListener('pointercancel', releaseXref);

  function makeForceCell(tag, active) {
    const td = document.createElement('td');
    td.style.whiteSpace = 'nowrap';
    const buttons = [
      ['F1', 'Force ON', true, active === true ? ' force-on' : ''],
      ['F0', 'Force OFF', false, active === false ? ' force-off' : ''],
      ['Clr', 'Clear force', null, ''],
    ];
    for (const [label, title, value, cls] of buttons) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'force-btn' + cls;
      btn.textContent = label;
      btn.title = title;
      btn.setAttribute('aria-label', `${title}: ${tag}`);
      btn.dataset.forceKey = `${tag}:${label}`;
      btn.style.marginRight = '4px';
      btn.addEventListener('click', () => setForce(tag, value));
      td.appendChild(btn);
    }
    return td;
  }

  function renderXref() {
    const view = $('xrefTable');
    if (!view) return;
    const forces = sim.plc.forces || {};
    clearForcesBtn.style.display = Object.keys(forces).length > 0 ? '' : 'none';
    const focusKey = view.contains(document.activeElement) ? document.activeElement.dataset.forceKey : null;
    view.innerHTML = '';
    const xref = buildCrossReference(sim.rungs);

    const tbl = document.createElement('table');
    tbl.className = 'xref-table';
    const thead = document.createElement('thead');
    thead.innerHTML = '<tr><th>Controller Tag</th><th>Live Value</th><th>Force</th><th>Rung Cross-Reference</th><th>Code Audit</th></tr>';
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    const allTags = Array.from(new Set([
      ...Object.keys(sim.plc.bools),
      ...Object.keys(sim.plc.timers),
      ...Object.keys(sim.plc.counters),
      ...Object.keys(sim.plc.reals),
      ...Object.keys(xref),
    ]));

    for (const tag of allTags) {
      const isNumeric = Object.hasOwn(sim.plc.reals, tag) ||
        Boolean(xref[tag]?.refs.every(r => COMPARE_TYPES.has(r.type)));
      const tr = document.createElement('tr');
      const tdName = document.createElement('td');
      tdName.textContent = tag;
      tdName.style.fontWeight = '700';

      const tdVal = document.createElement('td');
      // Timer/counter members (Jam_Timer.DN) are read from their structure, so they cannot be forced
      const forceable = !isNumeric && !tag.includes('.') && !sim.plc.timers[tag] && !sim.plc.counters[tag];
      const forced = forceable && Object.hasOwn(forces, tag) ? Boolean(forces[tag]) : null;
      if (sim.plc.timers[tag]) {
        const t = sim.plc.timers[tag];
        tdVal.textContent = `ACC=${Math.round(t.acc)} / ${t.preset} ms (DN=${t.dn ? 1 : 0})`;
      } else if (sim.plc.counters[tag]) {
        const c = sim.plc.counters[tag];
        tdVal.textContent = `ACC=${c.acc} / ${c.preset} (DN=${c.dn ? 1 : 0})`;
      } else if (isNumeric) {
        tdVal.textContent = formatNum(getNumericTag(sim.plc, tag));
      } else if (forced !== null) {
        tdVal.textContent = forced ? 'FORCED 1' : 'FORCED 0';
        tdVal.style.color = '#fde047';
        tdVal.style.fontWeight = '700';
      } else {
        const b = getBoolTag(sim.plc, tag);
        tdVal.textContent = b ? '1 (TRUE)' : '0 (FALSE)';
        tdVal.style.color = b ? '#22c55e' : '#8b95a5';
      }

      const entry = xref[tag];
      const tdRefs = document.createElement('td');
      tdRefs.textContent = entry
        ? entry.refs.map(r => `Rung ${r.rungIdx}: ${r.type}${r.destructive ? ' [Write]' : ''}`).join('  •  ')
        : 'Unreferenced';

      const tdStatus = document.createElement('td');
      const pill = document.createElement('span');
      if (entry && entry.hasDoubleCoil) {
        pill.className = 'warn-pill';
        pill.textContent = 'DOUBLE OTE COIL';
      } else if (entry && entry.hasMixedLatch) {
        pill.className = 'warn-pill';
        pill.textContent = 'MIXED OTE + LATCH';
      } else if (entry && entry.hasDuplicateOns) {
        pill.className = 'warn-pill';
        pill.textContent = 'DUPLICATE ONS BIT';
      } else {
        pill.className = 'ok-pill';
        pill.textContent = 'OK';
      }
      tdStatus.appendChild(pill);

      const tdForce = forceable ? makeForceCell(tag, forced) : document.createElement('td');
      tr.append(tdName, tdVal, tdForce, tdRefs, tdStatus);
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    view.appendChild(tbl);
    if (focusKey) view.querySelector(`[data-force-key="${CSS.escape(focusKey)}"]`)?.focus();
  }

  // JSON Save / Load
  $('btnSaveJson').addEventListener('click', () => {
    const data = { version: 1, exerciseId: sim.mission.activeId, rungs: sim.rungs };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ursaladder-program.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  });

  // Imported files are untrusted: tags and presets end up in rendered markup and in the PLC scan
  const isOperand = v => isNumericLiteral(v) ||
    (typeof v === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,31}(\.[A-Za-z]{1,8})?$/.test(v));

  function isValidNode(node, inBranch) {
    if (!node || typeof node !== 'object') return false;
    if (node.type === 'BRANCH') {
      return !inBranch && Array.isArray(node.legs) && node.legs.length > 0 &&
        node.legs.every(leg => Array.isArray(leg) && leg.every(n => isValidNode(n, true)));
    }
    return TYPE_OPTIONS.includes(node.type) && isOperand(node.tag) &&
      (node.preset === undefined || Number.isFinite(node.preset)) &&
      (!COMPARE_TYPES.has(node.type) || isOperand(node.sourceB));
  }

  const isValidRung = rung => Boolean(rung) && Array.isArray(rung.nodes) &&
    rung.nodes.every(n => isValidNode(n, false)) &&
    (rung.comment === undefined || typeof rung.comment === 'string');

  $('btnLoadJson').addEventListener('click', () => $('jsonFileInput').click());

  $('jsonFileInput').addEventListener('change', async () => {
    const input = $('jsonFileInput');
    const file = input.files[0];
    if (!file) return;
    input.value = ''; // allow the same file to be picked again
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      alert('Could not load program: the file is not valid JSON.');
      return;
    }
    if (!Array.isArray(data?.rungs) || !data.rungs.every(isValidRung)) {
      alert('Could not load program: the file does not contain a valid rung list.');
      return;
    }
    pushUndo();
    sim.rungs = data.rungs;
    undoOwner = sim.rungs; // keep the undo history across the replacement
    selectedPath = null;
    selectedRungIdx = 0;
    setPlcMode(sim, 'EDIT');
    syncModeUi();
    renderLadder(true);
    onStateChanged();
  });

  // Swap the comment for an input; commits in place on blur/Enter (Escape cancels)
  function editComment(cmt, rung, rIdx) {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'ld-comment-input mono';
    input.value = rung.comment || '';
    input.placeholder = `Rung ${rIdx} comment`;
    input.maxLength = 200;
    input.addEventListener('click', ev => ev.stopPropagation());

    let cancelled = false;
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') cancelled = true;
      if (ev.key === 'Enter' || ev.key === 'Escape') input.blur();
    });
    input.addEventListener('blur', () => {
      const text = input.value.trim();
      if (!cancelled && text !== (rung.comment || '') && sim.rungs.includes(rung)) {
        pushUndo();
        rung.comment = text;
      }
      cmt.textContent = `// ${rung.comment || 'Rung ' + rIdx}`;
      // No full re-render here: it would swallow the click that caused the blur
      queueMicrotask(() => { if (input.isConnected) input.replaceWith(cmt); });
    });

    cmt.replaceWith(input);
    input.focus();
  }

  let lastDrawTs = 0;
  function renderLadder(force = false) {
    syncRungOwner();
    const now = performance.now();
    if (!force && now - lastDrawTs < 110) return;
    lastDrawTs = now;

    // Do not wipe active DOM drag!
    if (!force && dragPayload) return;

    if (force || !xrefPressed) renderXref();

    // The program is static while offline; rebuilding it would close open dropdowns and text inputs
    if (!force && sim.mode === 'EDIT') return;

    renderPropBar();
    updateUndoBtn();

    const wrap = $('ladderCanvas');
    wrap.innerHTML = '';
    const isEdit = sim.mode === 'EDIT';

    sim.rungs.forEach((rung, rIdx) => {
      const row = document.createElement('div');
      row.className = 'ld-rung' + (isEdit && rIdx === selectedRungIdx ? ' selected' : '');

      const rNum = document.createElement('div');
      rNum.className = 'ld-rung-num';
      rNum.textContent = String(rIdx);
      rNum.addEventListener('click', () => {
        selectedRungIdx = rIdx;
        selectedPath = null;
        renderLadder(true);
      });

      const body = document.createElement('div');
      const rungOutOn = Boolean(!isEdit && sim.powerMap[`R${rIdx}`]);
      body.className = 'ld-rung-body' + (isEdit ? ' edit' : '') + (rungOutOn ? ' out-on' : '');

      const hdr = document.createElement('div');
      hdr.className = 'ld-rung-hdr';
      const cmt = document.createElement('div');
      cmt.className = 'ld-comment';
      cmt.textContent = `// ${rung.comment || 'Rung ' + rIdx}`;
      if (isEdit) {
        cmt.classList.add('editable');
        cmt.title = 'Click to edit rung comment';
        cmt.addEventListener('click', (ev) => {
          ev.stopPropagation();
          selectedRungIdx = rIdx;
          editComment(cmt, rung, rIdx);
        });
      }
      hdr.appendChild(cmt);

      if (isEdit && sim.rungs.length > 1) {
        const rmBtn = document.createElement('button');
        rmBtn.className = 'btn btn-sm btn-red';
        rmBtn.textContent = 'Delete Rung';
        rmBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          pushUndo();
          sim.rungs.splice(rIdx, 1);
          selectedRungIdx = Math.max(0, selectedRungIdx - 1);
          selectedPath = null;
          renderLadder(true);
          onStateChanged();
        });
        hdr.appendChild(rmBtn);
      }

      const track = document.createElement('div');
      track.className = 'ld-track';
      attachDropTarget(track, { rungIdx: rIdx, branchIdx: null, legIdx: null });

      // Initial wire spacer right off the left power rail
      track.appendChild(makeDropZone(!isEdit));

      rung.nodes.forEach((node, nIdx) => {
        const pKey = `R${rIdx}.${nIdx}`;
        const pSt = sim.powerMap[pKey] || {};
        const isLast = nIdx === rung.nodes.length - 1;
        const isOut = OUTPUT_TYPES.has(node.type);

        // Right-justify trailing output instruction cleanly along continuous wire
        if (isLast && isOut) {
          const growWire = document.createElement('div');
          growWire.className = 'ld-wire grow' + (!isEdit && pSt.powerBefore ? ' on' : '');
          track.appendChild(growWire);
        }

        if (node.type === 'BRANCH') {
          const br = document.createElement('div');
          br.className = 'ld-branch ld-item' +
            (!isEdit && pSt.powerBefore ? ' in-on' : '') +
            (!isEdit && pSt.powerAfter ? ' out-on' : '');

          node.legs.forEach((leg, lIdx) => {
            const legEl = document.createElement('div');
            legEl.className = 'ld-branch-leg';
            attachDropTarget(legEl, { rungIdx: rIdx, branchIdx: nIdx, legIdx: lIdx });
            legEl.appendChild(makeDropZone(!isEdit && pSt.powerBefore));

            leg.forEach((ln, lnIdx) => {
              const lk = `${pKey}.L${lIdx}.${lnIdx}`;
              const ls = sim.powerMap[lk] || {};
              legEl.appendChild(makeInstrEl(ln, lk, { rungIdx: rIdx, branchIdx: nIdx, legIdx: lIdx, nodeIdx: lnIdx }));
              legEl.appendChild(makeDropZone(!isEdit && ls.powerAfter));
            });

            const legFill = document.createElement('div');
            const lastLegKey = `${pKey}.L${lIdx}.${leg.length - 1}`;
            const lastLegOn = leg.length > 0 ? Boolean(sim.powerMap[lastLegKey]?.powerAfter) : Boolean(pSt.powerBefore);
            legFill.className = 'ld-wire grow' + (!isEdit && lastLegOn ? ' on' : '');
            legEl.appendChild(legFill);

            br.appendChild(legEl);
          });
          track.appendChild(br);
        } else {
          track.appendChild(makeInstrEl(node, pKey, { rungIdx: rIdx, branchIdx: null, legIdx: null, nodeIdx: nIdx }));
        }

        track.appendChild(makeDropZone(!isEdit && pSt.powerAfter));

        if (isLast && !isOut) {
          const endFill = document.createElement('div');
          endFill.className = 'ld-wire grow' + (!isEdit && pSt.powerAfter ? ' on' : '');
          track.appendChild(endFill);
        }
      });

      if (rung.nodes.length === 0) {
        const emptyFill = document.createElement('div');
        emptyFill.className = 'ld-wire grow' + (!isEdit ? ' on' : '');
        track.appendChild(emptyFill);
      }

      body.append(hdr, track);
      row.append(rNum, body);
      row.addEventListener('click', () => {
        if (isEdit) {
          selectedRungIdx = rIdx;
          renderLadder(true);
        }
      });
      wrap.appendChild(row);
    });
  }

  syncModeUi();
  return { renderLadder, syncModeUi };
}
