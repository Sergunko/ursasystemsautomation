// DOM-free North-American style Ladder Logic Scan Engine & Cross-Reference Analyzer

export function createDefaultProgram() {
  return [
    {
      id: 'rung0',
      comment: 'Safety Relay Aux (Monitoring Only) + Physical NC Stop (uses XIC!) + VFD Healthy -> Permissives',
      nodes: [
        { type: 'XIC', tag: 'Safety_Relay_OK' },
        { type: 'XIC', tag: 'PB_Stop_NC' },
        { type: 'XIO', tag: 'VFD_Faulted' },
        { type: 'OTE', tag: 'Permissives_OK' }
      ]
    },
    {
      id: 'rung1',
      comment: 'Non-Retentive Start/Stop Seal-In (OTE clears at prescan on power cycle)',
      nodes: [
        { type: 'XIC', tag: 'Permissives_OK' },
        {
          type: 'BRANCH',
          legs: [
            [{ type: 'XIC', tag: 'PB_Start_NO' }],
            [{ type: 'XIC', tag: 'Conv_Run_Cmd' }]
          ]
        },
        { type: 'XIO', tag: 'Jam_Timer.DN' },
        { type: 'OTE', tag: 'Conv_Run_Cmd' }
      ]
    },
    {
      id: 'rung2',
      comment: 'Photoeye Jam Detection (TON 4000 ms) — trips Jam_Timer.DN if PE_01 stays blocked',
      nodes: [
        { type: 'XIC', tag: 'Conv_Run_Cmd' },
        { type: 'XIC', tag: 'PE_01_Blocked' },
        { type: 'TON', tag: 'Jam_Timer', preset: 4000 }
      ]
    },
    {
      id: 'rung3',
      comment: 'Rising-Edge Package Counter (CTU counts each box breaking PE_01)',
      nodes: [
        { type: 'XIC', tag: 'PE_01_Blocked' },
        { type: 'CTU', tag: 'Box_Counter', preset: 100 }
      ]
    }
  ];
}

export function createStarterBrokenSealInProgram() {
  return [
    {
      id: 'rung0',
      comment: 'MISSION 1: Fix the NC Stop instruction trap (XIO -> XIC) and add a Conv_Run_Cmd seal-in branch!',
      nodes: [
        { type: 'XIC', tag: 'Safety_Relay_OK' },
        { type: 'XIO', tag: 'PB_Stop_NC' },
        { type: 'XIO', tag: 'VFD_Faulted' },
        { type: 'OTE', tag: 'Permissives_OK' }
      ]
    },
    {
      id: 'rung1',
      comment: 'Add a parallel BRANCH around PB_Start_NO using XIC Conv_Run_Cmd so the motor stays running!',
      nodes: [
        { type: 'XIC', tag: 'Permissives_OK' },
        { type: 'XIC', tag: 'PB_Start_NO' },
        { type: 'OTE', tag: 'Conv_Run_Cmd' }
      ]
    }
  ];
}

export function createStarterNoJamTimerProgram() {
  const prog = createDefaultProgram();
  // Remove Rung 2 (Jam_Timer TON) so user builds it!
  return [
    prog[0],
    prog[1],
    {
      id: 'rung2',
      comment: 'MISSION 5: Add Conv_Run_Cmd (XIC), PE_01_Blocked (XIC), and TON Jam_Timer (4000 ms)!',
      nodes: [
        { type: 'XIC', tag: 'Conv_Run_Cmd' }
      ]
    },
    prog[3]
  ];
}

export function cloneRungs(rungs) {
  return JSON.parse(JSON.stringify(rungs));
}

export function getBoolTag(state, tag) {
  if (!tag) return false;
  if (tag.includes('.')) {
    const [base, rawProp] = tag.split('.');
    const prop = (rawProp || '').toLowerCase();
    if (state.timers && state.timers[base]) {
      return Boolean(state.timers[base][prop]);
    }
    if (state.counters && state.counters[base]) {
      return Boolean(state.counters[base][prop]);
    }
    return false;
  }
  // A tag used as ONS storage reads as that storage bit
  if (state.onsBits && state.onsBits[tag] !== undefined) return state.onsBits[tag];
  return Boolean(state.bools && state.bools[tag]);
}

export const COMPARE_TYPES = new Set(['EQU', 'GRT', 'LES', 'GEQ', 'LEQ']);

export function isNumericLiteral(value) {
  return String(value).trim() !== '' && Number.isFinite(Number(value));
}

