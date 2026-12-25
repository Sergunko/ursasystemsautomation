// Layer 2 UI: Industrial Ethernet Topology, NIC Adapter Settings, Ping & BootP Tool
import { evaluateNetwork, runPing, assignBootpIp } from '../core/network.js';

export function initNetworkView(sim, onStateChanged) {
  const $ = id => document.getElementById(id);

  function syncNicInputs() {
    $('nicIp').value = sim.net.laptop.ip;
    $('nicMask').value = sim.net.laptop.mask;
    $('nicGw').value = sim.net.laptop.gateway;
  }

  $('btnApplyNic').addEventListener('click', () => {
    sim.net.laptop.ip = $('nicIp').value.trim();
    sim.net.laptop.mask = $('nicMask').value.trim();
    sim.net.laptop.gateway = $('nicGw').value.trim();
    const st = evaluateNetwork(sim.net);
    const msg = st.conflictWith
      ? `NIC Updated: ${sim.net.laptop.ip} — WARNING: IP Conflict with ${st.conflictWith.toUpperCase()}!`
      : `NIC Updated: ${sim.net.laptop.ip} / ${sim.net.laptop.mask}`;
    sim.net.pingLog = [...sim.net.pingLog.slice(-10), msg];
    renderNetwork();
    onStateChanged();
  });

  $('btnPing').addEventListener('click', () => {
    runPing(sim.net, $('pingTarget').value.trim());
    renderNetwork();
    onStateChanged();
  });

  $('btnGoOnline').addEventListener('click', () => {
    const st = evaluateNetwork(sim.net);
    if (st.plcReachable) {
      sim.net.onlineToPlc = true;
      sim.net.pingLog = [...sim.net.pingLog.slice(-10), 'ONLINE: Connected to UrsaPLC (192.168.1.10) over EtherNet/IP!'];
    } else {
      sim.net.onlineToPlc = false;
      sim.net.pingLog = [...sim.net.pingLog.slice(-10), 'FAILED TO GO ONLINE: Check Laptop cable, IPv4 subnet (192.168.1.x), and IP conflicts.'];
    }
    renderNetwork();
    onStateChanged();
  });

  $('btnTriggerBootp').addEventListener('click', () => {
    sim.net.devices.vfd.bootpEnabled = true;
    sim.net.devices.vfd.ip = '0.0.0.0 (BootP)';
    sim.net.pingLog = [...sim.net.pingLog.slice(-10), `BootP Request received from MAC ${sim.net.devices.vfd.mac} (UrsaDrive 500 — no IP assigned!)`];
    renderNetwork();
    onStateChanged();
  });

  $('btnAssignBootp').addEventListener('click', () => {
    assignBootpIp(sim.net, 'vfd', $('bootpIpInput').value.trim(), true);
    renderNetwork();
    onStateChanged();
  });

  function renderNetwork() {
    const st = evaluateNetwork(sim.net);
    const nodesEl = $('netNodes');
    nodesEl.innerHTML = '';

    const items = [
      {
        id: 'laptop',
        name: sim.net.laptop.name,
        ip: `${sim.net.laptop.ip} / ${sim.net.laptop.mask}`,
        mac: 'MAC: E4:5F:01:88:22:10',
        connected: sim.net.laptop.cableConnected,
        healthy: sim.net.laptop.cableConnected && st.plcReachable,
        badge: st.conflictWith ? 'IP CONFLICT!' : (sim.net.onlineToPlc ? 'ONLINE TO PLC' : (st.plcReachable ? 'SUBNET OK' : 'OFFLINE / SUBNET')),
        toggle: () => { sim.net.laptop.cableConnected = !sim.net.laptop.cableConnected; renderNetwork(); onStateChanged(); },
      },
      ...Object.values(sim.net.devices).map(d => ({
        id: d.id,
        name: d.name,
        ip: d.bootpEnabled ? 'AWAITING BOOTP' : `${d.ip} / ${d.mask}`,
        mac: `MAC: ${d.mac}`,
        connected: d.cableConnected,
        healthy: d.cableConnected && !d.bootpEnabled && (d.id !== 'vfd' || st.vfdCommOk),
        badge: d.bootpEnabled ? 'BOOTP MODE' : (d.cableConnected ? 'LINK UP' : 'UNPLUGGED'),
        toggle: () => { d.cableConnected = !d.cableConnected; renderNetwork(); onStateChanged(); },
      })),
    ];

    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'net-node ' + (item.healthy ? 'ok' : 'err');

      const top = document.createElement('div');
      top.style.display = 'flex';
      top.style.justifyContent = 'space-between';
      top.style.alignItems = 'center';

      const nm = document.createElement('strong');
      nm.textContent = item.name;
      const bd = document.createElement('span');
      bd.textContent = item.badge;
      bd.style.color = item.healthy ? '#22c55e' : '#ef4444';
      bd.style.fontWeight = '800';
      bd.style.fontSize = '0.68rem';
      top.append(nm, bd);

      const ipEl = document.createElement('div');
      ipEl.textContent = `IP: ${item.ip}`;
      ipEl.style.color = '#22d3ee';

      const macEl = document.createElement('div');
      macEl.textContent = item.mac;
      macEl.style.color = '#64748b';
      macEl.style.fontSize = '0.68rem';

      const cabBtn = document.createElement('button');
      cabBtn.className = 'cable-btn' + (item.connected ? '' : ' unplugged');
      cabBtn.textContent = item.connected ? '🔌 Ethernet Cable: PLUGGED (Click to Unplug)' : '❌ Ethernet Cable: UNPLUGGED (Click to Plug In)';
      cabBtn.addEventListener('click', item.toggle);

      card.append(top, ipEl, macEl, cabBtn);
      nodesEl.appendChild(card);
    }

    $('netSummaryLbl').textContent = (st.plcReachable && st.vfdCommOk && sim.net.onlineToPlc)
      ? 'PLC & VFD LINKS HEALTHY'
      : (!st.vfdCommOk ? 'VFD COMM LOSS!' : (!sim.net.onlineToPlc ? 'LAPTOP OFFLINE' : 'CHECK SUBNET'));
    $('netSummaryLbl').style.color = (st.plcReachable && st.vfdCommOk && sim.net.onlineToPlc) ? '#22c55e' : '#f59e0b';

    $('pingTerm').textContent = sim.net.pingLog.join('\n');
    $('pingTerm').scrollTop = $('pingTerm').scrollHeight;
  }

  return { renderNetwork, syncNicInputs };
}
