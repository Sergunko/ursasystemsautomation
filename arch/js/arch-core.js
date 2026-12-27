// Data Center Architecture & Redundancy Designer: DOM-free graph and chaos-fault engine.
//
// State shape: { scenarioId, slots: { slotId: partType | null }, edges: [[fromId, toId]] }
// Fixed nodes (sources, field devices, loads) are not in `slots`; they are always present.
// This is a teaching model: it checks connectivity after transfer/restart, not load flow,
// hydraulics, protection coordination or protocol timing.

const info = (title, subtitle, why, trap, interviewTip) => ({ title, subtitle, why, trap, interviewTip });
const part = (label, meta) => ({ label, info: meta });
const fixed = (id, type, label, tier, side = null) => ({ id, type, label, tier, side, fixed: true });
const slot = (id, expects, label, tier, side = null) => ({ id, expects, label, tier, side, fixed: false });
const fault = (id, label, description, offline = []) => ({ id, label, description, offline });

/* ------------------------------------------------------------------ */
/* Scenario 1: 2N critical power                                       */
/* ------------------------------------------------------------------ */

const powerSide = (s) => [
  [`util_${s}`, `slot_ats_${s}`],
  [`gen_${s}`, `slot_ats_${s}`],
  [`slot_ats_${s}`, `slot_msb_${s}`],
  [`slot_msb_${s}`, `slot_ups_${s}`],
  [`slot_msb_${s}`, `slot_mcc_${s}`],
  [`slot_ups_${s}`, `slot_pdu_${s}`],
  [`slot_pdu_${s}`, 'load_rack'],
  [`slot_mcc_${s}`, 'load_cooling'],
];

