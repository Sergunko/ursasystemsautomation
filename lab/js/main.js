// UrsaLadder Workbench — Main Coordinator, 10 ms PLC Scan Loop & Exercise Runner
import { createSimulationStore, stepSimulation, hasActiveForces } from './core/store.js';
import { cloneRungs } from './core/ladder.js';
import { encodeShareState, decodeShareState, applyShareState } from './core/share.js';
import { initTrendView } from './ui/trend-view.js';
import { MISSIONS } from './missions/missions.js';
import { INDUSTRY_TRACKS, getTrackForMission } from './core/tracks.js';
import { initPlantView } from './ui/plant-view.js';
import { initNetworkView } from './ui/network-view.js';
import { initLadderEditor } from './ui/ladder-editor.js';

const $ = id => document.getElementById(id);
const sim = createSimulationStore();

let activeTab = 'ladder'; // 'ladder' | 'hardware' | 'network' | 'tags' | 'trend'
let currentMission = MISSIONS[0];
let activeTrack = 'all'; // 'all' or an INDUSTRY_TRACKS id

// Progress & edited programs persist across visits (storage may be blocked or corrupt)
const STORAGE_KEY = 'ursaLadder_v1';
let savedRungs = {};
try {
  const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
  sim.mission.completed = { ...data?.completed };
  savedRungs = { ...data?.savedRungs };
} catch {
  // start clean
}

// Another tab may have saved since this one loaded: merge its progress, and only overwrite the current exercise
function persist() {
  try {
    const disk = JSON.parse(localStorage.getItem(STORAGE_KEY));
    const ownRungs = savedRungs[currentMission.id];
    sim.mission.completed = { ...disk?.completed, ...sim.mission.completed };
    savedRungs = { ...savedRungs, ...disk?.savedRungs };
    if (ownRungs) savedRungs[currentMission.id] = ownRungs;
    else delete savedRungs[currentMission.id];
  } catch {
    // storage blocked or corrupt: keep this tab's progress
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ completed: sim.mission.completed, savedRungs }));
  } catch {
    // private mode / quota: keep running without persistence
  }
}

let starterRungsJson = ''; // untouched program of the loaded exercise
let sharedView = false;    // viewing someone's ?share= link: never autosave over the visitor's own work

function saveRungs() {
  if (sharedView) return;
  if (!savedRungs[currentMission.id] && JSON.stringify(sim.rungs) === starterRungsJson) return;
  savedRungs[currentMission.id] = cloneRungs(sim.rungs);
  persist();
}

const isRungList = rungs => Array.isArray(rungs) && rungs.length > 0 && rungs.every(r => Array.isArray(r?.nodes));

const plantUI = initPlantView(sim, handleUserChange);
const netUI = initNetworkView(sim, handleUserChange);
const ladderUI = initLadderEditor(sim, handleUserChange);
const trendUI = initTrendView(sim);

// Switch Bottom Engineering Workbench Tab (Top-Down Cell stays visible above at all times!)
function switchTab(tabId) {
  activeTab = tabId;
  document.querySelectorAll('.wb-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.wbtab === tabId);
  });
  $('paneLadder').style.display = tabId === 'ladder' ? 'block' : 'none';
  $('paneHardware').style.display = tabId === 'hardware' ? 'block' : 'none';
  $('paneNetwork').style.display = tabId === 'network' ? 'block' : 'none';
  $('paneTags').style.display = tabId === 'tags' ? 'block' : 'none';
  $('paneTrend').style.display = tabId === 'trend' ? 'block' : 'none';
  if (tabId === 'trend') trendUI.renderTrend();

  if (tabId === 'network') netUI.renderNetwork();
  if (tabId === 'ladder' || tabId === 'tags') ladderUI.renderLadder(true);
}

document.querySelectorAll('.wb-tab').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.wbtab));
});

// Exercise Dropdown & Grader
function getProgress() {
  const exercises = MISSIONS.filter(m => m.id !== 'free');
  const done = exercises.filter(m => sim.mission.completed[m.id]).length;
  return { done, total: exercises.length };
}

const isTrackId = id => INDUSTRY_TRACKS.some(t => t.id === id);
const missionsInTrack = trackId => MISSIONS.filter(m => getTrackForMission(m.id) === trackId);

