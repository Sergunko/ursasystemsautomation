// UrsaLadder Workbench — Main Coordinator, 10 ms PLC Scan Loop & Exercise Runner
import { createSimulationStore, stepSimulation, hasActiveForces } from './core/store.js';
import { cloneRungs } from './core/ladder.js';
import { encodeShareState, decodeShareState, applyShareState } from './core/share.js';
import { initTrendView } from './ui/trend-view.js';
import { MISSIONS } from './missions/missions.js';
import { initPlantView } from './ui/plant-view.js';
import { initNetworkView } from './ui/network-view.js';
import { initLadderEditor } from './ui/ladder-editor.js';

const $ = id => document.getElementById(id);
const sim = createSimulationStore();

let activeTab = 'ladder'; // 'ladder' | 'hardware' | 'network' | 'tags' | 'trend'
let currentMission = MISSIONS[0];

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

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ completed: sim.mission.completed, savedRungs }));
  } catch {
    // private mode / quota: keep running without persistence
  }
}

function saveRungs() {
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
function renderMissionSelect() {
  const sel = $('missionSelect');
  sel.innerHTML = '';
  for (const m of MISSIONS) {
    const opt = document.createElement('option');
    opt.value = m.id;
    const check = sim.mission.completed[m.id] ? '✓ ' : '';
    opt.textContent = `${check}${m.num}: ${m.title}`;
    if (m.id === currentMission.id) opt.selected = true;
    sel.appendChild(opt);
  }

  const exercises = MISSIONS.filter(m => m.id !== 'free');
  const doneCount = exercises.filter(m => sim.mission.completed[m.id]).length;
  $('exProgress').textContent = `${doneCount} / ${exercises.length} Done`;
}

const nextMission = () => MISSIONS[MISSIONS.indexOf(currentMission) + 1];

$('missionSelect').addEventListener('change', (ev) => {
  loadMission(ev.target.value);
});

function loadMission(id, { fresh = false } = {}) {
  const m = MISSIONS.find(x => x.id === id) || MISSIONS[0];
  currentMission = m;
  sim.mission.activeId = m.id;
  m.setup(sim);
  if (fresh) {
    delete savedRungs[m.id];
    persist();
  } else if (isRungList(savedRungs[m.id])) {
    sim.rungs = cloneRungs(savedRungs[m.id]);
  }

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
  const fb = showFeedback(res.hint, res.passed ? 'pass' : (currentMission.id === 'free' ? '' : 'fail'));
  if (res.passed) {
    const link = document.createElement('a');
    link.href = 'https://www.youtube.com/@UrsaSys?sub_confirmation=1';
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Subscribe to @UrsaSys on YouTube for weekly plant-floor troubleshooting Shorts →';
    fb.append(' · ', link);
    sim.mission.completed[currentMission.id] = true;
    persist();
  }
  $('btnNextMission').style.display = res.passed && nextMission() ? '' : 'none';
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

$('btnShareUrl').addEventListener('click', async () => {
  const code = encodeShareState(sim);
  if (code.length > 24000) {
    showFeedback('Program is too large for a URL link — use Save JSON instead.', 'fail');
    return;
  }
  const url = `${window.location.origin}${window.location.pathname}?share=${code}`;

  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(url);
  } catch {
    window.prompt('Copy your shareable UrsaLadder URL:', url);
    return;
  }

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

function handleUserChange() {
  saveRungs();
  ladderUI.renderLadder(true);
  if (activeTab === 'network') netUI.renderNetwork();
}

function updateTopStatus(stepInfo) {
  $('stPlc').className = 'dot ' + (sim.mode === 'RUN' ? 'g' : 'a');
  $('stPlcTxt').textContent = sim.mode === 'RUN' ? 'PLC: ONLINE / RUN' : 'PLC: OFFLINE / EDIT';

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

// Startup URL Loader: ?share=<state> or ?ex=<exercise id>
function loadFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const shareParam = params.get('share');
  if (!shareParam) {
    loadMission(params.get('ex') || 'free');
    return;
  }

  const decoded = decodeShareState(shareParam);
  if (!decoded) {
    loadMission('free');
    showFeedback('Invalid or corrupted share link — loaded Sandbox.', 'fail');
    return;
  }

  loadMission(decoded.exerciseId);
  applyShareState(sim, decoded);
  $('hzSlider').value = String(sim.vfd.targetHz);
  $('hzRefLbl').textContent = `${sim.vfd.targetHz.toFixed(1)} Hz`;
  netUI.renderNetwork();
  ladderUI.syncModeUi();
  ladderUI.renderLadder(true);
  window.history.replaceState(null, '', window.location.pathname);
  showFeedback('Loaded shared UrsaLadder link (ladder logic, scene & network config restored).');
}

loadFromUrl();
requestAnimationFrame(loop);
