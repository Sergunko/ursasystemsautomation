// Layer 3 UI: Editable North-American Ladder Logic IDE + Tags & Cross-Reference Inspector
import { buildCrossReference, getBoolTag } from '../core/ladder.js';
import { setPlcMode } from '../core/store.js';

const BOOL_TAGS = [
  'Safety_Relay_OK',
  'PB_Stop_NC',
  'PB_Start_NO',
  'PE_01_Blocked',
  'VFD_Faulted',
  'Permissives_OK',
  'Conv_Run_Cmd',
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
const OUTPUT_BOOL_TAGS = ['Permissives_OK', 'Conv_Run_Cmd', 'User_Bit_1', 'User_Bit_2'];

export function initLadderEditor(sim, onStateChanged) {
  const $ = id => document.getElementById(id);

  let selectedRungIdx = 0;
  let selectedPath = null; // { rungIdx, legIdx (null or 0/1), branchIdx (null or number), nodeIdx }
  let activeIdeTab = 'rungs';

  // PLC Mode Toggle (RUN vs EDIT)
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
    $('btnPlcRun').classList.toggle('btn-green', !isEdit);
    $('btnPlcEdit').classList.toggle('btn-amber', isEdit);
    document.querySelectorAll('#idePalette .pal-btn').forEach(b => { b.disabled = !isEdit; });
    $('propBar').style.display = isEdit ? 'flex' : 'none';
  }

  // IDE Subtabs (Main Rungs vs Tags & Cross-Ref)
  document.querySelectorAll('[data-idetab]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeIdeTab = btn.dataset.idetab;
      $('ladderCanvas').style.display = activeIdeTab === 'rungs' ? 'block' : 'none';
      $('xrefView').style.display = activeIdeTab === 'tags' ? 'block' : 'none';
      $('tabBtnRungs').style.color = activeIdeTab === 'rungs' ? '#22d3ee' : '';
      $('tabBtnTags').style.color = activeIdeTab === 'tags' ? '#22d3ee' : '';
      renderLadder(true);
    });
  });

  // Palette: Insert Instruction into Selected Rung (or Selected Branch Leg!)
  document.querySelectorAll('.pal-btn[data-add]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (sim.mode !== 'EDIT') return;
      const type = btn.dataset.add;
      const rung = sim.rungs[selectedRungIdx];
      if (!rung) return;

      let newNode;
      if (type === 'BRANCH') {
        newNode = {
          type: 'BRANCH',
          legs: [
            [{ type: 'XIC', tag: 'PB_Start_NO' }],
            [{ type: 'XIC', tag: 'Conv_Run_Cmd' }],
          ],
        };
      } else if (type === 'TON' || type === 'TOF') {
        newNode = { type, tag: 'Jam_Timer', preset: 4000 };
      } else if (type === 'CTU') {
        newNode = { type, tag: 'Box_Counter', preset: 100 };
      } else if (type === 'RES') {
        newNode = { type, tag: 'Jam_Timer' };
      } else if (type === 'OTE' || type === 'OTL' || type === 'OTU') {
        newNode = { type, tag: 'User_Bit_1' };
      } else {
        newNode = { type, tag: 'PE_01_Blocked' };
      }

      // If a branch leg node is selected and we're adding a non-branch instruction, append inside that leg
      if (selectedPath && selectedPath.branchIdx !== null && type !== 'BRANCH') {
        const br = rung.nodes[selectedPath.branchIdx];
        if (br && br.type === 'BRANCH') {
          br.legs[selectedPath.legIdx].push(newNode);
          renderLadder(true);
          onStateChanged();
          return;
        }
      }

      // Otherwise insert before trailing output coil if adding input contact/branch, or at end
      const isInput = type === 'XIC' || type === 'XIO' || type === 'BRANCH';
      const last = rung.nodes[rung.nodes.length - 1];
      const lastIsOut = last && ['OTE', 'OTL', 'OTU', 'TON', 'TOF', 'CTU', 'RES'].includes(last.type);
      if (isInput && lastIsOut) {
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
      comment: 'User Rung',
      nodes: [{ type: 'XIC', tag: 'User_Bit_1' }, { type: 'OTE', tag: 'User_Bit_2' }],
    });
    selectedRungIdx = sim.rungs.length - 1;
    selectedPath = null;
    renderLadder(true);
    onStateChanged();
  });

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
      span.style.color = '#94a3b8';
      span.textContent = `EDIT MODE (Rung ${selectedRungIdx} selected) — Click any instruction below to change its Type/Tag/Preset, wrap in a Seal-In Branch, or Delete.`;
      bar.appendChild(span);
      return;
    }

    const lbl = document.createElement('strong');
    lbl.style.color = '#22d3ee';
    lbl.textContent = `Selected: ${node.type}`;
    bar.appendChild(lbl);

    // Type selector
    if (['XIC', 'XIO', 'OTE', 'OTL', 'OTU', 'TON', 'TOF', 'CTU', 'RES'].includes(node.type)) {
      const selType = document.createElement('select');
      ['XIC', 'XIO', 'OTE', 'OTL', 'OTU', 'TON', 'TOF', 'CTU', 'RES'].forEach(t => {
        const o = document.createElement('option');
        o.value = t; o.textContent = t;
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

      // Tag selector
      const selTag = document.createElement('select');
      const pool = (node.type === 'TON' || node.type === 'TOF') ? TIMER_TAGS
        : (node.type === 'CTU' ? COUNTER_TAGS
          : (node.type === 'RES' ? [...TIMER_TAGS, ...COUNTER_TAGS]
            : (['OTE', 'OTL', 'OTU'].includes(node.type) ? OUTPUT_BOOL_TAGS : BOOL_TAGS)));
      if (!pool.includes(node.tag)) pool.unshift(node.tag);
      pool.forEach(tg => {
        const o = document.createElement('option');
        o.value = tg; o.textContent = tg;
        if (tg === node.tag) o.selected = true;
        selTag.appendChild(o);
      });
      selTag.addEventListener('change', () => {
        node.tag = selTag.value;
        renderLadder(true);
        onStateChanged();
      });
      bar.appendChild(selTag);

      // Preset input for TON/TOF/CTU
      if (['TON', 'TOF', 'CTU'].includes(node.type)) {
        const pIn = document.createElement('input');
        pIn.type = 'number';
        pIn.value = node.preset || 1000;
        pIn.style.width = '90px';
        pIn.addEventListener('change', () => {
          node.preset = Math.max(100, Number(pIn.value) || 1000);
          renderLadder(true);
          onStateChanged();
        });
        bar.appendChild(pIn);
      }

      // Quick "Wrap in Parallel Seal-In Branch" button for top-level XIC/XIO!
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

    // Delete instruction button
    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-sm btn-red';
    delBtn.textContent = '✕ Delete';
    delBtn.addEventListener('click', () => {
      const r = sim.rungs[selectedPath.rungIdx];
      if (selectedPath.branchIdx !== null) {
        const br = r.nodes[selectedPath.branchIdx];
        br.legs[selectedPath.legIdx].splice(selectedPath.nodeIdx, 1);
        if (br.legs[selectedPath.legIdx].length === 0) br.legs.splice(selectedPath.legIdx, 1);
        if (br.legs.length === 1) r.nodes.splice(selectedPath.branchIdx, 1, ...br.legs[0]);
        else if (br.legs.length === 0) r.nodes.splice(selectedPath.branchIdx, 1);
      } else {
        r.nodes.splice(selectedPath.nodeIdx, 1);
      }
      selectedPath = null;
      renderLadder(true);
      onStateChanged();
    });
    bar.appendChild(delBtn);
  }

  function symFor(type) {
    if (type === 'XIC') return '] [';
    if (type === 'XIO') return ']/[';
    if (type === 'OTE') return '( )';
    if (type === 'OTL') return '(L)';
    if (type === 'OTU') return '(U)';
    if (type === 'RES') return '(RES)';
    return type;
  }

  function makeInstrEl(node, pKey, pathObj) {
    const pState = sim.powerMap[pKey] || {};
    const isSel = selectedPath &&
      selectedPath.rungIdx === pathObj.rungIdx &&
      selectedPath.branchIdx === pathObj.branchIdx &&
      selectedPath.legIdx === pathObj.legIdx &&
      selectedPath.nodeIdx === pathObj.nodeIdx;

    if (['TON', 'TOF', 'CTU'].includes(node.type)) {
      const box = document.createElement('div');
      const data = node.type === 'CTU'
        ? (sim.plc.counters[node.tag] || { preset: node.preset, acc: 0, cu: false, dn: false })
        : (sim.plc.timers[node.tag] || { preset: node.preset, acc: 0, en: false, tt: false, dn: false });
      box.className = 'fb-box' + (data.dn ? ' done' : (pState.condTrue ? ' on' : '')) + (isSel ? ' sel' : '');
      const head = document.createElement('div');
      head.className = 'fb-head';
      head.textContent = `${node.type}  •  ${node.tag}`;
      const body = document.createElement('div');
      body.className = 'fb-body';
      const r1 = document.createElement('div'); r1.className = 'fb-row';
      r1.innerHTML = '<span>Preset</span>';
      const s1 = document.createElement('span'); s1.textContent = node.type === 'CTU' ? String(node.preset) : `${node.preset} ms`;
      r1.appendChild(s1);
      const r2 = document.createElement('div'); r2.className = 'fb-row';
      r2.innerHTML = '<span>Accum</span>';
      const s2 = document.createElement('span'); s2.textContent = node.type === 'CTU' ? String(data.acc) : `${Math.round(data.acc)} ms`;
      r2.appendChild(s2);
      const bits = document.createElement('div'); bits.className = 'fb-bits';
      if (node.type === 'CTU') {
        const b1 = document.createElement('span'); b1.className = 'fb-bit' + (data.cu ? ' on' : ''); b1.textContent = '.CU';
        const b2 = document.createElement('span'); b2.className = 'fb-bit' + (data.dn ? ' on' : ''); b2.textContent = '.DN';
        bits.append(b1, b2);
      } else {
        const b1 = document.createElement('span'); b1.className = 'fb-bit' + (data.en ? ' on' : ''); b1.textContent = '.EN';
        const b2 = document.createElement('span'); b2.className = 'fb-bit' + (data.tt ? ' on' : ''); b2.textContent = '.TT';
        const b3 = document.createElement('span'); b3.className = 'fb-bit' + (data.dn ? ' red' : ''); b3.textContent = '.DN';
        bits.append(b1, b2, b3);
      }
      body.append(r1, r2, bits);
      box.append(head, body);
      box.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectedRungIdx = pathObj.rungIdx;
        if (sim.mode === 'EDIT') { selectedPath = pathObj; renderLadder(true); }
      });
      return box;
    }

    const el = document.createElement('div');
    el.className = 'instr' + (isSel ? ' sel' : '');
    const tg = document.createElement('div'); tg.className = 'i-tag'; tg.textContent = node.tag;
    const sy = document.createElement('div'); sy.className = 'i-sym' + (pState.condTrue ? ' on' : ''); sy.textContent = symFor(node.type);
    const sb = document.createElement('div'); sb.className = 'i-sub'; sb.textContent = node.type;
    el.append(tg, sy, sb);
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      selectedRungIdx = pathObj.rungIdx;
      if (sim.mode === 'EDIT') {
        selectedPath = pathObj;
        renderLadder(true);
      } else if (['User_Bit_1', 'User_Bit_2'].includes(node.tag)) {
        // Allow toggling user test bits live in RUN mode!
        sim.plc.bools[node.tag] = !sim.plc.bools[node.tag];
      }
    });
    return el;
  }

  function renderXref() {
    const view = $('xrefView');
    view.innerHTML = '';
    const xref = buildCrossReference(sim.rungs);

    const tbl = document.createElement('table');
    tbl.className = 'xref-table';
    const thead = document.createElement('thead');
    thead.innerHTML = '<tr><th>Tag Name</th><th>Live Value</th><th>References (Rung / Type / Destructive)</th><th>Audit Status</th></tr>';
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    const allTags = Array.from(new Set([...Object.keys(sim.plc.bools), ...Object.keys(sim.plc.timers), ...Object.keys(sim.plc.counters), ...Object.keys(xref)]));

    for (const tag of allTags) {
      const tr = document.createElement('tr');
      const tdName = document.createElement('td'); tdName.textContent = tag; tdName.style.fontWeight = '700';

      const tdVal = document.createElement('td');
      if (sim.plc.timers[tag]) {
        const t = sim.plc.timers[tag];
        tdVal.textContent = `ACC=${Math.round(t.acc)}/${t.preset}ms DN=${t.dn ? 1 : 0}`;
      } else if (sim.plc.counters[tag]) {
        const c = sim.plc.counters[tag];
        tdVal.textContent = `ACC=${c.acc}/${c.preset} DN=${c.dn ? 1 : 0}`;
      } else {
        const b = getBoolTag(sim.plc, tag);
        tdVal.textContent = b ? '1 (TRUE)' : '0 (FALSE)';
        tdVal.style.color = b ? '#22c55e' : '#94a3b8';
      }

      const entry = xref[tag];
      const tdRefs = document.createElement('td');
      tdRefs.textContent = entry
        ? entry.refs.map(r => `R${r.rungIdx}:${r.type}(${r.destructive ? 'D' : 'R'})`).join(', ')
        : '—';

      const tdStatus = document.createElement('td');
      const pill = document.createElement('span');
      if (entry && entry.hasDoubleCoil) {
        pill.className = 'warn-pill'; pill.textContent = 'DOUBLE OTE COIL!';
      } else if (entry && entry.hasMixedLatch) {
        pill.className = 'warn-pill'; pill.textContent = 'MIXED OTE + LATCH!';
      } else {
        pill.className = 'ok-pill'; pill.textContent = 'CLEAN';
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
    if (!force && now - lastDrawTs < 120) return; // Smooth ~8 Hz DOM update for live rungs!
    lastDrawTs = now;

    if (activeIdeTab === 'tags') {
      renderXref();
      return;
    }

    renderPropBar();
    const wrap = $('ladderCanvas');
    wrap.innerHTML = '';
    const isEdit = sim.mode === 'EDIT';

    sim.rungs.forEach((rung, rIdx) => {
      const row = document.createElement('div');
      row.className = 'rung' + (rIdx === selectedRungIdx && isEdit ? ' selected' : '');

      const rNum = document.createElement('div');
      rNum.className = 'rung-num' + (isEdit ? ' edit' : '');
      rNum.textContent = String(rIdx);
      rNum.addEventListener('click', () => { selectedRungIdx = rIdx; selectedPath = null; renderLadder(true); });

      const right = document.createElement('div');
      const top = document.createElement('div');
      top.className = 'rung-top';
      const cmt = document.createElement('div');
      cmt.className = 'rung-comment';
      cmt.textContent = `// ${rung.comment || 'Rung ' + rIdx}`;
      top.appendChild(cmt);

      if (isEdit && sim.rungs.length > 1) {
        const rmBtn = document.createElement('button');
        rmBtn.className = 'btn btn-sm btn-red';
        rmBtn.textContent = 'Delete Rung';
        rmBtn.addEventListener('click', () => {
          sim.rungs.splice(rIdx, 1);
          selectedRungIdx = Math.max(0, selectedRungIdx - 1);
          selectedPath = null;
          renderLadder(true);
          onStateChanged();
        });
        top.appendChild(rmBtn);
      }

      const wire = document.createElement('div');
      wire.className = 'rung-wire' + (isEdit ? ' edit' : '');

      const wLead = document.createElement('div');
      wLead.className = 'w-seg' + (!isEdit ? ' on' : '');
      wire.appendChild(wLead);

      rung.nodes.forEach((node, nIdx) => {
        const pKey = `R${rIdx}.${nIdx}`;
        const pSt = sim.powerMap[pKey] || {};
        const isLast = nIdx === rung.nodes.length - 1;
        const isOut = ['OTE', 'OTL', 'OTU', 'TON', 'TOF', 'CTU', 'RES'].includes(node.type);

        if (isLast && isOut) {
          const sp = document.createElement('div');
          sp.className = 'w-seg grow' + (!isEdit && pSt.powerBefore ? ' on' : '');
          wire.appendChild(sp);
        }

        if (node.type === 'BRANCH') {
          const br = document.createElement('div');
          br.className = 'branch' + (!isEdit && pSt.powerAfter ? ' on' : '');
          node.legs.forEach((leg, lIdx) => {
            const legEl = document.createElement('div');
            legEl.className = 'branch-leg';
            const wl = document.createElement('div');
            wl.className = 'w-seg' + (!isEdit && pSt.powerBefore ? ' on' : '');
            legEl.appendChild(wl);
            leg.forEach((ln, lnIdx) => {
              const lk = `${pKey}.L${lIdx}.${lnIdx}`;
              const ls = sim.powerMap[lk] || {};
              legEl.appendChild(makeInstrEl(ln, lk, { rungIdx: rIdx, branchIdx: nIdx, legIdx: lIdx, nodeIdx: lnIdx }));
              const wa = document.createElement('div');
              wa.className = 'w-seg grow' + (!isEdit && ls.powerAfter ? ' on' : '');
              legEl.appendChild(wa);
            });
            br.appendChild(legEl);
          });
          wire.appendChild(br);
        } else {
          wire.appendChild(makeInstrEl(node, pKey, { rungIdx: rIdx, branchIdx: null, legIdx: null, nodeIdx: nIdx }));
        }

        const wAfter = document.createElement('div');
        wAfter.className = 'w-seg' + (isLast && !isOut ? ' grow' : '') + (!isEdit && pSt.powerAfter ? ' on' : '');
        wire.appendChild(wAfter);
      });

      right.append(top, wire);
      row.append(rNum, right);
      row.addEventListener('click', () => {
        if (isEdit) { selectedRungIdx = rIdx; renderLadder(true); }
      });
      wrap.appendChild(row);
    });
  }

  syncModeUi();
  return { renderLadder, syncModeUi };
}