// First unsolved exercise in a track, or its first exercise when all are solved
function pickTrackMission(trackId) {
  const list = missionsInTrack(trackId);
  return list.find(m => !sim.mission.completed[m.id]) || list[0];
}

function renderTrackSelect() {
  const sel = $('trackSelect');
  sel.innerHTML = '';
  const addOption = (value, text) => {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = text;
    sel.appendChild(opt);
  };

  const { done, total } = getProgress();
  addOption('all', `All Tracks (${done}/${total})`);
  for (const t of INDUSTRY_TRACKS) {
    const list = missionsInTrack(t.id);
    const trackDone = list.filter(m => sim.mission.completed[m.id]).length;
    addOption(t.id, `${t.title} (${trackDone}/${list.length})`);
  }
  sel.value = activeTrack;
}

function renderMissionSelect() {
  renderTrackSelect();
  const sel = $('missionSelect');
  sel.innerHTML = '';
  for (const m of MISSIONS) {
    if (activeTrack !== 'all' && m.id !== 'free' && getTrackForMission(m.id) !== activeTrack) continue;
    const opt = document.createElement('option');
    opt.value = m.id;
    const check = sim.mission.completed[m.id] ? '✓ ' : '';
    opt.textContent = `${check}${m.num}: ${m.title}`;
    if (m.id === currentMission.id) opt.selected = true;
    sel.appendChild(opt);
  }

  const { done, total } = getProgress();
  $('exProgress').textContent = `${done} / ${total} Done`;
}

// Next unsolved lab: later in the active track, then anywhere in it, then anywhere. Undefined when none are left.
function nextMission() {
  const unsolved = MISSIONS.filter(m => m.id !== 'free' && m !== currentMission && !sim.mission.completed[m.id]);
  const inTrack = unsolved.filter(m => activeTrack === 'all' || getTrackForMission(m.id) === activeTrack);
  const currentIdx = MISSIONS.indexOf(currentMission);
  return inTrack.find(m => MISSIONS.indexOf(m) > currentIdx) || inTrack[0] || unsolved[0];
}

// Keep ?ex= (and any track filter) in the address bar; a shared link stays intact while it is being viewed
function syncUrl() {
  if (sharedView) return;
  const url = new URL(window.location.href);
  url.searchParams.delete('share');
  url.searchParams.set('ex', currentMission.id);
  if (activeTrack === 'all') url.searchParams.delete('track');
  else url.searchParams.set('track', activeTrack);
  window.history.replaceState(null, '', url);
}

$('missionSelect').addEventListener('change', (ev) => {
  loadMission(ev.target.value);
});

$('trackSelect').addEventListener('change', (ev) => {
  activeTrack = ev.target.value;
  if (activeTrack === 'all' || getTrackForMission(currentMission.id) === activeTrack) {
    renderMissionSelect();
    syncUrl();
    return;
  }
  const picked = pickTrackMission(activeTrack);
  if (picked) loadMission(picked.id);
});

// Shift telemetry: in memory only, restarted on every exercise load or reset (null in the Sandbox)
let shift = null;

const DOWNTIME_PER_MIN = 500;
const DOWNTIME_PER_MIN_DATACENTER = 1200;
const SAFETY_INPUTS = ['Safety_Relay_OK', 'Gate_Closed_OK', 'PullCord_OK'];

function startShift() {
  shift = currentMission.id === 'free'
    ? null
    : { missionStartTs: Date.now(), verifyAttempts: 0, safetyViolations: new Set(), score: null, resumed: false };
}

// The shift clock stops while the tab is hidden: push the start time forward by the hidden gap
let hiddenAt = document.hidden ? Date.now() : 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    return;
  }
  // A shift that began while hidden only loses the time since it began
  if (shift && hiddenAt) shift.missionStartTs += Math.max(0, Date.now() - Math.max(hiddenAt, shift.missionStartTs));
  hiddenAt = 0;
});

// Violations stay logged for the rest of the shift even if the unsafe condition is later cleared
function trackSafety() {
  if (!shift) return;
  const log = shift.safetyViolations;
  const { audit, vfdIgbtFried } = sim.elec;
  if (vfdIgbtFried || audit.irTriedWhileConnected) log.add('IR test into a connected VFD (IGBT damage)');
  if (!audit.stoppedDriveBeforeDisconnect) log.add('Motor disconnect switched while the drive was running');
  if (sim.wiring.liveWorkViolation) log.add('Live work without LOTO');
  if (SAFETY_INPUTS.some(tag => sim.plc.forces?.[tag] === true)) log.add('Safety input bypassed with a force');
}

