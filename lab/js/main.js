// UrsaLadder Lab — Main Bootstrapping, 10ms PLC/Plant Loop & Mission Runner
import { createSimulationStore, stepSimulation } from './core/store.js';
import { MISSIONS } from './missions/missions.js';
import { initPlantView } from './ui/plant-view.js';
import { initNetworkView } from './ui/network-view.js';
import { initLadderEditor } from './ui/ladder-editor.js';

const $ = id => document.getElementById(id);
const sim = createSimulationStore();

let currentView = 'split'; // 'split' | 'plant' | 'network' | 'ladder'
let currentMission = MISSIONS[0];

const plantUI = initPlantView(sim, handleUserChange);
const netUI = initNetworkView(sim, handleUserChange);
const ladderUI = initLadderEditor(sim, handleUserChange);

// View Switcher (Split / Physical / Network / Ladder)
function applyView(v) {
  currentView = v;
  document.querySelectorAll('.l-tab').forEach(t => t.classList.toggle('active', t.dataset.view === v));
  const ws = $('workspace');
  ws.classList.toggle('split', v === 'split');
  $('panelPlant').style.display = (v === 'split' || v === 'plant') ? 'block' : 'none';
  $('panelNetwork').style.display = (v === 'network') ? 'block' : 'none';
  $('panelLadder').style.display = (v === 'split' || v === 'ladder') ? 'block' : 'none';
  if (v === 'network') { netUI.syncNicInputs(); netUI.renderNetwork(); }
  if (v === 'split' || v === 'ladder') ladderUI.renderLadder(true);
}

document.querySelectorAll('.l-tab').forEach(btn => {
  btn.addEventListener('click', () => applyView(btn.dataset.view));
});

// Mission Chips & Auto-Grader
function renderMissionBar() {
  const chips = $('missionChips');
  chips.innerHTML = '';
  for (const m of MISSIONS) {
    const b = document.createElement('button');
    const isPass = Boolean(sim.mission.completed[m.id]);
    b.className = 'm-chip' + (m.id === currentMission.id ? ' active' : '') + (isPass ? ' passed' : '');
    b.textContent = (isPass ? '✓ ' : '') + `M${m.num}: ${m.title}`;
    b.addEventListener('click', () => loadMission(m.id));
    chips.appendChild(b);
  }
}

function loadMission(id) {
  const m = MISSIONS.find(x => x.id === id) || MISSIONS[0];
  currentMission = m;
  sim.mission.activeId = m.id;
  m.setup(sim);
  $('missionBrief').className = 'mission-brief';
  $('missionText').textContent = `[M${m.num} • ${m.layer}] ${m.brief}`;

  // Automatically jump to the best layer for that mission!
  if (m.id === 'm2_network') applyView('network');
  else if (m.id === 'm1_sealin' || m.id === 'm5_jamtimer') applyView('split');
  else if (m.id === 'free') applyView('split');
  else applyView('plant');

  netUI.syncNicInputs();
  netUI.renderNetwork();
  ladderUI.syncModeUi();
  ladderUI.renderLadder(true);
  renderMissionBar();
}

function verifyMission() {
  const res = currentMission.grade(sim);
  $('missionText').textContent = res.hint;
  if (res.passed) {
    sim.mission.completed[currentMission.id] = true;
    $('missionBrief').className = 'mission-brief pass';
  } else {
    $('missionBrief').className = 'mission-brief' + (currentMission.id === 'free' ? '' : ' fail');
  }
  renderMissionBar();
}

$('btnRestartMission').addEventListener('click', () => loadMission(currentMission.id));
$('btnVerifyMission').addEventListener('click', verifyMission);

function handleUserChange() {
  ladderUI.renderLadder(true);
  if (currentView === 'network') netUI.renderNetwork();
}

// Live Topbar Status Strip
function updateTopStatus(stepInfo) {
  $('stPlc').className = 'dot ' + (sim.mode === 'RUN' ? 'g' : 'a');
  $('stPlcTxt').textContent = sim.mode === 'RUN' ? 'PLC: ONLINE/RUN' : 'PLC: EDIT MODE';

  $('stSafety').className = 'dot ' + (stepInfo.safetyOk ? 'g' : 'r');
  $('stSafetyTxt').textContent = stepInfo.safetyOk ? 'SAFETY: OK (STO)' : 'SAFETY: TRIPPED';

  const vFault = sim.vfd.faulted || sim.elec.vfdIgbtFried;
  $('stDrive').className = 'dot ' + (vFault ? 'r' : (sim.vfd.actualHz > 1 ? 'g' : 'a'));
  $('stDriveTxt').textContent = vFault ? `DRIVE: ${sim.elec.vfdIgbtFried ? 'IGBT FRIED' : sim.vfd.faultCode}` : `DRIVE: ${sim.vfd.actualHz.toFixed(1)} Hz`;

  const netOk = stepInfo.netStatus.plcReachable && sim.net.onlineToPlc && stepInfo.netStatus.vfdCommOk;
  $('stNet').className = 'dot ' + (netOk ? 'g' : 'r');
  $('stNetTxt').textContent = netOk ? 'LINK: ONLINE' : 'LINK: CHECK NET';
}

// Fixed 10ms PLC scan accumulation loop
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
    if (currentView === 'split' || currentView === 'plant') {
      plantUI.renderPlant(lastInfo);
    }
    if (currentView === 'split' || currentView === 'ladder') {
      ladderUI.renderLadder(false);
    }
  }
  requestAnimationFrame(loop);
}

loadMission('free');
requestAnimationFrame(loop);