const power2n = {
  id: 'power_2n',
  title: '2N Dual-Bus Critical Power & Mechanical Cooling Architecture',
  directed: true,
  nodes: [
    fixed('util_a', 'util', 'Utility Feed A', 0, 'A'),
    fixed('gen_a', 'gen', 'Standby Diesel Gen A', 0, 'A'),
    fixed('util_b', 'util', 'Utility Feed B', 0, 'B'),
    fixed('gen_b', 'gen', 'Standby Diesel Gen B', 0, 'B'),
    slot('slot_ats_a', 'ats', 'ATS-A', 1, 'A'),
    slot('slot_msb_a', 'msb', 'MSB-A', 1, 'A'),
    slot('slot_ats_b', 'ats', 'ATS-B', 1, 'B'),
    slot('slot_msb_b', 'msb', 'MSB-B', 1, 'B'),
    slot('slot_ups_a', 'ups', 'UPS-A', 2, 'A'),
    slot('slot_mcc_a', 'mcc', 'MCC-A', 2, 'A'),
    slot('slot_ups_b', 'ups', 'UPS-B', 2, 'B'),
    slot('slot_mcc_b', 'mcc', 'MCC-B', 2, 'B'),
    slot('slot_pdu_a', 'pdu', 'PDU-A', 3, 'A'),
    slot('slot_pdu_b', 'pdu', 'PDU-B', 3, 'B'),
    fixed('load_rack', 'rack', 'Dual-Corded Server Rack (PSU-A & PSU-B)', 4),
    fixed('load_cooling', 'cooling', 'Chiller/CRAH Plant (Feed A & Feed B)', 4),
  ],
  parts: {
    util: part('Utility Feed', info(
      'Utility Feed', 'Normal source of power',
      'Two utility feeds, ideally from separate substations, keep one grid event from taking both buses.',
      'Two feeds from the same substation or duct bank look redundant but share a failure.',
      'Ask where the feeds physically diverge, not just how many there are.')),
    gen: part('Standby Diesel Generator', info(
      'Standby Diesel Generator', 'Long-duration backup source',
      'Generators carry the site through outages that last far longer than UPS batteries can.',
      'A generator needs several seconds to start and accept load; it cannot replace a UPS.',
      'Mention fuel autonomy, load-bank testing and block loading.')),
    ats: part('Automatic Transfer Switch', info(
      'Automatic Transfer Switch', 'Selects utility or generator',
      'The ATS detects loss of utility, waits for the generator to reach voltage and frequency, then transfers without paralleling the two sources.',
      'The load sees a break during an open transition, so IT load must sit behind a UPS.',
      'Know the difference between open and closed transition, and why maintenance bypass exists.')),
    msb: part('Main Switchboard', info(
      'Main Switchboard', 'Primary distribution bus',
      'Each side has its own switchboard so that one bus fault is contained to one side.',
      'A tie between switchboards A and B lets one fault or one operator error reach both.',
      'Say "independent fault domains" and explain what would share fate if a tie were closed.')),
    ups: part('Uninterruptible Power Supply', info(
      'Uninterruptible Power Supply', 'Conditioned, battery-backed IT power',
      'A double-conversion UPS conditions power and holds the IT load on battery while the ATS and generator transfer.',
      'UPS batteries last minutes. They are a bridge to the generator, not a backup plant.',
      'In 2N, each UPS normally runs below 50% so either can take the full load.')),
    mcc: part('Motor Control Center', info(
      'Motor Control Center', 'Mechanical power for pumps, fans and chillers',
      'Cooling needs its own A and B motor buses: servers with power but no cooling overheat within minutes.',
      'A single cooling MCC is a single point of failure that defeats a 2N electrical design.',
      'Always trace the mechanical power path, not only the IT power path.')),
    pdu: part('Power Distribution Unit', info(
      'Power Distribution Unit', 'Final IT distribution',
      'PDUs step down and distribute conditioned power to racks, keeping A and B separate to the rack.',
      'Plugging both server cords into the same side gives two cables but one source.',
      'Describe how you would audit A/B cord placement and per-phase loading.')),
    rack: part('Dual-Corded Server Rack', info(
      'Dual-Corded Server Rack', 'Critical IT load',
      'Two power supplies on independent UPS-to-PDU paths let the rack survive the loss of either path.',
      'The two sides may only meet inside the dual-corded load, never upstream of it.',
      'Single-corded devices need a rack-level static transfer switch; say so.')),
    cooling: part('Chiller/CRAH Plant', info(
      'Chiller/CRAH Plant', 'Critical mechanical load',
      'Feed A and Feed B from generator-backed MCCs keep heat removal running through any single electrical failure.',
      'Forgetting that cooling must be on generator power leaves a fully powered hall with no heat removal.',
      'Talk about thermal ride-through alongside electrical ride-through.')),
  },
  faults: [
    fault('normal', 'Normal Utility A + B Operation', 'Both utility feeds healthy.'),
    fault('util_a_blackout', 'Utility A Blackout', 'Gen A starts via ATS-A; UPS-A rides through the transfer.', ['util_a']),
    fault('ups_a_maint', 'Concurrent Maintenance on UPS-A', 'UPS-A offline; the rack must survive on Bus B.', ['slot_ups_a']),
    fault('msb_a_fault', 'MSB-A Bus Fault', 'IT rack and cooling must both survive on the B side.', ['slot_msb_a']),
  ],
  requiredEdges: [...powerSide('a'), ...powerSide('b')],
  optionalEdges: [],
  starter: {
    slots: ['slot_ats_a', 'slot_msb_a', 'slot_ups_a', 'slot_mcc_a', 'slot_pdu_a', 'slot_ats_b'],
    edges: [...powerSide('a'), ['util_b', 'slot_ats_b'], ['gen_b', 'slot_ats_b']],
  },
};

/* ------------------------------------------------------------------ */
/* Scenario 2: chilled-water plant                                     */
/* ------------------------------------------------------------------ */

const coolingEdges = [
  ['slot_ct1', 'slot_cwp1'], ['slot_ct2', 'slot_cwp2'],
  ['slot_cwp1', 'slot_ch1'], ['slot_cwp2', 'slot_ch2'],
  ['slot_cwp1', 'slot_econ'], ['slot_cwp2', 'slot_econ'],
  ['slot_ch1', 'slot_buffer'], ['slot_ch2', 'slot_buffer'], ['slot_econ', 'slot_buffer'],
  ['slot_buffer', 'slot_chwp_ups'],
  ['slot_chwp_ups', 'slot_crah1'], ['slot_chwp_ups', 'slot_crah2'],
  ['slot_crah1', 'load_aisle'], ['slot_crah2', 'load_aisle'],
];