// Counts the attempt and freezes the score on the first pass, so re-verifying cannot change it
function recordVerify(res) {
  if (!shift || shift.score) return;
  shift.verifyAttempts += 1;
  trackSafety();
  if (/^(SAFETY VIOLATION|UNSAFE)/.test(res.hint)) shift.safetyViolations.add('Unsafe condition found by Verify');
  if (!res.passed) return;

  const seconds = Math.max(0, Math.floor((Date.now() - shift.missionStartTs) / 1000));
  const rate = getTrackForMission(currentMission.id) === 'datacenter' ? DOWNTIME_PER_MIN_DATACENTER : DOWNTIME_PER_MIN;
  shift.score = {
    time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
    rate: `$${rate.toLocaleString('en-US')}/min`,
    cost: `$${Math.round((seconds / 60) * rate).toLocaleString('en-US')}`,
    attempts: shift.verifyAttempts,
    violations: [...shift.safetyViolations],
  };
}

function buildScorecard(score) {
  const el = (tag, css, text = '') => {
    const node = document.createElement(tag);
    node.style.cssText = css;
    node.textContent = text;
    return node;
  };
  const card = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px 18px;margin-top:8px;padding:8px 10px;border:1px solid var(--border-strong);border-radius:6px;background:var(--card);color:var(--text);');
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', 'Shift Scorecard');

  const addStat = (label, value) => {
    const stat = el('div', 'display:flex;flex-direction:column;gap:2px;');
    stat.append(
      el('span', 'font-size:0.66rem;color:var(--muted);', label),
      el('strong', 'font-size:0.9rem;', value),
    );
    card.append(stat);
  };
  // A run that started from saved or shared logic has no meaningful time or downtime cost
  const { resumed } = shift;
  if (resumed) {
    card.append(el('strong', 'font-size:0.8rem;', 'Resumed run — click Reset for a timed score'));
  } else {
    addStat('Shift Time', score.time);
    addStat(`Illustrative downtime (${score.rate})`, score.cost);
  }
  addStat('Verify Attempts', String(score.attempts));

  const clean = score.violations.length === 0;
  const verdict = el(
    'strong',
    `color:var(${clean ? '--green' : '--amber'});`,
    clean ? '✅ 0 SAFETY FAULTS' : '⚠️ SAFETY INCIDENT LOGGED — RETRY CLEAN',
  );
  card.append(verdict);
  if (!clean) {
    const list = el('ul', 'flex:1 0 100%;padding-left:18px;font-size:0.74rem;color:var(--text);');
    list.append(...score.violations.map(text => el('li', '', text)));
    card.append(list);
  }

  const actions = el('div', 'display:flex;flex-wrap:wrap;gap:8px;');
  const addButton = (text, className, onClick) => {
    const btn = el('button', '', text);
    btn.type = 'button';
    btn.className = className;
    btn.addEventListener('click', () => onClick(btn));
    actions.append(btn);
  };

  const copyLabel = '📋 Copy Score & Challenge Coworker';
  const safetyText = clean ? '0 safety faults' : 'safety incident logged';
  const brag = `Fixed "${currentMission.title}" on UrsaLadder in ${score.time} · ${score.cost} illustrative downtime · ${safetyText}. Beat my time → https://ursasystemsautomation.com/lab/?ex=${currentMission.id}`;
  let flashTimer = 0;
  if (!resumed) {
    addButton(copyLabel, 'btn btn-sm', async (btn) => {
      if (!await copyText(brag, 'Copy your UrsaLadder score:')) return;
      btn.textContent = '✓ Copied!';
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => { btn.textContent = copyLabel; }, 2200);
    });
  }
  if (!clean) {
    addButton('Retry Clean', 'btn btn-sm btn-amber', () => loadMission(currentMission.id, { fresh: true }));
  }
  if (nextMission()) {
    addButton('Next Lab →', 'btn btn-sm btn-verify', () => {
      const next = nextMission();
      if (next) loadMission(next.id);
    });
  } else {
    actions.append(el('strong', 'align-self:center;color:var(--green);', `All ${getProgress().total} Labs Complete!`));
  }
  card.append(actions);
  return card;
}

