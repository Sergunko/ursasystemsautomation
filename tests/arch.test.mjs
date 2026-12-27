import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SCENARIOS, createArchState, applyReferenceSolution, resetStarterState,
  placePartInSlot, clearSlot, toggleEdge, getComponentInfo, simulateFault, gradeScenario,
} from '../arch/js/arch-core.js';

const solved = (id) => applyReferenceSolution(createArchState(id));
const mentions = (list, re) => assert.ok(list.some((m) => re.test(m)), `expected ${re} in:\n${list.join('\n')}`);

test('exports the three scenarios', () => {
  assert.deepEqual(SCENARIOS.map((s) => s.id), ['power_2n', 'cooling_loop', 'bms_epms_net']);
});

for (const sc of SCENARIOS) {
  test(`${sc.id}: starter fails, reference passes every fault, reset restores starter`, () => {
    const state = createArchState(sc.id);
    const starter = structuredClone(state);
    assert.equal(gradeScenario(state).passed, false);

    applyReferenceSolution(state);
    const grade = gradeScenario(state);
    assert.equal(grade.passed, true, grade.errors.join('\n'));
    for (const f of sc.faults) {
      const result = simulateFault(state, f.id);
      assert.equal(result.passed, true, `${f.id}: ${result.failures.join('; ')}`);
    }

    resetStarterState(state);
    assert.deepEqual(state, starter);
  });

  test(`${sc.id}: every node has complete component info`, () => {
    for (const node of sc.nodes) {
      const meta = getComponentInfo(sc.id, node.id);
      for (const key of ['title', 'subtitle', 'why', 'trap', 'interviewTip']) {
        assert.ok(meta?.[key], `${node.id} is missing info.${key}`);
      }
    }
  });
}

test('power: a single cooling MCC (no MCC-B) fails on MSB-A fault', () => {
  const state = clearSlot(solved('power_2n'), 'slot_mcc_b');
  const result = simulateFault(state, 'msb_a_fault');
  assert.equal(result.passed, false);
  assert.equal(result.loads.load_rack.powered, true);
  assert.equal(result.loads.load_cooling.powered, false);
  mentions(gradeScenario(state).errors, /single point of failure/);
});

test('power: cross-tying Bus A into Bus B is rejected as a common-mode fault domain', () => {
  const state = toggleEdge(solved('power_2n'), 'slot_msb_a', 'slot_ups_b');
  const grade = gradeScenario(state);
  assert.equal(grade.passed, false);
  mentions(grade.errors, /common-mode fault domain/);
});

test('power: both rack cords on Bus A is rejected', () => {
  const state = solved('power_2n');
  toggleEdge(state, 'slot_pdu_b', 'load_rack');
  toggleEdge(state, 'slot_ups_a', 'load_rack');
  const grade = gradeScenario(state);
  assert.equal(grade.passed, false);
  mentions(grade.errors, /Both server rack cords are on Bus A/);
  assert.equal(simulateFault(state, 'msb_a_fault').loads.load_rack.powered, false);
});

test('power: without Gen A, Bus A never recovers from a utility blackout', () => {
  const state = toggleEdge(solved('power_2n'), 'gen_a', 'slot_ats_a');
  mentions(simulateFault(state, 'util_a_blackout').failures, /Gen A/);
});

test('cooling: missing buffer tank fails the chiller restart', () => {
  const state = clearSlot(solved('cooling_loop'), 'slot_buffer');
  const result = simulateFault(state, 'power_transfer_restart');
  assert.equal(result.passed, false);
  mentions(result.failures, /Missing CHW Buffer Tank/);
});

test('cooling: missing UPS-backed CHW pumps fails the chiller restart', () => {
  const state = clearSlot(solved('cooling_loop'), 'slot_chwp_ups');
  const result = simulateFault(state, 'power_transfer_restart');
  assert.equal(result.passed, false);
  mentions(result.failures, /Missing UPS-backed CHW pumps/);
});

test('cooling: N+1 and economizer gaps are caught', () => {
  const cases = [
    ['slot_crah2', 'crah1_loss'],
    ['slot_ch2', 'chiller1_maint'],
    ['slot_econ', 'winter_economizer'],
  ];
  for (const [slotId, faultId] of cases) {
    const state = clearSlot(solved('cooling_loop'), slotId);
    assert.equal(simulateFault(state, faultId).passed, false, faultId);
  }
});

test('network: single-homed OT network fails on Switch A failure', () => {
  const state = solved('bms_epms_net');
  for (const n of ['dev_crah_bacnet', 'dev_relays_ptp', 'slot_bms_ctrl', 'slot_epms_srv']) {
    toggleEdge(state, n, 'slot_otsw_b');
  }
  assert.equal(simulateFault(state, 'normal').passed, true);
  const result = simulateFault(state, 'switch_a_fail');
  assert.equal(result.passed, false);
  mentions(result.failures, /Dual-home/);
});

test('network: direct Corporate IT link bypassing the OT Firewall fails', () => {
  const state = toggleEdge(solved('bms_epms_net'), 'dev_corp_it', 'slot_bms_ctrl');
  const result = simulateFault(state, 'corp_broadcast_storm');
  assert.equal(result.passed, false);
  mentions(result.failures, /Firewall bypassed/);
  assert.equal(gradeScenario(state).passed, false);
});

test('helpers: wrong parts do not conduct, undirected links toggle either way, bad ids throw', () => {
  const power = placePartInSlot(solved('power_2n'), 'slot_ups_b', 'pdu');
  assert.equal(simulateFault(power, 'ups_a_maint').passed, false);
  mentions(gradeScenario(power).errors, /wrong part/);

  const net = solved('bms_epms_net');
  const count = net.edges.length;
  toggleEdge(net, 'dev_corp_it', 'slot_ot_fw');
  assert.equal(net.edges.length, count - 1);

  assert.throws(() => createArchState('nope'));
  assert.throws(() => placePartInSlot(power, 'util_a', 'ups'));
  assert.throws(() => toggleEdge(power, 'util_a', 'nope'));
});
