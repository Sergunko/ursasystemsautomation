// UrsaArch UI. All engineering rules live in arch-core.js; this file only renders and edits state.
import {
  SCENARIOS, createArchState, applyReferenceSolution, resetStarterState,
  placePartInSlot, clearSlot, toggleEdge, getComponentInfo, simulateFault, gradeScenario,
} from './arch-core.js';

const STORE_KEY = 'ursaArch_v1';

const GOALS = {
  power_2n: 'Side A is built. Complete an independent B side so the server rack and cooling plant survive a utility blackout, UPS maintenance and a bus fault, without ever cross-tying A to B.',
  cooling_loop: 'Finish the plant so the hall stays cold through a CRAH loss, chiller maintenance, winter free cooling and the chiller restart gap after a power transfer.',
  bms_epms_net: 'Dual-home BMS and EPMS equipment to both OT switches, and make the OT Firewall the only path to Enterprise IT.',
};
const SHORT = { power_2n: '⚡ 2N Power', cooling_loop: '❄ Chilled Water', bms_epms_net: '🖧 BMS / EPMS' };
const LOAD_NAMES = {
  load_rack: 'Dual-Corded Server Rack', load_cooling: 'Cooling Plant', load_aisle: 'Server Hall Cooling',
  bms: 'BMS (Mechanical Control)', epms: 'EPMS (SOE Historian)',
};
const HINTS = {
  inspect: 'Tap any block to learn why it is designed that way. Tap an empty slot to install its part.',
  place: 'Pick a part, then tap a slot (or drag the part onto it). "Recommended" installs what the slot expects.',
  connect: 'Tap one block, then another, to add or remove the link between them. Tap any wire to remove it.',
  remove: 'Tap an installed part to remove it. Fixed sources, field devices and loads stay.',
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/* ---------------- persistence ---------------- */

function loadStore() {
  try {
    const data = JSON.parse(localStorage.getItem(STORE_KEY));
    if (data && typeof data === 'object') return { completed: data.completed || {}, designs: data.designs || {}, current: data.current };
  } catch { /* storage blocked or corrupt: start fresh */ }
  return { completed: {}, designs: {}, current: null };
}
const store = loadStore();
function save() {
  // Another tab may have saved since this one loaded: merge its progress, and only overwrite the current design
  const disk = loadStore();
  store.completed = { ...disk.completed, ...store.completed };
  store.designs = { ...store.designs, ...disk.designs };
  store.current = state.scenarioId;
  store.designs[state.scenarioId] = { slots: state.slots, edges: state.edges };
  try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch { /* private mode */ }
}

// Restore a saved design, dropping anything the current engine no longer recognises.
function openState(id) {
  const st = createArchState(id);
  const sc = SCENARIOS.find((s) => s.id === id);
  const saved = store.designs[id];
  if (!saved || !saved.slots || !Array.isArray(saved.edges)) return st;
  const ids = new Set(sc.nodes.map((n) => n.id));
  const types = new Set(sc.nodes.map((n) => n.expects).filter(Boolean));
  for (const key of Object.keys(st.slots)) st.slots[key] = types.has(saved.slots[key]) ? saved.slots[key] : null;
  st.edges = saved.edges.filter((e) => Array.isArray(e) && ids.has(e[0]) && ids.has(e[1]) && e[0] !== e[1])
    .map(([a, b]) => [a, b]);
  return st;
}

/* ---------------- app state ---------------- */

// A ?id= deep link wins, then the last scenario used, then the first one.
const askedId = new URLSearchParams(location.search).get('id');
let state = openState([askedId, store.current].find((id) => SCENARIOS.some((s) => s.id === id)) || SCENARIOS[0].id);

function syncUrl() {
  const url = new URL(location.href);
  url.searchParams.set('id', state.scenarioId);
  try { history.replaceState(null, '', url); } catch { /* sandboxed frame: the lab still works */ }
}

let faultId = 'normal';
let mode = 'inspect';
let chosenPart = null; // null = recommended part for the tapped slot
let wireFrom = null;
let result = simulateFault(state, faultId);

const scenario = () => SCENARIOS.find((s) => s.id === state.scenarioId);
const node = (id) => scenario().nodes.find((n) => n.id === id);
const partLabel = (type) => scenario().parts[type].label;

/* ---------------- derived status ---------------- */

function nodeStatus(n) {
  if (!n.fixed && !state.slots[n.id]) return { key: 'empty', text: '○ EMPTY SLOT' };
  if (!n.fixed && state.slots[n.id] !== n.expects) return { key: 'off', text: '✕ WRONG PART' };
  if (result.offline.includes(n.id)) return { key: 'off', text: '● OFFLINE' };
  // The economizer is valved out except in winter free cooling.
  if (n.id === 'slot_econ' && faultId !== 'winter_economizer') return { key: 'standby', text: '● STANDBY' };
  let live = result.energized.includes(n.id);
  if (result.loads[n.id]) live = result.loads[n.id].powered;
  // Enterprise IT is outside the OT reach set; it is live when the firewall link is.
  if (n.id === 'dev_corp_it') live = state.edges.some((e) => e.includes(n.id) && e.some((id) => result.energized.includes(id)));
  return live ? { key: 'live', text: '● ENERGIZED' } : { key: 'off', text: '● OFFLINE' };
}

function isIllegal([a, b]) {
  const na = node(a);
  const nb = node(b);
  if (na.side && nb.side && na.side !== nb.side) return true;
  if (a === 'dev_corp_it' || b === 'dev_corp_it') return (a === 'dev_corp_it' ? b : a) !== 'slot_ot_fw';
  return false;
}
const edgeClass = (e) => (isIllegal(e) ? 'illegal' : e.every((id) => nodeStatus(node(id)).key === 'live') ? 'live' : '');
const shortName = (id) => node(id).label.replace(/\s*\(.*\)$/, '');
const edgeName = ([a, b]) => `${shortName(a)} ${scenario().directed ? '→' : '↔'} ${shortName(b)}`;

/* ---------------- rendering ---------------- */

function renderScenarios() {
  $('scenarios').innerHTML = SCENARIOS.map((s) => `
    <button type="button" class="pill" data-key="sc-${s.id}" data-scenario="${s.id}" aria-pressed="${s.id === state.scenarioId}" title="${esc(s.title)}">
      ${esc(SHORT[s.id] || s.title)}${store.completed[s.id] ? ' <span class="done" aria-label="completed">✓</span>' : ''}
    </button>`).join('');
  const sc = scenario();
  $('goal').innerHTML = `<h2>${esc(sc.title)}</h2><p><strong>Goal:</strong> ${esc(GOALS[sc.id])}</p>`;
}

function renderFaults() {
  $('faults').innerHTML = scenario().faults.map((f) => {
    const ok = simulateFault(state, f.id).passed;
    return `<button type="button" class="pill" data-key="f-${f.id}" data-fault="${f.id}" aria-pressed="${f.id === faultId}">
      <span class="${ok ? 'mark-ok' : 'mark-bad'}" aria-label="${ok ? 'passes' : 'fails'}">${ok ? '✓' : '✕'}</span> ${esc(f.label)}</button>`;
  }).join('');
  const flt = scenario().faults.find((f) => f.id === faultId);
  const loads = Object.entries(result.loads).map(([id, l]) =>
    `<span class="load ${l.powered ? 'on' : 'off'}">${esc(LOAD_NAMES[id] || id)}: ${l.powered ? 'ONLINE' : 'OFFLINE'}</span>`).join('');
  const lines = [
    ...result.failures.map((m) => `<li class="bad">${esc(m)}</li>`),
    ...result.notes.map((m) => `<li class="note">${esc(m)}</li>`),
  ].join('');
  $('faultDetail').innerHTML = `<p>${esc(flt.description)}</p><div class="loads">${loads}</div>
    ${lines ? `<ul>${lines}</ul>` : '<span class="mark-ok">✓ This condition is survived.</span>'}`;
}

function renderToolbar() {
  document.querySelectorAll('#modes [data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  const chips = $('partChips');
  chips.hidden = mode !== 'place';
  const types = [...new Set(scenario().nodes.filter((n) => !n.fixed).map((n) => n.expects))];
  chips.innerHTML = [
    `<button type="button" class="chip" data-key="p-auto" data-part="" aria-pressed="${!chosenPart}">✨ Recommended</button>`,
    ...types.map((t) => `<button type="button" class="chip" draggable="true" data-key="p-${t}" data-part="${t}" aria-pressed="${chosenPart === t}">${esc(partLabel(t))}</button>`),
  ].join('');
  $('hint').textContent = wireFrom ? `Wiring from ${shortName(wireFrom)}: tap the other end (tap it again to cancel).` : HINTS[mode];
}

function nodeCard(n) {
  const st = nodeStatus(n);
  const placed = n.fixed ? null : state.slots[n.id];
  let name = n.label;
  if (!n.fixed && !placed) name = `${n.label} — empty`;
  else if (placed && placed !== n.expects) name = `${n.label}: holds ${partLabel(placed)}`;
  const badge = n.side ? `<span class="badge">${n.side}-SIDE</span>` : '';
  return `<div class="node ${st.key}${wireFrom === n.id ? ' selected' : ''}" data-node="${n.id}">
    <button type="button" class="node-main" data-key="n-${n.id}" data-act="node">
      <span class="badges">${badge}${n.fixed ? '<span class="badge">FIXED</span>' : ''}</span>
      <span class="node-name">${esc(name)}</span>
      <span class="status mono ${st.key}">${st.text}</span>
    </button>
    <button type="button" class="why" data-key="w-${n.id}" data-act="why" aria-label="Why is ${esc(n.label)} needed?">ⓘ Why?</button>
  </div>`;
}

function renderBoard() {
  const sc = scenario();
  const tiers = [...new Set(sc.nodes.map((n) => n.tier))].sort((a, b) => a - b);
  $('tiers').innerHTML = tiers.map((t) => {
    const row = sc.nodes.filter((n) => n.tier === t);
    if (row.every((n) => n.side)) {
      return `<div class="tier sided">${['A', 'B'].map((s) =>
        `<div class="side">${row.filter((n) => n.side === s).map(nodeCard).join('')}</div>`).join('')}</div>`;
    }
    return `<div class="tier" style="--cols:${row.length}">${row.map(nodeCard).join('')}</div>`;
  }).join('');

  $('linkCount').textContent = state.edges.length;
  $('linkList').innerHTML = state.edges.map((e, i) =>
    `<button type="button" class="chip ${edgeClass(e)}" data-key="l-${i}" data-edge="${i}" aria-label="Remove link ${esc(edgeName(e))}">${esc(edgeName(e))} ✕</button>`).join('');
}

/* Orthogonal wires, routed between measured card edges. */
function drawWires() {
  const svg = $('wires');
  const origin = $('board').getBoundingClientRect();
  if (!origin.width) return;
  const box = {};
  document.querySelectorAll('#tiers [data-node]').forEach((el) => {
    const r = el.getBoundingClientRect();
    const left = r.left - origin.left - 1;
    const top = r.top - origin.top - 1;
    box[el.dataset.node] = { left, top, right: left + r.width, bottom: top + r.height, x: left + r.width / 2, y: top + r.height / 2, w: r.width };
  });

  // Spread the connection points along each card edge so parallel buses stay distinct.
  const ports = {};
  const routes = state.edges.map((e, i) => {
    let [a, b] = e;
    if (box[a].top > box[b].top + 4) [a, b] = [b, a];
    const sameRow = Math.abs(box[a].top - box[b].top) <= 4;
    const fromKey = `${a}:bottom`;
    const toKey = `${b}:${sameRow ? 'bottom' : 'top'}`;
    (ports[fromKey] ||= []).push({ i, end: 'from', other: box[b].x });
    (ports[toKey] ||= []).push({ i, end: 'to', other: box[a].x });
    return { e, a, b, sameRow };
  });
  for (const [key, list] of Object.entries(ports)) {
    const b = box[key.split(':')[0]];
    list.sort((p, q) => p.other - q.other)
      .forEach((p, k) => { routes[p.i][p.end] = b.left + (b.w * (k + 1)) / (list.length + 1); });
  }

  svg.innerHTML = routes.map(({ e, a, b, sameRow, from, to }, i) => {
    const s = box[a];
    const t = box[b];
    const jitter = ((i % 5) - 2) * 4;
    let d;
    if (sameRow) {
      const y = Math.max(s.bottom, t.bottom) + 12 + jitter;
      d = `M${from} ${s.bottom}V${y}H${to}V${t.bottom}`;
    } else {
      const y = s.bottom + Math.min(24, Math.max(8, (t.top - s.bottom) / 2)) + jitter;
      // If another card sits in the way, drop down the gutter beside the target instead,
      // so the wire never looks like it connects to the card it would pass behind.
      const blocked = Object.entries(box).some(([id, c]) =>
        id !== a && id !== b && c.left < to && c.right > to && c.top < t.top && c.bottom > y);
      const gutter = t.left - 6;
      d = blocked
        ? `M${from} ${s.bottom}V${y}H${gutter}V${t.top - 10}H${to}V${t.top}`
        : `M${from} ${s.bottom}V${y}H${to}V${t.top}`;
    }
    return `<g data-edge="${i}"><title>Remove ${esc(edgeName(e))}</title><path class="hit" d="${d}"/><path class="wire ${edgeClass(e)}" d="${d}"/></g>`;
  }).join('');
}

function render() {
  const key = document.activeElement?.dataset?.key;
  result = simulateFault(state, faultId);
  renderScenarios();
  renderFaults();
  renderToolbar();
  renderBoard();
  drawWires();
  if (key && !$('modal').open) document.querySelector(`[data-key="${key}"]`)?.focus({ preventScroll: true });
}

/* ---------------- editing ---------------- */

let toastTimer;
function toast(message, undo) {
  const el = $('toast');
  el.textContent = message;
  if (undo) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.textContent = 'Undo';
    btn.onclick = () => { undo(); el.hidden = true; };
    el.append(btn);
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, undo ? 6000 : 3000);
}

/** Apply a design change with undo; any old grade is stale afterwards. */
function edit(mutate, message) {
  const before = structuredClone(state);
  mutate();
  $('grade').hidden = true;
  save();
  render();
  toast(message, () => {
    if (state.scenarioId !== before.scenarioId) return;
    state = before;
    $('grade').hidden = true;
    save();
    render();
  });
}

function install(slotId, type = node(slotId).expects) {
  edit(() => placePartInSlot(state, slotId, type), `Installed ${partLabel(type)} in ${node(slotId).label}.`);
}

function removeEdge(i) {
  const e = state.edges[i];
  if (!e) return;
  edit(() => toggleEdge(state, e[0], e[1]), `Disconnected ${edgeName(e)}.`);
}

/** Directed scenarios: orient the link correctly no matter which end was tapped first. */
function connect(a, b) {
  const sc = scenario();
  const has = (list, x, y) => list.some(([p, q]) => p === x && q === y);
  const exists = has(state.edges, a, b) || has(state.edges, b, a);
  if (has(state.edges, b, a)) [a, b] = [b, a];
  else if (!exists && sc.directed) {
    const known = [...sc.requiredEdges, ...sc.optionalEdges];
    if (!has(known, a, b) && (has(known, b, a) || node(a).tier > node(b).tier)) [a, b] = [b, a];
  }
  const verb = exists ? 'Disconnected' : 'Connected';
  edit(() => toggleEdge(state, a, b), `${verb} ${edgeName([a, b])}.`);
}

function onNode(id) {
  const n = node(id);
  if (mode === 'connect') {
    if (!wireFrom) { wireFrom = id; render(); return; }
    const from = wireFrom;
    wireFrom = null;
    if (from === id) render(); else connect(from, id);
    return;
  }
  if (mode === 'remove') {
    if (n.fixed) toast(`${n.label} is fixed and cannot be removed.`);
    else if (state.slots[id]) edit(() => clearSlot(state, id), `Removed the part from ${n.label}.`);
    else toast(`${n.label} is already empty.`);
    return;
  }
  if (mode === 'place' && !n.fixed) {
    const type = chosenPart || n.expects;
    if (state.slots[id] !== type) { install(id, type); return; }
  }
  openInfo(id);
}

/* ---------------- "Why?" modal ---------------- */

function openInfo(id) {
  const n = node(id);
  const meta = getComponentInfo(state.scenarioId, id);
  if (!meta) return;
  const modal = $('modal');
  const needsPart = !n.fixed && state.slots[id] !== n.expects;
  modal.innerHTML = `
    <div class="m-head">
      <div><h2 id="mTitle">${esc(meta.title)}</h2><p class="subtitle">${esc(meta.subtitle)} · ${esc(n.label)}</p></div>
      <button type="button" class="btn" data-close aria-label="Close">✕</button>
    </div>
    <div class="callout"><h3>Why it's designed this way</h3><p>${esc(meta.why)}</p></div>
    <div class="callout trap"><h3>⚠ Real-world design trap</h3><p>${esc(meta.trap)}</p></div>
    <div class="callout tip"><h3>🎯 Data center controls interview tip</h3><p>${esc(meta.interviewTip)}</p></div>
    <div class="m-actions">
      ${needsPart ? `<button type="button" class="btn btn-verify" data-install>+ Install Recommended Component (${esc(partLabel(n.expects))})</button>` : ''}
      <button type="button" class="btn" data-wire>🔌 Wire from this block</button>
    </div>`;
  modal.querySelector('[data-close]').onclick = () => modal.close();
  modal.querySelector('[data-wire]').onclick = () => { modal.close(); mode = 'connect'; wireFrom = id; render(); };
  const installBtn = modal.querySelector('[data-install]');
  if (installBtn) installBtn.onclick = () => { modal.close(); install(id); };
  modal.showModal();
}

/* ---------------- grading ---------------- */

function verify() {
  const grade = gradeScenario(state);
  if (grade.passed) store.completed[state.scenarioId] = true;
  save();
  render();
  const el = $('grade');
  el.className = `grade${grade.passed ? ' pass' : ''}`;
  el.innerHTML = `<h2>${grade.passed ? '✓ ' : '✕ '}${esc(grade.summary)}</h2>
    ${grade.errors.length ? `<ul>${grade.errors.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}`;
  el.hidden = false;
  el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/* ---------------- events ---------------- */

$('scenarios').addEventListener('click', (ev) => {
  const id = ev.target.closest('[data-scenario]')?.dataset.scenario;
  if (!id || id === state.scenarioId) return;
  save();
  state = openState(id);
  syncUrl();
  faultId = 'normal';
  chosenPart = null;
  wireFrom = null;
  $('grade').hidden = true;
  $('toast').hidden = true;
  save();
  render();
});

$('faults').addEventListener('click', (ev) => {
  const id = ev.target.closest('[data-fault]')?.dataset.fault;
  if (id) { faultId = id; render(); }
});

$('modes').addEventListener('click', (ev) => {
  const next = ev.target.closest('[data-mode]')?.dataset.mode;
  if (next) { mode = next; wireFrom = null; render(); }
});

$('partChips').addEventListener('click', (ev) => {
  const chip = ev.target.closest('[data-part]');
  if (chip) { chosenPart = chip.dataset.part || null; render(); }
});

$('tiers').addEventListener('click', (ev) => {
  const act = ev.target.closest('[data-act]');
  if (!act) return;
  const id = act.closest('[data-node]').dataset.node;
  if (act.dataset.act === 'why') openInfo(id); else onNode(id);
});

for (const host of [$('wires'), $('linkList')]) {
  host.addEventListener('click', (ev) => {
    const hit = ev.target.closest('[data-edge]');
    if (hit) removeEdge(Number(hit.dataset.edge));
  });
}

// Optional desktop drag-and-drop of part chips onto slots.
const PART_MIME = 'application/x-ursa-part';
$('partChips').addEventListener('dragstart', (ev) => {
  const type = ev.target.closest('[data-part]')?.dataset.part;
  if (type) ev.dataTransfer.setData(PART_MIME, type);
});
const dropSlot = (ev) => {
  const el = ev.target.closest?.('[data-node]');
  return el && ev.dataTransfer.types.includes(PART_MIME) && !node(el.dataset.node).fixed ? el : null;
};
$('tiers').addEventListener('dragover', (ev) => {
  const el = dropSlot(ev);
  if (el) { ev.preventDefault(); el.classList.add('dragover'); }
});
$('tiers').addEventListener('dragleave', (ev) => ev.target.closest?.('[data-node]')?.classList.remove('dragover'));
$('tiers').addEventListener('drop', (ev) => {
  const el = dropSlot(ev);
  if (!el) return;
  ev.preventDefault();
  install(el.dataset.node, ev.dataTransfer.getData(PART_MIME));
});

$('btnReset').addEventListener('click', () => {
  wireFrom = null;
  edit(() => resetStarterState(state), 'Starter design restored.');
});
$('btnSolve').addEventListener('click', () => {
  wireFrom = null;
  edit(() => applyReferenceSolution(state), 'Working architecture applied. Now try the chaos faults.');
});
$('btnVerify').addEventListener('click', verify);

$('modal').addEventListener('click', (ev) => { if (ev.target === $('modal')) $('modal').close(); });
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && wireFrom && !$('modal').open) { wireFrom = null; render(); }
});

new ResizeObserver(() => requestAnimationFrame(drawWires)).observe($('board'));
render();