// Numeric operand: REAL tag, timer/counter .ACC / .PRESET (.PRE), or a literal. Unknown tags read 0.
export function getNumericTag(state, tag) {
  if (typeof tag === 'number') return tag;
  if (!tag) return 0;
  if (state.reals && state.reals[tag] !== undefined) return Number(state.reals[tag]) || 0;
  if (isNumericLiteral(tag)) return Number(tag);
  const [base, rawProp] = String(tag).split('.');
  const member = (rawProp || '').toLowerCase();
  const prop = member === 'pre' ? 'preset' : member;
  if (prop !== 'acc' && prop !== 'preset') return 0;
  const src = (state.timers && state.timers[base]) || (state.counters && state.counters[base]);
  return Number(src && src[prop]) || 0;
}

function compareValues(type, a, b) {
  if (type === 'GRT') return a > b;
  if (type === 'LES') return a < b;
  if (type === 'GEQ') return a >= b;
  if (type === 'LEQ') return a <= b;
  return a === b;
}

export function setBoolTag(state, tag, value) {
  if (!tag || tag.includes('.')) return;
  if (!state.bools) state.bools = {};
  state.bools[tag] = Boolean(value);
}

function ensureTimer(state, tag, preset) {
  if (!state.timers) state.timers = {};
  if (!state.timers[tag]) {
    state.timers[tag] = { preset: Number(preset) || 1000, acc: 0, en: false, tt: false, dn: false };
  } else if (preset !== undefined && preset !== null) {
    state.timers[tag].preset = Number(preset);
  }
  return state.timers[tag];
}

function ensureCounter(state, tag, preset) {
  if (!state.counters) state.counters = {};
  if (!state.counters[tag]) {
    state.counters[tag] = { preset: Number(preset) || 10, acc: 0, cu: false, dn: false, prevIn: false };
  } else if (preset !== undefined && preset !== null) {
    state.counters[tag].preset = Number(preset);
  }
  return state.counters[tag];
}

// Prescan clears non-retentive OTE coils and resets TON/TOF timers (OTL retentive bits survive!)
export function prescanProgram(rungs, state) {
  function walk(nodes) {
    for (const node of nodes) {
      if (node.type === 'BRANCH') {
        for (const leg of node.legs) walk(leg);
      } else if (node.type === 'OTE') {
        setBoolTag(state, node.tag, false);
      } else if (node.type === 'TON' || node.type === 'TOF') {
        const t = ensureTimer(state, node.tag, node.preset);
        t.acc = 0; t.en = false; t.tt = false; t.dn = false;
      }
    }
  }
  for (const r of rungs) walk(r.nodes);
  state.onsBits = {};
}

