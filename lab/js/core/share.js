// DOM-free shareable-URL state: encode/decode/apply (browser + Node.js)
import { cloneRungs } from './ladder.js';
import { createSimulationStore } from './store.js';

const MAX_ENCODED_LENGTH = 24000;
const MAX_RUNGS = 100;
const MAX_NODES = 100;
const MAX_LEGS = 20;
const SCENES = ['sorter', 'tank', 'dumper', 'wiring', 'quest', 'datacenter', 'manufacturing'];
const DEVICE_IDS = ['plc', 'rio', 'vfd1', 'vfd2'];
const NODE_TYPES = new Set([
  'XIC', 'XIO', 'ONS', 'OTE', 'OTL', 'OTU', 'TON', 'TOF', 'CTU', 'RES',
  'EQU', 'GRT', 'LES', 'GEQ', 'LEQ', 'BRANCH',
]);
const COMPARE = new Set(['EQU', 'GRT', 'LES', 'GEQ', 'LEQ']);
const SAFE_TAG = /^[A-Za-z0-9_.\-]{1,40}$/;
const SAFE_ID = /^[A-Za-z0-9_\-]{1,40}$/;
// IP/mask may be mistyped (that is part of some exercises) but never carry markup
const SAFE_ADDRESS = /^[^<>"'&`]{0,40}$/;

// Names such as __proto__ or constructor would collide with object internals in the tag tables
const isSafeTag = tag => typeof tag === 'string' && SAFE_TAG.test(tag) &&
  tag.split('.').every(part => !(part in Object.prototype) && part !== 'prototype');

const isObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let b64;
  if (typeof btoa === 'function') {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    b64 = btoa(binary);
  } else {
    b64 = Buffer.from(bytes).toString('base64');
  }
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded) {
  let b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
  b64 += '='.repeat((4 - (b64.length % 4)) % 4);
  const bytes = typeof atob === 'function'
    ? Uint8Array.from(atob(b64), c => c.charCodeAt(0))
    : Uint8Array.from(Buffer.from(b64, 'base64'));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function encodeShareState(sim) {
  const defaults = createSimulationStore().plc.bools;
  const tags = {};
  for (const [tag, value] of Object.entries(sim.plc.bools)) {
    if (!Object.hasOwn(defaults, tag) && isSafeTag(tag)) tags[tag] = value ? 1 : 0;
  }
  const pack = d => [d.ip, d.mask, d.cableConnected ? 1 : 0];
  const net = { lap: pack(sim.net.laptop) };
  for (const id of DEVICE_IDS) net[id] = pack(sim.net.devices[id]);

  return toBase64Url(JSON.stringify({
    v: 1,
    ex: sim.mission.activeId,
    sc: sim.ui.scene,
    hz: sim.vfd.targetHz,
    r: sim.rungs,
    net,
    tags,
  }));
}

// Returns a clean copy containing only known fields, or null if the node is invalid
function readNode(node, inBranch) {
  if (!isObject(node) || !NODE_TYPES.has(node.type)) return null;

  if (node.type === 'BRANCH') {
    if (inBranch || !Array.isArray(node.legs) || node.legs.length < 1 || node.legs.length > MAX_LEGS) return null;
    const legs = node.legs.map(leg => readNodes(leg, true));
    return legs.includes(null) ? null : { type: 'BRANCH', legs };
  }

  if (!isSafeTag(node.tag)) return null;
  const out = { type: node.type, tag: node.tag };
  if (node.preset !== undefined) {
    if (!Number.isFinite(node.preset) || node.preset < 0) return null;
    out.preset = node.preset;
  }
  if (COMPARE.has(node.type)) {
    if (!Number.isFinite(node.sourceB) && !isSafeTag(node.sourceB)) return null;
    out.sourceB = node.sourceB;
  }
  return out;
}

function readNodes(nodes, inBranch) {
  if (!Array.isArray(nodes) || nodes.length > MAX_NODES) return null;
  const out = nodes.map(n => readNode(n, inBranch));
  return out.includes(null) ? null : out;
}

function readRung(rung, index) {
  if (!isObject(rung)) return null;
  const nodes = readNodes(rung.nodes, false);
  if (!nodes) return null;
  if (rung.comment !== undefined && typeof rung.comment !== 'string') return null;
  const id = typeof rung.id === 'string' && SAFE_ID.test(rung.id) ? rung.id : `rung${index}`;
  const out = { id, nodes };
  // Comments are free text; the editor renders them with textContent only
  if (rung.comment !== undefined) out.comment = rung.comment.slice(0, 200);
  return out;
}

function readAddress(entry) {
  if (!Array.isArray(entry) || entry.length !== 3) return null;
  const [ip, mask, cable] = entry;
  if (typeof ip !== 'string' || !SAFE_ADDRESS.test(ip)) return null;
  if (typeof mask !== 'string' || !SAFE_ADDRESS.test(mask)) return null;
  if (cable !== 0 && cable !== 1) return null;
  return { ip, mask, cableConnected: cable === 1 };
}

export function decodeShareState(encoded) {
  try {
    if (typeof encoded !== 'string' || encoded.length === 0 || encoded.length > MAX_ENCODED_LENGTH) return null;
    if (!/^[A-Za-z0-9_\-]+$/.test(encoded)) return null;

    const data = JSON.parse(fromBase64Url(encoded));
    if (!isObject(data) || data.v !== 1) return null;
    if (typeof data.ex !== 'string' || !SAFE_ID.test(data.ex)) return null;
    if (!SCENES.includes(data.sc)) return null;
    if (!Number.isFinite(data.hz) || data.hz < 0 || data.hz > 400) return null;

    if (!Array.isArray(data.r) || data.r.length > MAX_RUNGS) return null;
    const rungs = data.r.map(readRung);
    if (rungs.includes(null)) return null;

    if (!isObject(data.net)) return null;
    const net = { laptop: readAddress(data.net.lap) };
    for (const id of DEVICE_IDS) net[id] = readAddress(data.net[id]);
    if (Object.values(net).includes(null)) return null;

    const customTags = {};
    if (data.tags !== undefined) {
      if (!isObject(data.tags)) return null;
      for (const [tag, value] of Object.entries(data.tags)) {
        if (!isSafeTag(tag) || tag.includes('.') || (value !== 0 && value !== 1)) return null;
        customTags[tag] = value === 1;
      }
    }

    return { exerciseId: data.ex, scene: data.sc, targetHz: data.hz, rungs, net, customTags };
  } catch {
    return null;
  }
}

// Expects the output of decodeShareState
export function applyShareState(sim, decoded) {
  sim.ui.scene = decoded.scene;
  sim.vfd.targetHz = decoded.targetHz;
  sim.rungs = cloneRungs(decoded.rungs);
  Object.assign(sim.plc.bools, decoded.customTags);
  Object.assign(sim.net.laptop, decoded.net.laptop);
  for (const id of DEVICE_IDS) Object.assign(sim.net.devices[id], decoded.net[id]);
}