// The slider and its label follow the drive's speed reference
function syncSpeedUi() {
  $('hzSlider').value = String(sim.vfd.targetHz);
  $('hzRefLbl').textContent = `${sim.vfd.targetHz.toFixed(1)} Hz`;
}

// Exercise setup resets the instruments, so re-select them to refresh their buttons and readout
function syncMeterUi() {
  document.querySelector(`.tool-btn[data-tool="${sim.elec.activeTool}"]`)?.click();
  $(sim.elec.irVoltage === 1000 ? 'ir1000' : 'ir500').click();
}

// updateUrl is false only for the startup load, which must leave the visitor's link as it was
function loadMission(id, { fresh = false, updateUrl = true } = {}) {
  const m = MISSIONS.find(x => x.id === id) || MISSIONS[0];
  currentMission = m;
  sharedView = false;
  // Never let the track filter hide the loaded exercise
  if (activeTrack !== 'all' && m.id !== 'free' && getTrackForMission(m.id) !== activeTrack) {
    activeTrack = getTrackForMission(m.id) || 'all';
  }
  sim.mission.activeId = m.id;
  m.setup(sim);
  starterRungsJson = JSON.stringify(sim.rungs);
  startShift();
  if (fresh) {
    delete savedRungs[m.id];
    persist();
  } else if (isRungList(savedRungs[m.id])) {
    sim.rungs = cloneRungs(savedRungs[m.id]);
    if (shift) shift.resumed = JSON.stringify(sim.rungs) !== starterRungsJson;
  }
  syncSpeedUi();
  syncMeterUi();

  $('missionBrief').className = 'ex-brief';
  $('missionStageBadge').textContent = m.stage || 'EXERCISE';
  $('missionText').textContent = m.brief;
  $('missionFeedback').style.display = 'none';
  $('btnNextMission').style.display = 'none';

  // Open the most relevant workbench tab for the selected exercise
  if (m.id === 'm2_network') switchTab('network');
  else if (['m0_commission', 'm3_vfd60hz', 'm4_discrepancy', 'm6_irtest', 'm7_analog420'].includes(m.id)) switchTab('hardware');
  else switchTab('ladder');

  netUI.renderNetwork();
  ladderUI.syncModeUi();
  ladderUI.renderLadder(true);
  renderMissionSelect();
  if (updateUrl) syncUrl();
}

function showFeedback(text, tone = '') {
  const fb = $('missionFeedback');
  fb.textContent = text;
  fb.className = `ex-feedback mono ${tone}`;
  fb.style.display = 'block';
  return fb;
}

function verifyMission() {
  const res = currentMission.grade(sim);
  recordVerify(res);
  const fb = showFeedback(res.hint, res.passed ? 'pass' : (currentMission.id === 'free' ? '' : 'fail'));
  let hasScorecard = false;
  if (res.passed) {
    // Record completion first: the scorecard offers the next unsolved lab
    sim.mission.completed[currentMission.id] = true;
    persist();
    const link = document.createElement('a');
    link.href = 'https://www.youtube.com/@UrsaSys?sub_confirmation=1';
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Subscribe to @UrsaSys on YouTube for weekly plant-floor troubleshooting Shorts →';
    fb.append(' · ', link);
    hasScorecard = Boolean(shift?.score);
    if (hasScorecard) fb.append(buildScorecard(shift.score));
  }
  // The scorecard has its own Next Lab button
  $('btnNextMission').style.display = res.passed && !hasScorecard && nextMission() ? '' : 'none';
  renderMissionSelect();
}

$('btnRestartMission').addEventListener('click', () => loadMission(currentMission.id, { fresh: true }));
$('btnVerifyMission').addEventListener('click', verifyMission);
$('btnNextMission').addEventListener('click', () => {
  const next = nextMission();
  if (next) loadMission(next.id);
});

// Shareable URL
let shareFlashTimer = 0;
let challengeFlashTimer = 0;
let recordFlashTimer = 0;

const SHORT_SLUGS = { m6_irtest: '/irtest', m3_vfd60hz: '/vfd', m4_discrepancy: '/estop', m12_sorter_quest: '/sorter', m8_pumptank: '/tank' };

// Returns false when the clipboard is unavailable and the manual-copy prompt was shown instead
async function copyText(text, promptLabel) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt(promptLabel, text);
    return false;
  }
}