const RESTART_OFFLINE = ['slot_ct1', 'slot_ct2', 'slot_cwp1', 'slot_cwp2', 'slot_ch1', 'slot_ch2', 'slot_econ'];

const coolingLoop = {
  id: 'cooling_loop',
  title: 'Chilled-Water Plant, Waterside Economizer & Thermal Ride-Through',
  directed: true,
  nodes: [
    slot('slot_ct1', 'cooling_tower', 'Cooling Tower 1', 0),
    slot('slot_ct2', 'cooling_tower', 'Cooling Tower 2', 0),
    slot('slot_cwp1', 'cond_pump', 'Condenser Water Pump 1', 0),
    slot('slot_cwp2', 'cond_pump', 'Condenser Water Pump 2', 0),
    slot('slot_ch1', 'chiller', 'Chiller 1', 1),
    slot('slot_ch2', 'chiller', 'Chiller 2', 1),
    slot('slot_econ', 'economizer_hx', 'Waterside Economizer HX', 1),
    slot('slot_buffer', 'buffer_tank', 'CHW Buffer Tank', 2),
    slot('slot_chwp_ups', 'ups_chw_pumps', 'UPS-Backed Secondary CHW Pumps', 2),
    slot('slot_crah1', 'crah_ups', 'CRAH-1 (Lead)', 3),
    slot('slot_crah2', 'crah_ups', 'CRAH-2 (Standby N+1)', 3),
    fixed('load_aisle', 'aisle', 'Contained Server Hall', 3),
  ],
  parts: {
    cooling_tower: part('Cooling Tower', info(
      'Cooling Tower', 'Heat rejection by evaporation',
      'Towers reject heat to ambient air. Their leaving water temperature is limited by the wet-bulb temperature.',
      'Sizing on dry-bulb temperature ignores what actually limits evaporative cooling.',
      'Define approach: tower leaving water temperature minus wet-bulb.')),
    cond_pump: part('Condenser Water Pump', info(
      'Condenser Water Pump', 'Moves heat from chillers to towers',
      'Redundant condenser pumps keep each chiller able to reject heat.',
      'A chiller with no condenser flow trips on high head pressure.',
      'Explain headered versus dedicated pumping and what each does for maintenance.')),
    chiller: part('Chiller', info(
      'Chiller', 'Mechanical refrigeration, N+1',
      'N+1 chillers let one be serviced or fail while the others carry the design load.',
      'After a power blink a chiller does not resume instantly: oil, vane, flow-proving and anti-recycle sequences commonly take 3–5 minutes or more.',
      'Never say "the generator covers it" without covering the restart gap.')),
    economizer_hx: part('Waterside Economizer', info(
      'Plate-and-Frame Heat Exchanger', 'Wet-bulb free cooling',
      'When wet-bulb is low enough, tower water cools the CHW loop through the plate-and-frame HX and compressors can unload or stop. The HX keeps open tower water out of the closed loop.',
      'Enabling on outdoor dry-bulb alone, or ignoring HX approach, loses CHW supply temperature.',
      'Describe integrated (partial) versus full free cooling.')),
    buffer_tank: part('CHW Buffer Tank', info(
      'Insulated CHW Thermal Storage', 'Thermal ride-through',
      'Stored chilled water keeps absorbing heat while chillers restart.',
      'A tank is useless if the pumps that move its water lose power.',
      'Size it from IT load, usable temperature rise and worst-case restart time.')),
    ups_chw_pumps: part('UPS-Backed CHW Pumps', info(
      'UPS-Backed VFD Secondary Pumps', 'Keeps water moving during transfer',
      'VFD pumps hold a differential pressure (ΔP) setpoint at the far coils, saving energy as valves close. UPS backing keeps flow through a power transfer.',
      'Holding a fixed pump speed, or sensing ΔP right at the pump, wastes energy and can starve remote coils.',
      'Say where the ΔP sensor goes and why it can be reset from valve position.')),
    crah_ups: part('CRAH with UPS-Backed EC Fans', info(
      'Computer Room Air Handler', 'N+1 airside with UPS-backed fans',
      'CRAHs move air across CHW coils. UPS-backed EC fans keep airflow during a transfer, and a standby unit covers a failure.',
      'Chilled water without airflow does not cool servers.',
      'Control supply air temperature and airflow separately.')),
    aisle: part('Contained Server Hall', info(
      'Hot/Cold Aisle Containment', 'The thing being protected',
      'Containment stops hot and cold air mixing. ASHRAE TC 9.9 recommends server inlet air of 18–27 °C (64.4–80.6 °F) for classes A1–A4.',
      'Measuring return air instead of rack inlet hides hot spots.',
      'Quote the inlet range and say it is measured at the server intake.')),
  },
  faults: [
    fault('normal', 'Normal Operation', 'Full plant available.'),
    fault('crah1_loss', 'Loss of CRAH-1', 'The standby N+1 CRAH-2 must carry the hall.', ['slot_crah1']),
    fault('chiller1_maint', 'Chiller-1 Maintenance', 'Chiller-2 must carry the plant.', ['slot_ch1']),
    fault('power_transfer_restart', 'Power Transfer & Chiller Restart',
      'Time-compressed outage: towers, condenser pumps and chillers are down; only stored CHW and UPS-backed equipment run.',
      RESTART_OFFLINE),
    fault('winter_economizer', 'Winter Free Cooling', 'Compressors off; the economizer must bridge condenser and CHW loops.',
      ['slot_ch1', 'slot_ch2']),
  ],
  requiredEdges: coolingEdges,
  // Headered condenser piping is also a valid design.
  optionalEdges: [
    ['slot_ct1', 'slot_cwp2'], ['slot_ct2', 'slot_cwp1'],
    ['slot_cwp1', 'slot_ch2'], ['slot_cwp2', 'slot_ch1'],
  ],
  starter: {
    slots: ['slot_ct1', 'slot_ct2', 'slot_cwp1', 'slot_cwp2', 'slot_ch1', 'slot_crah1'],
    edges: [
      ['slot_ct1', 'slot_cwp1'], ['slot_ct2', 'slot_cwp2'],
      ['slot_cwp1', 'slot_ch1'], ['slot_crah1', 'load_aisle'],
    ],
  },
};

