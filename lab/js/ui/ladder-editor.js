// PLC Ladder Logic Editor — Continuous Seamless SVG Schematic Wires + Drag-and-Drop (OFFLINE/EDIT only)
import { buildCrossReference, getBoolTag } from '../core/ladder.js';
import { setPlcMode } from '../core/store.js';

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
];
const TIMER_TAGS = ['Jam_Timer', 'Delay_Timer'];
const COUNTER_TAGS = ['Box_Counter', 'Part_Counter'];
const OUTPUT_BOOL_TAGS = ['Permissives_OK', 'Conv_Run_Cmd', 'Divert_Sol_Cmd', 'User_Bit_1', 'User_Bit_2'];
const OUTPUT_TYPES = new Set(['OTE', 'OTL', 'OTU', 'TON', 'TOF', 'CTU', 'RES']);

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
  if (type === 'TON' || type === 'TOF') return { type, tag: 'Jam_Timer', preset: 4000 };
  if (type === 'CTU') return { type, tag: 'Box_Counter', preset: 100 };
  if (type === 'RES') return { type, tag: 'Jam_Timer' };
  if (type === 'OTE' || type === 'OTL' || type === 'OTU') {
    return { type, tag: rungHintIdx === 3 ? 'Divert_Sol_Cmd' : 'Conv_Run_Cmd' };
  }
  return { type, tag: rungHintIdx === 3 ? 'PE_02_Blocked' : 'PE_01_Blocked' };
}

