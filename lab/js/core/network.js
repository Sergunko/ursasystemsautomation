// Industrial Networking Engine (IPv4 Subnet Math, Ping, IP Conflict, BootP/DHCP, Online Link)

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
  // Valid mask has contiguous 1s followed by contiguous 0s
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
      name: 'Engineer Laptop',
      ip: '192.168.1.99',
      mask: '255.255.255.0',
      gateway: '192.168.1.1',
      cableConnected: true,
    },
    devices: {
      plc: {
        id: 'plc',
        name: 'UrsaPLC Controller',
        mac: '00:1D:9C:A4:10:01',
        ip: '192.168.1.10',
        mask: '255.255.255.0',
        cableConnected: true,
        bootpEnabled: false,
      },
      hmi: {
        id: 'hmi',
        name: 'Operator HMI',
        mac: '00:1D:9C:A4:10:02',
        ip: '192.168.1.20',
        mask: '255.255.255.0',
        cableConnected: true,
        bootpEnabled: false,
      },
      vfd: {
        id: 'vfd',
        name: 'UrsaDrive 500 VFD',
        mac: '00:1D:9C:A4:10:30',
        ip: '192.168.1.30',
        mask: '255.255.255.0',
        cableConnected: true,
        bootpEnabled: false,
      },
    },
    onlineToPlc: true,
    pingLog: ['Ready. Click a cable to unplug/plug, edit Laptop IPv4, or run Ping.'],
    lastPingSuccessIp: null,
  };
}

export function evaluateNetwork(net) {
  const lap = net.laptop;
  const plc = net.devices.plc;
  const vfd = net.devices.vfd;

  const lapValid = isValidIPv4(lap.ip) && isValidSubnetMask(lap.mask) && isUsableHost(lap.ip, lap.mask);
  const allDevIps = Object.values(net.devices)
    .filter(d => d.cableConnected && !d.bootpEnabled && isValidIPv4(d.ip))
    .map(d => ({ id: d.id, ip: d.ip.trim() }));

  // Check IP conflict with laptop or between devices
  const conflictWith = lap.cableConnected && lapValid
    ? allDevIps.find(d => d.ip === lap.ip.trim())
    : null;

  const plcReachable = Boolean(
    lap.cableConnected &&
    plc.cableConnected &&
    !plc.bootpEnabled &&
    lapValid &&
    !conflictWith &&
    sameSubnet(lap.ip, plc.ip, lap.mask) &&
    sameSubnet(lap.ip, plc.ip, plc.mask)
  );

  // PLC <-> VFD EtherNet/IP link check
  const vfdCommOk = Boolean(
    plc.cableConnected &&
    vfd.cableConnected &&
    !plc.bootpEnabled &&
    !vfd.bootpEnabled &&
    isValidIPv4(vfd.ip) &&
    vfd.ip.trim() !== plc.ip.trim() &&
    sameSubnet(plc.ip, vfd.ip, plc.mask)
  );

  if (!plcReachable) {
    net.onlineToPlc = false;
  }

  return {
    lapValid,
    conflictWith: conflictWith ? conflictWith.id : null,
    plcReachable,
    vfdCommOk,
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
    lines.push('PING: transmit failed. Media disconnected (check Laptop Ethernet cable).');
    net.pingLog = [...net.pingLog.slice(-10), ...lines];
    return { ok: false, lines };
  }
  if (!status.lapValid) {
    lines.push('PING: invalid Laptop IPv4 address or Subnet Mask (check NIC settings).');
    net.pingLog = [...net.pingLog.slice(-10), ...lines];
    return { ok: false, lines };
  }
  if (status.conflictWith) {
    lines.push(`ERROR: IP Address Conflict detected with ${status.conflictWith.toUpperCase()} (${net.laptop.ip})!`);
    net.pingLog = [...net.pingLog.slice(-10), ...lines];
    return { ok: false, lines };
  }

  const dev = Object.values(net.devices).find(d => !d.bootpEnabled && d.ip.trim() === target);
  if (!sameSubnet(net.laptop.ip, target, net.laptop.mask)) {
    lines.push(`Destination host unreachable (Laptop ${net.laptop.ip}/${net.laptop.mask} is on a different subnet from ${target}).`);
    net.pingLog = [...net.pingLog.slice(-10), ...lines];
    return { ok: false, lines };
  }
  if (!dev || !dev.cableConnected) {
    lines.push('Request timed out. (Check device Ethernet cable or BootP status.)');
    net.pingLog = [...net.pingLog.slice(-10), ...lines];
    return { ok: false, lines };
  }

  lines.push(`Reply from ${target}: bytes=32 time=1ms TTL=128  [${dev.name}]`);
  lines.push(`Reply from ${target}: bytes=32 time=1ms TTL=128  (0% loss)`);
  net.lastPingSuccessIp = target;
  net.pingLog = [...net.pingLog.slice(-10), ...lines];
  return { ok: true, device: dev.id, lines };
}

export function assignBootpIp(net, deviceId, newIp, disableBootp = true) {
  const dev = net.devices[deviceId];
  if (!dev) return { ok: false, msg: 'Unknown device.' };
  if (!isValidIPv4(newIp) || !isUsableHost(newIp, '255.255.255.0')) {
    return { ok: false, msg: 'Enter a valid host IPv4 address (e.g., 192.168.1.30).' };
  }
  dev.ip = newIp.trim();
  dev.bootpEnabled = !disableBootp;
  const note = disableBootp
    ? `BootP assigned ${dev.ip} to ${dev.mac} and DISABLED BootP (Static IP saved!).`
    : `BootP assigned ${dev.ip} to ${dev.mac} (Warning: BootP still enabled — will lose IP on power cycle!).`;
  net.pingLog = [...net.pingLog.slice(-10), note];
  return { ok: true, msg: note };
}