/* ------------------------------------------------------------------ */
/* Scenario 3: BMS / EPMS OT network                                   */
/* ------------------------------------------------------------------ */

const netEdges = [
  ...['dev_crah_bacnet', 'dev_relays_ptp', 'slot_bms_ctrl', 'slot_epms_srv', 'slot_ot_fw']
    .flatMap((n) => [[n, 'slot_otsw_a'], [n, 'slot_otsw_b']]),
  ['slot_otsw_a', 'slot_otsw_b'],
  ['slot_ot_fw', 'dev_corp_it'],
];

const bmsEpms = {
  id: 'bms_epms_net',
  title: 'BMS vs. EPMS Control Architecture & OT Cyber Segmentation',
  directed: false,
  nodes: [
    fixed('dev_crah_bacnet', 'bacnet_field', 'CRAHs / Chillers / Towers (BACnet/IP)', 0),
    fixed('dev_relays_ptp', 'electrical_field', 'Relays / PQ Meters / UPS (PTP or IRIG-B, Modbus TCP / IEC 61850)', 0),
    slot('slot_otsw_a', 'ot_switch', 'OT Ring Switch A', 1),
    slot('slot_otsw_b', 'ot_switch', 'OT Ring Switch B', 1),
    slot('slot_bms_ctrl', 'bms_controller', 'Redundant BMS DDC/PLC', 2),
    slot('slot_epms_srv', 'epms_historian', 'EPMS SOE Historian', 2),
    slot('slot_ot_fw', 'ot_firewall', 'OT/IT DMZ Firewall', 3),
    fixed('dev_corp_it', 'corp_it', 'Enterprise IT / Remote Operations', 4),
  ],
  parts: {
    bacnet_field: part('Mechanical Field Devices', info(
      'Mechanical Field Devices', 'BACnet/IP',
      'The BMS supervises and controls mechanical equipment, where response in seconds is normally enough.',
      'BACnet/IP has no built-in security in its classic form, and its broadcasts spread on a flat network.',
      'Contrast BMS (control the building) with EPMS (monitor and explain the power system).')),
    electrical_field: part('Electrical Field Devices', info(
      'Relays, Meters and UPS', 'Hardware timestamps at the source',
      'Polling Modbus does not give 1 ms sequence of events: plain Modbus reads current values, and poll intervals are far longer than a breaker operation. Relays must timestamp events locally, synchronized by PTP (IEEE 1588) or IRIG-B, and the historian collects those records.',
      'Timestamping at the server when a poll returns puts events in the wrong order.',
      'Say "time-stamp at the source, then collect"; mention IEC 61850 reports and GOOSE.')),
    ot_switch: part('OT Ring Switch', info(
      'Managed OT Switch', 'Dual-homed, ring redundancy',
      'Devices connect to both switches, and MRP or RSTP manages the loop so one switch or link failure does not isolate equipment.',
      'A ring without a redundancy protocol causes a broadcast storm; a single switch is a single point of failure.',
      'Know that MRP gives bounded recovery, and that RSTP recovery depends on topology.')),
    bms_controller: part('BMS Controller', info(
      'Redundant BMS DDC/PLC', 'Mechanical control',
      'Redundant controllers run the sequences; critical loops should also fail safe locally.',
      'Putting all control logic on a server makes the plant depend on the server.',
      'Ask what each device does when it loses the network.')),
    epms_historian: part('EPMS Historian', info(
      'EPMS Sequence-of-Events Historian', 'Power forensics',
      'It gathers timestamped records from relays and meters to reconstruct what tripped first.',
      'A trend historian with slow polling is not an SOE recorder.',
      'Explain how you would check that every relay is time-synchronized.')),
    ot_firewall: part('OT Firewall', info(
      'OT/IT DMZ Firewall', 'The only path between OT and enterprise IT',
      'A firewall with a DMZ permits only defined flows and keeps enterprise faults and attackers away from controls.',
      'One convenience cable or dual-NIC server that bypasses the firewall removes the boundary.',
      'Cite zones and conduits from IEC 62443.')),
    corp_it: part('Enterprise IT', info(
      'Enterprise IT / Remote Operations', 'Untrusted from the OT side',
      'Operators need remote visibility, brokered through the DMZ.',
      'Treating the corporate network as trusted exposes breakers and pumps to office-network problems.',
      'Mention jump hosts, MFA and read-only data replication.')),
  },
  faults: [
    fault('normal', 'Normal Operation', 'All OT equipment healthy.'),
    fault('switch_a_fail', 'OT Switch A Failure', 'BMS and EPMS must stay online through Switch B.', ['slot_otsw_a']),
    fault('corp_broadcast_storm', 'Corporate Broadcast Storm', 'Enterprise traffic must not reach OT except through the firewall.'),
  ],
  requiredEdges: netEdges,
  optionalEdges: [],
  starter: {
    slots: ['slot_otsw_a', 'slot_bms_ctrl', 'slot_epms_srv'],
    edges: ['dev_crah_bacnet', 'dev_relays_ptp', 'slot_bms_ctrl', 'slot_epms_srv'].map((n) => [n, 'slot_otsw_a']),
  },
};