export function initLadderEditor(sim, onStateChanged) {
  const $ = id => document.getElementById(id);

  let selectedRungIdx = 0;
  let selectedPath = null; // { rungIdx, branchIdx, legIdx, nodeIdx }
  let dragPayload = null;  // Fallback in-memory drag payload alongside dataTransfer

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
      ? 'EDIT MODE: Drag instructions onto rungs (or click to edit Tag/Type).'
      : 'Locked while Online — switch to OFFLINE / EDIT to drag, add, or edit instructions.';
    document.querySelectorAll('#idePalette .pal-btn').forEach(b => {
      b.disabled = !isEdit;
      if (b.dataset.add) b.draggable = isEdit;
    });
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
      const newNode = createNodeFromType(type, selectedRungIdx);

      if (selectedPath && selectedPath.branchIdx !== null && type !== 'BRANCH') {
        const br = rung.nodes[selectedPath.branchIdx];
        if (br && br.type === 'BRANCH') {
          br.legs[selectedPath.legIdx].push(newNode);
          renderLadder(true);
          onStateChanged();
          return;
        }
      }

      const isInput = !OUTPUT_TYPES.has(type);
      const last = rung.nodes[rung.nodes.length - 1];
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
      const newNode = createNodeFromType(payload.type, target.rungIdx);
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

    if (['XIC', 'XIO', 'OTE', 'OTL', 'OTU', 'TON', 'TOF', 'CTU', 'RES'].includes(node.type)) {
      const selType = document.createElement('select');
      ['XIC', 'XIO', 'OTE', 'OTL', 'OTU', 'TON', 'TOF', 'CTU', 'RES'].forEach(t => {
        const o = document.createElement('option');
        o.value = t;
        o.textContent = t;
        if (t === node.type) o.selected = true;
        selType.appendChild(o);
      });
      selType.addEventListener('change', () => {
        node.type = selType.value;
        if (node.type === 'TON' || node.type === 'TOF') { node.tag = 'Jam_Timer'; node.preset = node.preset || 4000; }
        else if (node.type === 'CTU') { node.tag = 'Box_Counter'; node.preset = node.preset || 100; }
        renderLadder(true);
        onStateChanged();
      });
      bar.appendChild(selType);

      const selTag = document.createElement('select');
      const pool = (node.type === 'TON' || node.type === 'TOF') ? [...TIMER_TAGS]
        : (node.type === 'CTU' ? [...COUNTER_TAGS]
          : (node.type === 'RES' ? [...TIMER_TAGS, ...COUNTER_TAGS]
            : (['OTE', 'OTL', 'OTU'].includes(node.type) ? [...OUTPUT_BOOL_TAGS] : [...BOOL_TAGS])));
      if (!pool.includes(node.tag)) pool.unshift(node.tag);
      pool.forEach(tg => {
        const o = document.createElement('option');
        o.value = tg;
        o.textContent = tg;
        if (tg === node.tag) o.selected = true;
        selTag.appendChild(o);
      });
      selTag.addEventListener('change', () => {
        node.tag = selTag.value;
        renderLadder(true);
        onStateChanged();
      });
      bar.appendChild(selTag);

      if (['TON', 'TOF', 'CTU'].includes(node.type)) {
        const pLbl = document.createElement('span');
        pLbl.textContent = 'Preset:';
        pLbl.style.color = '#8b95a5';
        const pIn = document.createElement('input');
        pIn.type = 'number';
        pIn.value = node.preset || 1000;
        pIn.style.width = '88px';
        pIn.addEventListener('change', () => {
          node.preset = Math.max(50, Number(pIn.value) || 1000);
          renderLadder(true);
          onStateChanged();
        });
        bar.append(pLbl, pIn);
      }

      if (selectedPath.branchIdx === null && (node.type === 'XIC' || node.type === 'XIO')) {
        const wrapBtn = document.createElement('button');
        wrapBtn.className = 'btn btn-sm btn-amber';
        wrapBtn.textContent = '⑂ Wrap in Parallel Seal-In Branch';
        wrapBtn.addEventListener('click', () => {
          const r = sim.rungs[selectedPath.rungIdx];
          const orig = r.nodes[selectedPath.nodeIdx];
          r.nodes[selectedPath.nodeIdx] = {
            type: 'BRANCH',
            legs: [
              [orig],
              [{ type: 'XIC', tag: 'Conv_Run_Cmd' }],
            ],
          };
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
          const r = sim.rungs[pathObj.rungIdx];
          const orig = r.nodes[pathObj.nodeIdx];
          r.nodes[pathObj.nodeIdx] = {
            type: 'BRANCH',
            legs: [
              [orig],
              [{ type: 'XIC', tag: 'Conv_Run_Cmd' }],
            ],
          };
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
      Boolean(!isEdit && pState.condTrue),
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

    const canWrap = pathObj.branchIdx === null && (node.type === 'XIC' || node.type === 'XIO');
    attachEditDragHandlers(el, pathObj, canWrap);

    return el;
  }

  function renderXref() {
    const view = $('xrefView');
    if (!view) return;
    view.innerHTML = '';
    const xref = buildCrossReference(sim.rungs);

    const tbl = document.createElement('table');
    tbl.className = 'xref-table';
    const thead = document.createElement('thead');
    thead.innerHTML = '<tr><th>Controller Tag</th><th>Live Value</th><th>Rung Cross-Reference</th><th>Code Audit</th></tr>';
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    const allTags = Array.from(new Set([
      ...Object.keys(sim.plc.bools),
      ...Object.keys(sim.plc.timers),
      ...Object.keys(sim.plc.counters),
      ...Object.keys(xref),
    ]));

    for (const tag of allTags) {
      const tr = document.createElement('tr');
      const tdName = document.createElement('td');
      tdName.textContent = tag;
      tdName.style.fontWeight = '700';

      const tdVal = document.createElement('td');
      if (sim.plc.timers[tag]) {
        const t = sim.plc.timers[tag];
        tdVal.textContent = `ACC=${Math.round(t.acc)} / ${t.preset} ms (DN=${t.dn ? 1 : 0})`;
      } else if (sim.plc.counters[tag]) {
        const c = sim.plc.counters[tag];
        tdVal.textContent = `ACC=${c.acc} / ${c.preset} (DN=${c.dn ? 1 : 0})`;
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
      } else {
        pill.className = 'ok-pill';
        pill.textContent = 'OK';
      }
      tdStatus.appendChild(pill);

      tr.append(tdName, tdVal, tdRefs, tdStatus);
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    view.appendChild(tbl);
  }

  let lastDrawTs = 0;
  function renderLadder(force = false) {
    const now = performance.now();
    if (!force && now - lastDrawTs < 110) return;
    lastDrawTs = now;

    // Do not wipe active DOM drag!
    if (!force && dragPayload) return;

    renderPropBar();
    renderXref();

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
      hdr.appendChild(cmt);

      if (isEdit && sim.rungs.length > 1) {
        const rmBtn = document.createElement('button');
        rmBtn.className = 'btn btn-sm btn-red';
        rmBtn.textContent = 'Delete Rung';
        rmBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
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
