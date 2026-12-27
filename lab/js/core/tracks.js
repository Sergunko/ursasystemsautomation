// DOM-free industry track catalog: groups the training labs by career path
export const INDUSTRY_TRACKS = [
  {
    id: 'core',
    title: 'Core Controls & Electrical',
    badge: 'START HERE',
    summary: 'Universal plant-floor skills: NC stop & seal-in, VFD 60 Hz diagnostics, Cat-3 E-Stop, LOTO & IR testing, 4–20 mA loops, EtherNet/IP, and 3-phase brake-motor wiring.',
  },
  {
    id: 'warehouse',
    title: 'Warehouse & Intralogistics',
    badge: 'MATERIAL HANDLING',
    summary: 'High-speed fulfillment conveyors, 90° right-angle transfers, photoeye jam timers, cart dumper pull-cord guarding, and barcode sorter no-read / multi-read / jackpot troubleshooting.',
  },
  {
    id: 'datacenter',
    title: 'Data Center Critical Cooling',
    badge: 'BMS / COOLING',
    summary: 'Mission-critical N+1 CRAH lead/standby airflow failover, cold-aisle supply air high-temp alarms, and cooling tower basin make-up & condenser fan staging.',
  },
  {
    id: 'manufacturing',
    title: 'Discrete Manufacturing',
    badge: 'ASSEMBLY & QC',
    summary: 'Automated part sensing, machine-vision pass/fail inspection, pneumatic bad-part reject pulse stretching, and good-part batch counting.',
  },
  {
    id: 'process',
    title: 'Process, Water & Utilities',
    badge: 'TANKS & ALARMS',
    summary: 'Float-switch pump-down hysteresis, analog high-level comparison alarms, and two-timer 1 Hz stacklight alarm oscillators.',
  },
];

const TRACK_LABS = {
  core: ['m1_sealin', 'm2_network', 'm3_vfd60hz', 'm4_discrepancy', 'm6_irtest', 'm7_analog420', 'm11_motor_wiring'],
  warehouse: ['m0_commission', 'm_divert', 'm5_jamtimer', 'm10_safety_dumper', 'm12_sorter_quest'],
  datacenter: ['m13_crah_failover', 'm14_cooling_tower'],
  manufacturing: ['m15_mfg_reject'],
  process: ['m8_pumptank', 'm9_flasher'],
};

// Exercise ID -> track ID ('free' sandbox belongs to every track)
export const MISSION_TRACK_MAP = {
  free: 'all',
  ...Object.fromEntries(
    Object.entries(TRACK_LABS).flatMap(([track, ids]) => ids.map(id => [id, track])),
  ),
};

export const TOTAL_LAB_COUNT = 17;

// Returns the track ID, 'all' for the sandbox, or null for an unknown exercise
export function getTrackForMission(id) {
  return Object.hasOwn(MISSION_TRACK_MAP, id) ? MISSION_TRACK_MAP[id] : null;
}