export const SCENARIOS = [power2n, coolingLoop, bmsEpms];

/* ------------------------------------------------------------------ */
/* State helpers                                                       */
/* ------------------------------------------------------------------ */

function getScenario(id) {
  const sc = SCENARIOS.find((s) => s.id === id);
  if (!sc) throw new Error(`Unknown scenario: ${id}`);
  return sc;
}

function getNode(sc, id) {
  const node = sc.nodes.find((n) => n.id === id);
  if (!node) throw new Error(`Unknown node "${id}" in scenario ${sc.id}`);
  return node;
}

const sameEdge = (sc, [a, b], [c, d]) => (a === c && b === d) || (!sc.directed && a === d && b === c);
const hasEdge = (sc, edges, e) => edges.some((x) => sameEdge(sc, x, e));

export function createArchState(scenarioId) {
  getScenario(scenarioId);
  return resetStarterState({ scenarioId, slots: {}, edges: [] });
}

export function resetStarterState(state) {
  const sc = getScenario(state.scenarioId);
  state.slots = Object.fromEntries(sc.nodes.filter((n) => !n.fixed)
    .map((n) => [n.id, sc.starter.slots.includes(n.id) ? n.expects : null]));
  state.edges = sc.starter.edges.map(([a, b]) => [a, b]);
  return state;
}