export function evalProgram(rungs, state, dtMs) {
  const powerMap = {};

  function evalNodes(nodes, inPower, pathPrefix) {
    let power = Boolean(inPower);
    const segStates = [];

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const key = `${pathPrefix}.${i}`;
      const powerBefore = power;

      if (node.type === 'XIC') {
        const val = getBoolTag(state, node.tag);
        const condTrue = Boolean(val);
        power = powerBefore && condTrue;
        powerMap[key] = { powerBefore, condTrue, powerAfter: power };
      } else if (node.type === 'XIO') {
        const val = getBoolTag(state, node.tag);
        const condTrue = !val;
        power = powerBefore && condTrue;
        powerMap[key] = { powerBefore, condTrue, powerAfter: power };
      } else if (node.type === 'ONS') {
        if (!state.onsBits) state.onsBits = {};
        const prev = Boolean(state.onsBits[node.tag]);
        power = powerBefore && !prev; // TRUE for exactly one scan on the rising rung-in edge
        state.onsBits[node.tag] = powerBefore;
        powerMap[key] = { powerBefore, condTrue: power, powerAfter: power };
      } else if (COMPARE_TYPES.has(node.type)) {
        const sourceB = typeof node.sourceB === 'number' ? node.sourceB : getNumericTag(state, String(node.sourceB));
        const condTrue = compareValues(node.type, getNumericTag(state, node.tag), sourceB);
        power = powerBefore && condTrue;
        powerMap[key] = { powerBefore, condTrue, powerAfter: power };
      } else if (node.type === 'OTE') {
        setBoolTag(state, node.tag, powerBefore);
        power = powerBefore;
        powerMap[key] = { powerBefore, condTrue: powerBefore, powerAfter: power };
      } else if (node.type === 'OTL') {
        if (powerBefore) setBoolTag(state, node.tag, true);
        power = powerBefore;
        powerMap[key] = { powerBefore, condTrue: getBoolTag(state, node.tag), powerAfter: power };
      } else if (node.type === 'OTU') {
        if (powerBefore) setBoolTag(state, node.tag, false);
        power = powerBefore;
        powerMap[key] = { powerBefore, condTrue: powerBefore, powerAfter: power };
      } else if (node.type === 'TON') {
        const t = ensureTimer(state, node.tag, node.preset);
        if (powerBefore) {
          t.en = true;
          t.acc = Math.min(t.preset, t.acc + dtMs);
          t.dn = t.acc >= t.preset;
          t.tt = !t.dn;
        } else {
          t.en = false;
          t.tt = false;
          t.dn = false;
          t.acc = 0;
        }
        power = powerBefore;
        powerMap[key] = { powerBefore, condTrue: t.en, done: t.dn, powerAfter: power };
      } else if (node.type === 'TOF') {
        const t = ensureTimer(state, node.tag, node.preset);
        if (powerBefore) {
          t.en = true;
          t.tt = false;
          t.dn = true;
          t.acc = 0;
        } else {
          t.en = false;
          if (t.dn) {
            t.acc = Math.min(t.preset, t.acc + dtMs);
            if (t.acc >= t.preset) {
              t.dn = false;
              t.tt = false;
            } else {
              t.tt = true;
            }
          } else {
            t.tt = false;
          }
        }
        power = powerBefore;
        powerMap[key] = { powerBefore, condTrue: t.dn, done: t.dn, powerAfter: power };
      } else if (node.type === 'CTU') {
        const c = ensureCounter(state, node.tag, node.preset);
        c.cu = powerBefore;
        if (powerBefore && !c.prevIn) {
          c.acc += 1;
        }
        c.prevIn = powerBefore;
        c.dn = c.acc >= c.preset;
        power = powerBefore;
        powerMap[key] = { powerBefore, condTrue: c.cu, done: c.dn, powerAfter: power };
      } else if (node.type === 'RES') {
        if (powerBefore) {
          if (state.timers && state.timers[node.tag]) {
            const t = state.timers[node.tag];
            t.acc = 0; t.en = false; t.tt = false; t.dn = false;
          }
          if (state.counters && state.counters[node.tag]) {
            const c = state.counters[node.tag];
            c.acc = 0; c.cu = false; c.dn = false;
          }
        }
        power = powerBefore;
        powerMap[key] = { powerBefore, condTrue: powerBefore, powerAfter: power };
      } else if (node.type === 'BRANCH') {
        let anyLegTrue = false;
        for (let li = 0; li < node.legs.length; li++) {
          const legOut = evalNodes(node.legs[li], powerBefore, `${key}.L${li}`);
          if (legOut) anyLegTrue = true;
        }
        power = anyLegTrue;
        powerMap[key] = { powerBefore, condTrue: anyLegTrue, powerAfter: power };
      }
      segStates.push(power);
    }
    return power;
  }

  for (let rIdx = 0; rIdx < rungs.length; rIdx++) {
    const out = evalNodes(rungs[rIdx].nodes, true, `R${rIdx}`);
    powerMap[`R${rIdx}`] = out;
  }

  return powerMap;
}

const DESTRUCTIVE_TYPES = new Set(['OTE', 'OTL', 'OTU', 'TON', 'TOF', 'CTU', 'RES', 'ONS']);

export function buildCrossReference(rungs) {
  const map = {};
  function add(tag, rungIdx, type) {
    // Literal compare operands are constants, not tags
    if (!tag || typeof tag !== 'string' || isNumericLiteral(tag)) return;
    const baseTag = tag.split('.')[0];
    if (!map[baseTag]) {
      map[baseTag] = { tag: baseTag, refs: [], destructiveCount: 0, hasDoubleCoil: false, hasMixedLatch: false, hasDuplicateOns: false };
    }
    const destructive = DESTRUCTIVE_TYPES.has(type);
    map[baseTag].refs.push({ rungIdx, type, fullTag: tag, destructive });
    if (destructive) map[baseTag].destructiveCount += 1;
  }
  function walk(nodes, rIdx) {
    for (const n of nodes) {
      if (n.type === 'BRANCH') {
        for (const leg of n.legs) walk(leg, rIdx);
      } else {
        add(n.tag, rIdx, n.type);
        if (COMPARE_TYPES.has(n.type)) add(n.sourceB, rIdx, n.type);
      }
    }
  }
  rungs.forEach((r, idx) => walk(r.nodes, idx));

  for (const entry of Object.values(map)) {
    const ote = entry.refs.filter(r => r.type === 'OTE').length;
    const latch = entry.refs.filter(r => r.type === 'OTL' || r.type === 'OTU').length;
    entry.hasDoubleCoil = ote > 1;
    entry.hasMixedLatch = ote > 0 && latch > 0;
    entry.hasDuplicateOns = entry.refs.filter(r => r.type === 'ONS').length > 1;
  }
  return map;
}