// Clean exercise link: carries no ladder logic, so the solution stays private
$('btnChallengeUrl').addEventListener('click', async () => {
  const slug = SHORT_SLUGS[currentMission.id];
  const url = slug
    ? `${window.location.origin}${slug}`
    : `${window.location.origin}${window.location.pathname}?ex=${currentMission.id}`;
  if (!await copyText(url, 'Copy your UrsaLadder challenge link:')) return;

  const btn = $('btnChallengeUrl');
  btn.textContent = '✓ Challenge Copied!';
  clearTimeout(challengeFlashTimer);
  challengeFlashTimer = setTimeout(() => { btn.textContent = '⚔ Challenge'; }, 2200);
});

$('exProgress').addEventListener('click', async () => {
  const { done, total } = getProgress();
  const record = `Practice Record: Solved ${done}/${total} Industrial Controls & PLC Troubleshooting Labs on UrsaLadder Workbench — https://ursasystemsautomation.com/lab/`;
  if (!await copyText(record, 'Copy your UrsaLadder Practice Record:')) return;

  $('exProgress').textContent = '✓ Record Copied!';
  clearTimeout(recordFlashTimer);
  recordFlashTimer = setTimeout(renderMissionSelect, 2000);
});

$('btnShareUrl').addEventListener('click', async () => {
  const code = encodeShareState(sim);
  if (code.length > 24000) {
    showFeedback('Program is too large for a URL link — use Save JSON instead.', 'fail');
    return;
  }
  const url = `${window.location.origin}${window.location.pathname}?share=${code}`;

  if (!await copyText(url, 'Copy your shareable UrsaLadder URL:')) return;

  const btn = $('btnShareUrl');
  btn.textContent = '✓ Link Copied!';
  clearTimeout(shareFlashTimer);
  shareFlashTimer = setTimeout(() => { btn.textContent = '🔗 Share Link'; }, 2400);
});

// Rung comment edits commit on blur without raising a change event
$('ladderCanvas').addEventListener('focusout', saveRungs);

// Scan Debugger
function syncDebugUi() {
  const { paused, scanCount } = sim.debug;
  const pause = $('btnScanPause');
  const label = paused ? '▶ Resume' : '⏸ Pause';
  if (pause.textContent !== label) pause.textContent = label;
  pause.classList.toggle('btn-amber', paused);
  $('btnScanStep').disabled = !paused || sim.mode !== 'RUN';
  $('scanCountLbl').textContent = `Scans: ${scanCount}`;
}

$('btnScanPause').addEventListener('click', () => {
  sim.debug.paused = !sim.debug.paused;
  sim.debug.singleStepPending = false;
  syncDebugUi();
});
$('btnScanStep').addEventListener('click', () => {
  sim.debug.singleStepPending = true;
});

// Keyboard Shortcuts
const keysDialog = $('keysDialog');
const TOOL_KEYS = { 1: 'HAND', 2: 'MULTIMETER', 3: 'CLAMP', 4: 'IR_TESTER' };

function toggleKeysDialog() {
  if (keysDialog.open) keysDialog.close();
  else keysDialog.showModal();
}

$('btnKeysHelp').addEventListener('click', toggleKeysDialog);

document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  const focused = document.activeElement;
  // Sliders and checkboxes take no typed text, so they only reserve Space
  const isToggleInput = focused?.tagName === 'INPUT' && /^(range|checkbox)$/.test(focused.type);
  if (focused?.isContentEditable || (!isToggleInput && /^(INPUT|TEXTAREA|SELECT)$/.test(focused?.tagName))) return;
  // Space natively activates (or belongs to) a focused control
  if (e.key === ' ' && (isToggleInput || /^(BUTTON|A|SUMMARY)$/i.test(focused?.tagName))) return;

  if (e.key === '?') {
    if (!e.repeat) toggleKeysDialog();
    return;
  }
  if (keysDialog.open) return; // the simulator is inert behind the dialog

  if (e.key === ' ') {
    if (activeTab !== 'ladder') return; // the scan debugger lives on the ladder tab
    e.preventDefault(); // also on repeats, so holding Space never scrolls the page
    if (!e.repeat) $('btnScanPause').click();
    return;
  }
  if (e.repeat) return;
  if (Object.hasOwn(TOOL_KEYS, e.key)) {
    switchTab('hardware'); // the instruments live on this tab
    document.querySelector(`.tool-btn[data-tool="${TOOL_KEYS[e.key]}"]`)?.click();
  } else if (e.key === 'v' || e.key === 'V') {
    $('btnVerifyMission').click();
  }
});