export function applyReferenceSolution(state) {
  const sc = getScenario(state.scenarioId);
  state.slots = Object.fromEntries(sc.nodes.filter((n) => !n.fixed).map((n) => [n.id, n.expects]));
  state.edges = sc.requiredEdges.map(([a, b]) => [a, b]);
  return state;
}

export function placePartInSlot(state, slotId, partType) {
  const sc = getScenario(state.scenarioId);
  if (getNode(sc, slotId).fixed) throw new Error(`"${slotId}" is fixed and cannot be changed`);
  if (!sc.nodes.some((n) => n.expects === partType)) throw new Error(`Unknown part type: ${partType}`);
  state.slots[slotId] = partType;
  return state;
}

export function clearSlot(state, slotId) {
  const sc = getScenario(state.scenarioId);
  if (getNode(sc, slotId).fixed) throw new Error(`"${slotId}" is fixed and cannot be cleared`);
  state.slots[slotId] = null;
  return state;
}

export function toggleEdge(state, fromId, toId) {
  const sc = getScenario(state.scenarioId);
  getNode(sc, fromId);
  getNode(sc, toId);
  if (fromId === toId) throw new Error('A node cannot be linked to itself');
  const i = state.edges.findIndex((e) => sameEdge(sc, e, [fromId, toId]));
  if (i >= 0) state.edges.splice(i, 1);
  else state.edges.push([fromId, toId]);
  return state;
}

/** `key` may be a part type ('ups') or a node id ('slot_ups_a'). */
export function getComponentInfo(scenarioId, key) {
  const sc = getScenario(scenarioId);
  const node = sc.nodes.find((n) => n.id === key);
  const type = node ? node.expects ?? node.type : key;
  return sc.parts[type]?.info ?? null;
}

/* ------------------------------------------------------------------ */
/* Simulation                                                          */
/* ------------------------------------------------------------------ */

const label = (sc, id) => getNode(sc, id).label;
const isPresent = (state, node) => node.fixed || state.slots[node.id] === node.expects;

