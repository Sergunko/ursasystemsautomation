// UrsaLadder Workbench — Main Coordinator, 10 ms PLC Scan Loop & Exercise Runner
import { createSimulationStore, stepSimulation } from './core/store.js';
import { MISSIONS } from './missions/missions.js';
import { initPlantView } from './ui/plant-view.js';
import { initNetworkView } from './ui/network-view.js';
import { initLadderEditor } from './ui/ladder-editor.js';

const $ = id => document.getElementById(id);
const sim = createSimulationStore();

let activeTab = 'ladder'; // 'ladder' | 'hardware' | 'network' | 'tags'
let currentMission = MISSIONS[0];

const plantUI = initPlantView(sim, handleUserChange);
const netUI = initNetworkView(sim, handleUserChange);
const ladderUI = initLadderEditor(sim, handleUserChange);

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
}

$('missionSelect').addEventListener('change', (ev) => {
  loadMission(ev.target.value);
});

function loadMission(id) {
  const m = MISSIONS.find(x => x.id === id) || MISSIONS[0];
  currentMission = m;
  sim.mission.activeId = m.id;
  m.setup(sim);

  $('missionBrief').className = 'ex-brief';
  $('missionStageBadge').textContent = m.stage || 'EXERCISE';
  $('missionText').textContent = m.brief;

  // Open the most relevant workbench tab for the selected exercise
  if (m.id === 'm2_network') switchTab('network');
  else if (['m0_commission', 'm3_vfd60hz', 'm4_discrepancy', 'm6_irtest', 'm7_analog420'].includes(m.id)) switchTab('hardware');
  else switchTab('ladder');

  netUI.renderNetwork();
  ladderUI.syncModeUi();
  ladderUI.renderLadder(true);
  renderMissionSelect();
}

function verifyMission() {
  const res = currentMission.grade(sim);
  $('missionText').textContent = res.hint;
  if (res.passed) {
    sim.mission.completed[currentMission.id] = true;
    $('missionBrief').className = 'ex-brief pass';
  } else {
    $('missionBrief').className = 'ex-brief' + (currentMission.id === 'free' ? '' : ' fail');
  }
  renderMissionSelect();
}

$('btnRestartMission').addEventListener('click', () => loadMission(currentMission.id));
$('btnVerifyMission').addEventListener('click', verifyMission);

function handleUserChange() {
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
  }
  requestAnimationFrame(loop);
}

loadMission('free');
requestAnimationFrame(loop);
