// Network (EtherNet/IP) Commissioning Table, Subnet Validator, Ping & BootP Tool
import { evaluateNetwork, runPing, assignBootpIp } from '../core/network.js';

export function initNetworkView(sim, onStateChanged) {
  const $ = id => document.getElementById(id);

  $('btnPing').addEventListener('click', () => {
    runPing(sim.net, $('pingTarget').value.trim());
    renderNetwork();
    onStateChanged();
  });

  $('btnGoOnline').addEventListener('click', () => {
    const st = evaluateNetwork(sim.net);
    if (st.plcReachable) {
      sim.net.onlineToPlc = true;
      sim.net.pingLog = [...sim.net.pingLog.slice(-10), `ONLINE: Session established with UrsaPLC (${sim.net.devices.plc.ip}) over EtherNet/IP.`];
    } else {
      sim.net.onlineToPlc = false;
      sim.net.pingLog = [...sim.net.pingLog.slice(-10), 'FAILED TO GO ONLINE: Verify Laptop Ethernet port, 192.168.1.x subnet, and no duplicate IP conflicts.'];
    }
    renderNetwork();
    onStateChanged();
  });

  $('btnTriggerBootp').addEventListener('click', () => {
    const devId = $('bootpDeviceSelect').value;
    const dev = sim.net.devices[devId];
    if (!dev) return;
    dev.bootpEnabled = true;
    dev.ip = '0.0.0.0';
    sim.net.pingLog = [...sim.net.pingLog.slice(-10), `BootP Broadcast from MAC ${dev.mac} (${dev.name} awaiting IP assignment...)`];
    renderNetwork();
    onStateChanged();
  });

  $('btnAssignBootp').addEventListener('click', () => {
    const devId = $('bootpDeviceSelect').value;
    assignBootpIp(sim.net, devId, $('bootpIpInput').value.trim(), true);
    renderNetwork();
    onStateChanged();
  });

  function getNodeStatus(node, st) {
    if (!node.cableConnected) return { ok: false, text: 'PORT UNPLUGGED' };
    if (node.bootpEnabled) return { ok: false, text: 'BOOTP (0.0.0.0)' };
    const ipCount = st.activeIps[(node.ip || '').trim()] || 0;
    if (ipCount > 1) return { ok: false, text: 'IP CONFLICT!' };

    if (node.id === 'laptop') {
      if (!st.lapValid) return { ok: false, text: 'INVALID IP/MASK' };
      if (!st.plcReachable) return { ok: false, text: 'SUBNET MISMATCH' };
      return sim.net.onlineToPlc ? { ok: true, text: 'ONLINE TO PLC' } : { ok: true, text: 'SUBNET READY' };
    }
    if (node.id === 'plc') {
      return (st.activeIps[(node.ip || '').trim()] === 1) ? { ok: true, text: 'RUN / ENET OK' } : { ok: false, text: 'CHECK IP' };
    }
    if (node.id === 'rio') return st.rioCommOk ? { ok: true, text: 'I/O LINK OK' } : { ok: false, text: 'SUBNET / COMM LOSS' };
    if (node.id === 'vfd1') return st.vfd1CommOk ? { ok: true, text: 'CIP DRIVE OK' } : { ok: false, text: 'SUBNET / COMM LOSS' };
    if (node.id === 'vfd2') return st.vfd2CommOk ? { ok: true, text: 'CIP DRIVE OK' } : { ok: false, text: 'SUBNET / COMM LOSS' };
    return { ok: true, text: 'OK' };
  }

  function renderNetwork() {
    // Skip re-rendering table while user is actively typing in an IP/Mask input
    const activeTag = document.activeElement && document.activeElement.tagName;
    const editingTable = activeTag === 'INPUT' && $('netTableBody').contains(document.activeElement);
    const st = evaluateNetwork(sim.net);

    const allHealthy = st.plcReachable && st.rioCommOk && st.vfd1CommOk && st.vfd2CommOk && sim.net.onlineToPlc;
    $('netSummaryLbl').textContent = allHealthy
      ? 'ALL 5 ETHERNET/IP NODES ONLINE'
      : 'CHECK SUBNET / UNPLUGGED PORTS';
    $('netSummaryLbl').style.color = allHealthy ? '#22c55e' : '#eab308';

    $('pingTerm').textContent = sim.net.pingLog.join('\n');
    $('pingTerm').scrollTop = $('pingTerm').scrollHeight;

    if (editingTable) return;

    const tbody = $('netTableBody');
    tbody.innerHTML = '';

    const nodes = [
      sim.net.laptop,
      sim.net.devices.plc,
      sim.net.devices.rio,
      sim.net.devices.vfd1,
      sim.net.devices.vfd2,
    ].filter(Boolean);

    for (const node of nodes) {
      const tr = document.createElement('tr');

      const tdName = document.createElement('td');
      tdName.innerHTML = `<strong>${node.name}</strong>`;

      const tdRole = document.createElement('td');
      tdRole.style.color = '#8b95a5';
      tdRole.textContent = node.role || '';

      const tdMac = document.createElement('td');
      tdMac.style.color = '#8b95a5';
      tdMac.textContent = node.mac || '';

      // Editable IPv4 Input
      const tdIp = document.createElement('td');
      const ipIn = document.createElement('input');
      ipIn.className = 'net-input net-ip-in';
      ipIn.value = node.bootpEnabled ? '0.0.0.0 (BootP)' : node.ip;
      ipIn.disabled = Boolean(node.bootpEnabled);
      const commitIp = () => {
        if (node.bootpEnabled) return;
        node.ip = ipIn.value.trim();
        renderNetwork();
        onStateChanged();
      };
      ipIn.addEventListener('change', commitIp);
      ipIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { ipIn.blur(); commitIp(); } });
      tdIp.appendChild(ipIn);

      // Editable Subnet Mask Input
      const tdMask = document.createElement('td');
      const maskIn = document.createElement('input');
      maskIn.className = 'net-input net-mask-in';
      maskIn.value = node.mask;
      maskIn.disabled = Boolean(node.bootpEnabled);
      const commitMask = () => {
        node.mask = maskIn.value.trim();
        renderNetwork();
        onStateChanged();
      };
      maskIn.addEventListener('change', commitMask);
      maskIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { maskIn.blur(); commitMask(); } });
      tdMask.appendChild(maskIn);

      // Ethernet Cable Plug / Unplug Toggle
      const tdPort = document.createElement('td');
      const portBtn = document.createElement('button');
      portBtn.className = 'btn btn-sm ' + (node.cableConnected ? '' : 'btn-red');
      portBtn.textContent = node.cableConnected ? 'Plugged In' : 'Unplugged';
      portBtn.addEventListener('click', () => {
        node.cableConnected = !node.cableConnected;
        renderNetwork();
        onStateChanged();
      });
      tdPort.appendChild(portBtn);

      // Live Comm Status Pill
      const tdSt = document.createElement('td');
      const info = getNodeStatus(node, st);
      const pill = document.createElement('span');
      pill.className = info.ok ? 'ok-pill' : 'warn-pill';
      pill.textContent = info.text;
      tdSt.appendChild(pill);

      tr.append(tdName, tdRole, tdMac, tdIp, tdMask, tdPort, tdSt);
      tbody.appendChild(tr);
    }
  }

  return { renderNetwork };
}
