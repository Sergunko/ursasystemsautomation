// Industrial Ethernet / IP Device Table, Subnet Math, Ping, IP Conflicts & BootP

export function isValidIPv4(ip) {
  if (typeof ip !== 'string') return false;
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every(p => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

export function ipToInt(ip) {
  const parts = ip.trim().split('.').map(Number);
  return (((parts[0] << 24) >>> 0) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

export function isValidSubnetMask(mask) {
  if (!isValidIPv4(mask)) return false;
  const m = ipToInt(mask);
  if (m === 0 || m === 0xFFFFFFFF) return false;
  const inv = (~m) >>> 0;
  return ((inv + 1) & inv) === 0;
}

export function isUsableHost(ip, mask) {
  if (!isValidIPv4(ip) || !isValidSubnetMask(mask)) return false;
  const ipN = ipToInt(ip);
  const mN = ipToInt(mask);
  const host = (ipN & (~mN >>> 0)) >>> 0;
  const maxHost = (~mN) >>> 0;
  return host !== 0 && host !== maxHost;
}

export function sameSubnet(ipA, ipB, mask) {
  if (!isValidIPv4(ipA) || !isValidIPv4(ipB) || !isValidSubnetMask(mask)) return false;
  const mN = ipToInt(mask);
  return ((ipToInt(ipA) & mN) >>> 0) === ((ipToInt(ipB) & mN) >>> 0);
}

export function createDefaultNetwork() {
  return {
    laptop: {
      id: 'laptop',
      name: 'Engineering Laptop',
      role: 'Programming / Ping',
      mac: 'E4:5F:01:88:22:10',
      ip: '192.168.1.99',
      mask: '255.255.255.0',
      gateway: '192.168.1.1',
      cableConnected: true,
      bootpEnabled: false,
    },
    devices: {
      plc: {
        id: 'plc',
        name: 'UrsaPLC Controller',
        role: 'Main Cell Controller',
        mac: '00:1D:9C:A4:10:01',
        ip: '192.168.1.10',
        mask: '255.255.255.0',
        cableConnected: true,
        bootpEnabled: false,
      },
      rio: {
        id: 'rio',
        name: 'Remote I/O Block',
        role: 'PE_01, PE_02 & Divert Valve',
        mac: '00:1D:9C:A4:10:15',
        ip: '192.168.1.15',
        mask: '255.255.255.0',
        cableConnected: true,
        bootpEnabled: false,
      },
      vfd1: {
        id: 'vfd1',
        name: 'UrsaDrive VFD_1',
        role: 'Singulator Belt (35 Hz)',
        mac: '00:1D:9C:A4:10:31',
        ip: '192.168.1.31',
        mask: '255.255.255.0',
        cableConnected: true,
        bootpEnabled: false,
      },
      vfd2: {
        id: 'vfd2',
        name: 'UrsaDrive VFD_2',
        role: 'Main Sorter Belt (60 Hz)',
        mac: '00:1D:9C:A4:10:30',
        ip: '192.168.1.30',
        mask: '255.255.255.0',
        cableConnected: true,
        bootpEnabled: false,
      },
    },
    // Alias `.vfd` -> `.vfd2` kept via getter or helper if needed; evaluateNetwork checks all!
    onlineToPlc: true,
    pingLog: ['Ready. All devices on 192.168.1.0/24 switch.'],
    lastPingSuccessIp: null,
  };
}

export function evaluateNetwork(net) {
  // Backwards compatibility if any test accesses net.devices.vfd
  if (!net.devices.vfd && net.devices.vfd2) {
    Object.defineProperty(net.devices, 'vfd', {
      get() { return net.devices.vfd2; },
      enumerable: false,
      configurable: true,
    });
  }

  const allNodes = [net.laptop, ...Object.values(net.devices)];
  const activeIps = {};
  for (const n of allNodes) {
    if (n.cableConnected && !n.bootpEnabled && isValidIPv4(n.ip)) {
      const k = n.ip.trim();
      activeIps[k] = (activeIps[k] || 0) + 1;
    }
  }

  function validNode(n) {
    return Boolean(
      n &&
      n.cableConnected &&
      !n.bootpEnabled &&
      isValidIPv4(n.ip) &&
      isValidSubnetMask(n.mask) &&
      isUsableHost(n.ip, n.mask) &&
      activeIps[n.ip.trim()] === 1
    );
  }

  const lap = net.laptop;
  const plc = net.devices.plc;
  const rio = net.devices.rio;
  const vfd1 = net.devices.vfd1;
  const vfd2 = net.devices.vfd2;

  const lapValid = isValidIPv4(lap.ip) && isValidSubnetMask(lap.mask) && isUsableHost(lap.ip, lap.mask);
  let conflictWith = null;
  if (lap.cableConnected && lapValid && activeIps[lap.ip.trim()] > 1) {
    const dup = Object.values(net.devices).find(d => d.cableConnected && !d.bootpEnabled && d.ip.trim() === lap.ip.trim());
    conflictWith = dup ? dup.id : 'duplicate';
  }

  const plcOk = validNode(plc);
  const plcReachable = Boolean(validNode(lap) && plcOk && sameSubnet(lap.ip, plc.ip, lap.mask) && sameSubnet(lap.ip, plc.ip, plc.mask));
  const rioCommOk = !rio ? true : Boolean(plcOk && validNode(rio) && sameSubnet(plc.ip, rio.ip, plc.mask) && sameSubnet(plc.ip, rio.ip, rio.mask));
  const vfd1CommOk = !vfd1 ? true : Boolean(plcOk && validNode(vfd1) && sameSubnet(plc.ip, vfd1.ip, plc.mask) && sameSubnet(plc.ip, vfd1.ip, vfd1.mask));
  const vfd2CommOk = !vfd2 ? true : Boolean(plcOk && validNode(vfd2) && sameSubnet(plc.ip, vfd2.ip, plc.mask) && sameSubnet(plc.ip, vfd2.ip, vfd2.mask));

  if (!plcReachable) {
    net.onlineToPlc = false;
  }

  return {
    lapValid,
    conflictWith,
    plcReachable,
    rioCommOk,
    vfd1CommOk,
    vfd2CommOk,
    vfdCommOk: vfd2CommOk, // primary drive comm flag
    activeIps,
  };
}

export function runPing(net, targetIp) {
  const status = evaluateNetwork(net);
  const target = (targetIp || '').trim();
  const lines = [`> ping ${target}`];

  if (!isValidIPv4(target)) {
    lines.push(`Ping request could not find host "${target}". Check IPv4 format.`);
    net.pingLog = [...net.pingLog.slice(-10), ...lines];
    return { ok: false, lines };
  }
  if (!net.laptop.cableConnected) {
    lines.push('PING: transmit failed. Media disconnected (Laptop Ethernet unplugged).');
    net.pingLog = [...net.pingLog.slice(-10), ...lines];
    return { ok: false, lines };
  }
  if (!status.lapValid) {
    lines.push('PING: invalid Laptop IPv4 address or Subnet Mask.');
    net.pingLog = [...net.pingLog.slice(-10), ...lines];
    return { ok: false, lines };
  }
  if (status.conflictWith) {
    lines.push(`ERROR: IP Conflict detected with ${status.conflictWith.toUpperCase()} (${net.laptop.ip})!`);
    net.pingLog = [...net.pingLog.slice(-10), ...lines];
    return { ok: false, lines };
  }

  const dev = Object.values(net.devices).find(d => !d.bootpEnabled && d.ip.trim() === target);
  if (!sameSubnet(net.laptop.ip, target, net.laptop.mask)) {
    lines.push(`Destination host unreachable (Laptop ${net.laptop.ip}/${net.laptop.mask} cannot reach ${target} without matching subnet).`);
    net.pingLog = [...net.pingLog.slice(-10), ...lines];
    return { ok: false, lines };
  }
  if (!dev || !dev.cableConnected) {
    lines.push('Request timed out. (Device unplugged, offline, or waiting in BootP mode.)');
    net.pingLog = [...net.pingLog.slice(-10), ...lines];
    return { ok: false, lines };
  }

  lines.push(`Reply from ${target}: bytes=32 time=1ms TTL=128  [${dev.name}]`);
  net.lastPingSuccessIp = target;
  net.pingLog = [...net.pingLog.slice(-10), ...lines];
  return { ok: true, device: dev.id, lines };
}

export function assignBootpIp(net, deviceId, newIp, disableBootp = true) {
  const realId = deviceId === 'vfd' && !net.devices.vfd ? 'vfd2' : deviceId;
  const dev = net.devices[realId];
  if (!dev) return { ok: false, msg: 'Unknown device.' };
  if (!isValidIPv4(newIp) || !isUsableHost(newIp, dev.mask || '255.255.255.0')) {
    return { ok: false, msg: 'Enter a valid host IPv4 address (e.g., 192.168.1.30).' };
  }
  dev.ip = newIp.trim();
  dev.bootpEnabled = !disableBootp;
  const note = disableBootp
    ? `BootP: ${dev.name} (${dev.mac}) -> ${dev.ip} [BootP Disabled / Static Saved]`
    : `BootP: ${dev.name} (${dev.mac}) -> ${dev.ip} [Warning: BootP still enabled]`;
  net.pingLog = [...net.pingLog.slice(-10), note];
  return { ok: true, msg: note };
}