function handleUserChange() {
  saveRungs();
  ladderUI.renderLadder(true);
  if (activeTab === 'network') netUI.renderNetwork();
}

function updateTopStatus(stepInfo) {
  const running = sim.mode === 'RUN';
  const scanPaused = running && sim.debug.paused;
  $('stPlc').className = 'dot ' + (running && !scanPaused ? 'g' : 'a');
  $('stPlcTxt').textContent = scanPaused
    ? 'PLC: SCAN PAUSED'
    : (running ? 'PLC: ONLINE / RUN' : 'PLC: OFFLINE / EDIT');

  $('stSafety').className = 'dot ' + (stepInfo.safetyOk ? 'g' : 'r');
  $('stSafetyTxt').textContent = stepInfo.safetyOk ? 'SAFETY: K1/K2 OK' : 'SAFETY: STO OPEN';

  const vFault = sim.vfd.faulted || sim.elec.vfdIgbtFried;
  $('stDrive').className = 'dot ' + (vFault ? 'r' : (sim.vfd.actualHz > 1 ? 'g' : 'a'));
  $('stDriveTxt').textContent = vFault
    ? `SORTER: ${sim.elec.vfdIgbtFried ? 'IGBT FRIED' : sim.vfd.faultCode}`
    : `SORTER: ${sim.vfd.actualHz.toFixed(1)} Hz`;

  $('stForces').style.display = hasActiveForces(sim) ? 'inline-flex' : 'none';

  const ns = stepInfo.netStatus;
  const okCount = [
    ns.plcReachable && sim.net.onlineToPlc,
    sim.net.devices.plc.cableConnected,
    ns.rioCommOk,
    ns.vfd1CommOk,
    ns.vfd2CommOk,
  ].filter(Boolean).length;
  $('stNet').className = 'dot ' + (okCount === 5 ? 'g' : 'a');
  $('stNetTxt').textContent = `ENET/IP: ${okCount}/5 OK`;
}

// Fixed 10 ms PLC Scan Loop
let lastFrame = performance.now();
let accumMs = 0;

function loop(now) {
  const dtMs = Math.min(50, now - lastFrame);
  lastFrame = now;
  accumMs += dtMs;

  let lastInfo = null;
  while (accumMs >= 10) {
    lastInfo = stepSimulation(sim, 10);
    accumMs -= 10;
  }
  trackSafety();

  if (lastInfo) {
    updateTopStatus(lastInfo);
    plantUI.renderPlant(lastInfo);
    if (activeTab === 'ladder' || activeTab === 'tags') {
      ladderUI.renderLadder(false);
    }
    if (activeTab === 'trend') trendUI.renderTrend();
    syncDebugUi();
  }
  requestAnimationFrame(loop);
}

// Startup URL Loader: ?share=<state>, ?ex=<exercise id> and/or ?track=<track id>
function loadFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const shareParam = params.get('share');
  if (!shareParam) {
    const ex = params.get('ex');
    const track = params.get('track');
    if (isTrackId(track)) activeTrack = track;
    if (ex && !MISSIONS.some(m => m.id === ex)) {
      loadMission('free', { updateUrl: false });
      showFeedback('That exercise link was not recognized — loaded the Sandbox. Pick an exercise above.');
      return;
    }
    const trackPick = !ex && activeTrack !== 'all' ? pickTrackMission(activeTrack) : null;
    loadMission(ex || trackPick?.id || 'free', { updateUrl: false });
    return;
  }

  const decoded = decodeShareState(shareParam);
  if (!decoded) {
    loadMission('free', { updateUrl: false });
    showFeedback('Invalid or corrupted share link — loaded Sandbox.', 'fail');
    return;
  }

  loadMission(decoded.exerciseId, { updateUrl: false });
  applyShareState(sim, decoded);
  sharedView = true;
  if (shift) shift.resumed = true;
  syncSpeedUi();
  netUI.renderNetwork();
  ladderUI.syncModeUi();
  ladderUI.renderLadder(true);
  showFeedback('Loaded shared UrsaLadder link (ladder logic, scene & network config restored). Edits here are not auto-saved — use Save JSON to keep them.');
}

loadFromUrl();
requestAnimationFrame(loop);