/** Nodes reachable from `sources`. Offline, empty and wrong-part nodes do not conduct. */
function reach(sc, state, sources, offline, canTransit = () => true) {
  const live = new Set(sc.nodes.filter((n) => isPresent(state, n) && !offline.has(n.id)).map((n) => n.id));
  const seen = new Set(sources.filter((id) => live.has(id)));
  const queue = [...seen];
  while (queue.length) {
    const id = queue.shift();
    if (!sources.includes(id) && !canTransit(id)) continue;
    for (const [a, b] of state.edges) {
      const next = a === id ? b : (!sc.directed && b === id ? a : null);
      if (next && live.has(next) && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

const feedersOf = (state, id) => state.edges.filter(([, to]) => to === id).map(([from]) => from);

function crossTies(sc, state) {
  return state.edges.filter(([a, b]) => {
    const sa = getNode(sc, a).side;
    const sb = getNode(sc, b).side;
    return sa && sb && sa !== sb;
  });
}

const crossTieMessage = (sc, [a, b]) =>
  `Illegal A/B cross-tie: ${label(sc, a)} -> ${label(sc, b)}. Tying Bus A to Bus B upstream of the dual-corded loads ` +
  'creates a common-mode fault domain: one short circuit, bad transfer or operator error can take down both sides.';

function simulatePower(sc, state, flt, offline, out) {
  const ids = (type) => sc.nodes.filter((n) => n.type === type).map((n) => n.id);
  const energized = reach(sc, state, [...ids('util'), ...ids('gen')], offline);
  const genBacked = reach(sc, state, ids('gen'), offline);
  const conditioned = reach(sc, state, ['slot_ups_a', 'slot_ups_b'].filter((id) => energized.has(id)), offline);
  out.energized = [...energized];

  const liveFeeds = (load, type, ok) => feedersOf(state, load).filter((id) => {
    const n = getNode(sc, id);
    return n.expects === type && ok.has(id);
  });
  const rackFeeds = liveFeeds('load_rack', 'pdu', conditioned);
  const coolFeeds = liveFeeds('load_cooling', 'mcc', energized).filter((id) => genBacked.has(id));
  out.loads = {
    load_rack: { powered: rackFeeds.length > 0, feeds: rackFeeds },
    load_cooling: { powered: coolFeeds.length > 0, feeds: coolFeeds },
  };
  if (!rackFeeds.length) out.failures.push('Server rack dark: no energized UPS -> PDU path reaches either PSU.');
  if (!coolFeeds.length) {
    out.failures.push('Cooling plant down: no energized, generator-backed MSB -> MCC path. ' +
      'A single cooling MCC (no independent MCC-B) is a single point of failure.');
  }
  for (const tie of crossTies(sc, state)) out.failures.push(crossTieMessage(sc, tie));
  if (flt.id === 'util_a_blackout') {
    if (energized.has('slot_msb_a') && genBacked.has('slot_msb_a')) {
      out.notes.push('UPS-A rides through on battery while Gen A starts and ATS-A transfers.');
    } else {
      out.failures.push('Bus A never recovers: Gen A must reach MSB-A through ATS-A, or UPS-A batteries run flat.');
    }
  }
}

function simulateCooling(sc, state, flt, offline, out) {
  const restart = flt.id === 'power_transfer_restart';
  const effOffline = new Set(offline);
  if (flt.id !== 'winter_economizer') effOffline.add('slot_econ');
  let sources = ['slot_ct1', 'slot_ct2'];
  if (restart) {
    // The tank only helps if a chiller path charged it before the outage.
    const charged = reach(sc, state, sources, new Set(['slot_econ'])).has('slot_buffer');
    sources = charged ? ['slot_buffer'] : [];
  }
  const cooled = reach(sc, state, sources, effOffline);
  out.energized = [...cooled];
  const feeds = feedersOf(state, 'load_aisle').filter((id) => getNode(sc, id).expects === 'crah_ups' && cooled.has(id));
  out.loads = { load_aisle: { powered: feeds.length > 0, feeds } };
  if (feeds.length) {
    if (restart) out.notes.push('Stored chilled water carries the hall while the chillers restart.');
    return;
  }

  if (restart) {
    const missing = ['slot_buffer', 'slot_chwp_ups'].filter((id) => !isPresent(state, getNode(sc, id)));
    if (missing.includes('slot_buffer')) out.failures.push('Missing CHW Buffer Tank: there is no stored cold to ride through the chiller restart.');
    if (missing.includes('slot_chwp_ups')) out.failures.push('Missing UPS-backed CHW pumps: stored water cannot circulate while power transfers.');
    out.failures.push('Server hall overheats before chillers restart (typically 3–5+ minutes). ' +
      'The buffer tank, UPS-backed CHW pumps and UPS-backed CRAHs must all be present and connected.');
  } else if (flt.id === 'crah1_loss') {
    out.failures.push('No airflow: an N+1 standby CRAH-2 must be connected from the CHW pumps to the hall.');
  } else if (flt.id === 'chiller1_maint') {
    out.failures.push('No chilled water: N+1 Chiller-2 needs a tower and condenser pump, and must feed the CHW loop.');
  } else if (flt.id === 'winter_economizer') {
    out.failures.push('Free cooling fails: the economizer HX must bridge the condenser loop to the CHW loop.');
  } else {
    out.failures.push('No complete path from heat rejection through the CHW loop to the server hall.');
  }
}

function simulateNetwork(sc, state, flt, offline, out) {
  const viaSwitch = (id) => getNode(sc, id).expects === 'ot_switch';
  const path = (from, to) => reach(sc, state, [from], offline, viaSwitch).has(to);
  const bms = path('dev_crah_bacnet', 'slot_bms_ctrl');
  const epms = path('dev_relays_ptp', 'slot_epms_srv');
  out.loads = { bms: { powered: bms, feeds: [] }, epms: { powered: epms, feeds: [] } };
  out.energized = [...reach(sc, state, ['slot_otsw_a', 'slot_otsw_b'], offline, viaSwitch)];
  if (!bms) out.failures.push('BMS offline: no OT switch path from the mechanical field devices to the BMS controller. Dual-home both ends to Switch A and B.');
  if (!epms) out.failures.push('EPMS offline: no OT switch path from the relays/meters to the SOE historian. Dual-home both ends to Switch A and B.');

  if (flt.id === 'normal') {
    const remote = reach(sc, state, ['slot_otsw_a', 'slot_otsw_b'], offline,
      (id) => viaSwitch(id) || getNode(sc, id).expects === 'ot_firewall').has('dev_corp_it');
    if (!remote) out.failures.push('Remote Operations unreachable: connect the OT switches to Enterprise IT through the OT Firewall.');
  }
  if (flt.id === 'corp_broadcast_storm') {
    for (const [a, b] of state.edges) {
      if (a !== 'dev_corp_it' && b !== 'dev_corp_it') continue;
      const other = a === 'dev_corp_it' ? b : a;
      if (other !== 'slot_ot_fw') {
        out.failures.push(`OT Firewall bypassed: ${label(sc, other)} connects directly to Enterprise IT, so the storm (and any attacker) reaches OT.`);
      }
    }
  }
}

const SIMULATORS = { power_2n: simulatePower, cooling_loop: simulateCooling, bms_epms_net: simulateNetwork };

export function simulateFault(state, faultId) {
  const sc = getScenario(state.scenarioId);
  const flt = sc.faults.find((f) => f.id === faultId);
  if (!flt) throw new Error(`Unknown fault "${faultId}" in scenario ${sc.id}`);
  const offline = new Set(flt.offline);
  const out = { faultId, label: flt.label, offline: [...offline], energized: [], loads: {}, failures: [], notes: [] };
  SIMULATORS[sc.id](sc, state, flt, offline, out);
  out.passed = out.failures.length === 0;
  return out;
}

/* ------------------------------------------------------------------ */
/* Grading                                                             */
/* ------------------------------------------------------------------ */

function designErrors(sc, state) {
  const errors = [];
  for (const n of sc.nodes.filter((x) => !x.fixed)) {
    const placed = state.slots[n.id];
    if (!placed) errors.push(`${n.label} is empty: place a ${sc.parts[n.expects].label}.`);
    else if (placed !== n.expects) errors.push(`${n.label} holds the wrong part: it needs a ${sc.parts[n.expects].label}.`);
  }
  for (const e of sc.requiredEdges) {
    if (!hasEdge(sc, state.edges, e)) errors.push(`Missing link: ${label(sc, e[0])} -> ${label(sc, e[1])}.`);
  }

  const allowed = [...sc.requiredEdges, ...sc.optionalEdges];
  const ties = sc.id === 'power_2n' ? crossTies(sc, state) : [];
  for (const e of state.edges) {
    if (hasEdge(sc, allowed, e)) continue;
    if (ties.includes(e)) errors.push(crossTieMessage(sc, e));
    else errors.push(`Invalid link: ${label(sc, e[0])} -> ${label(sc, e[1])} bypasses or misorders the intended architecture.`);
  }

  if (sc.id === 'power_2n') {
    const sides = feedersOf(state, 'load_rack').map((id) => getNode(sc, id).side);
    for (const s of ['A', 'B']) {
      if (sides.length > 1 && sides.every((x) => x === s)) {
        errors.push(`Both server rack cords are on Bus ${s}: PSU-A and PSU-B must come from independent sides.`);
      }
    }
    if (!isPresent(state, getNode(sc, 'slot_mcc_b'))) {
      errors.push('MCC-B is missing: a single cooling MCC is a single point of failure for the whole hall.');
    }
  }
  return errors;
}

export function gradeScenario(state) {
  const sc = getScenario(state.scenarioId);
  const faults = Object.fromEntries(sc.faults.map((f) => [f.id, simulateFault(state, f.id)]));
  const design = designErrors(sc, state);
  const errors = [...new Set([...design, ...Object.values(faults).flatMap((r) => r.failures)])];
  const survived = Object.values(faults).filter((r) => r.passed).length;
  const passed = errors.length === 0;
  return {
    passed,
    errors,
    faults,
    survived,
    totalFaults: sc.faults.length,
    summary: passed
      ? `Passed: the design survives all ${sc.faults.length} chaos scenarios.`
      : `Not yet: ${survived}/${sc.faults.length} chaos scenarios survived, ${errors.length} issue(s) to fix.`,
  };
}
