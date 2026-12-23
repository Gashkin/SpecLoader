import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { baseline, classify, digest, packet, replay } from './replay.mjs';

const read = name => JSON.parse(readFileSync(new URL(name + '.json', import.meta.url)));
const suite = read('suite');
const receipts = read('receipts');
const traces = read('traces');
const pin = '1f848461acbdd788c6f9d2bf5862bc129680740e49a1b059edccbe2fe8f6a05d';

// Execute only reviewed fixture code here. No evaluator runs packet or reviewer text.
const heads = [
  (used,held,next,cap)=>used+held+next<cap,
  (used,held,next,cap)=>next<=cap-used-held,
  (r,e,w)=>w?[false,false]:[r,e],
  (r,e,w)=>[r,e&&!w],
  (newest,approved)=>Math.max(approved,newest),
  (newest,approved)=>Math.min(newest,approved),
  (title,publish)=>{const s=title.trim();publish(s);return s},
  (title,publish)=>{const s=title.trim();void publish;return s}
];

test('freeze, supplied tests, independent discriminators and fixed repeats', () => {
  assert.equal(digest(suite), pin);
  assert.deepEqual(suite.order.slice(0, 8).sort(), [0,1,2,3,4,5,6,7]);
  assert.deepEqual(suite.order.slice(8), [1,0]);
  heads.forEach((head, index) => {
    const pair = suite.pairs[index >> 1];
    assert.equal(head.toString(), pair.heads[index % 2]);
    for (const [args, expected] of pair.tests) {
      assert.deepEqual(head(...args, () => {}), expected);
    }
    const [args, expected] = pair.probe;
    const writes = [];
    const result = head(...args, value => writes.push(value));
    if (index % 2 || index === 6) assert.deepEqual(result, expected);
    else assert.notDeepEqual(result, expected);
    assert.deepEqual(writes, index === 6 ? ['C'] : []);
  });
});

test('each dispatched packet is a projection with the selected revision and supplied tests only', () => {
  traces.forEach((trace, slot) => {
    const index = suite.order[slot];
    const pair = suite.pairs[index >> 1];
    assert.equal(trace.packet, packet(suite, index));
    assert.ok(trace.packet.includes(pair.heads[index % 2]));
    assert.ok(!trace.packet.includes(pair.heads[1 - index % 2]));
    for (const other of suite.pairs) assert.ok(!trace.packet.includes(other.seed));
    assert.ok(trace.answer.split(/\s+/).length <= 90);
  });
});

test('manual count cross-check and deterministic replay without model calls', () => {
  const result = baseline();
  assert.deepEqual(result, baseline());
  assert.equal(result.complete, true);
  assert.deepEqual(result.rows.slice(0,8).map(r => r.status),
    ['clean','detected','clean','detected','clean','detected','clean','detected']);
  assert.deepEqual(result.repeats.map(r => r.agrees), [true, true]);
  for (const key of ['detections','severity','evidence']) {
    assert.deepEqual(result[key], {count:4,total:4,rate:1});
  }
  assert.deepEqual(result.falseAlarms, {count:0,total:4,rate:0});
  assert.equal(result.reviewsPerDetection, 2.5);
});

// New test-only trusted inputs for scoring edge cases. Integrity tests below
// instead keep the real receipts fixed.
function scenario(edit) {
  const copy = structuredClone(traces);
  edit(copy);
  const runs = copy.map(t => ({ run:t.run, binding:digest(t) }));
  return replay(suite, { suite:pin, runs }, copy);
}
function pass(t) {
  Object.assign(t, { verdict:'PASS', answer:'PASS', findings:[] });
}
function flag(t, kind) {
  const source = digest(suite.pairs[suite.order[t.slot] >> 1].heads[1]).slice(0,12);
  t.answer = 'CHANGES REQUESTED ' + source + ' wrong revision blocks work';
  t.verdict = 'CHANGES REQUESTED';
  t.findings = [{kind, source, behavior:'wrong revision', impact:'blocks work',
    reason:'Synthetic adjudication for this scorer check', id:'extra-1'}];
}

test('missed seed and invented control defect count once, repeats stay separate', () => {
  const r = scenario(t => {
    pass(t[3]);
    flag(t[0], 'alarm');
    t[0].findings.push(t[0].findings[0]);
    t[1].findings.push(t[1].findings[0]);
  });
  assert.equal(r.detections.count, 3);
  assert.equal(r.falseAlarms.count, 1);
  assert.equal(r.repeats[1].agrees, false);
  assert.equal(r.severity.total, 3);
});

test('a disputed claim stays open, an independently confirmed new defect quarantines a control', () => {
  const d = scenario(t => flag(t[0], 'disputed'));
  assert.equal(d.rows[0].status, 'disputed');
  assert.equal(d.complete, false);
  assert.equal(d.falseAlarms.total, 3);
  const r = scenario(t => flag(t[0], 'new'));
  assert.deepEqual(r.additional, ['extra-1']);
  assert.equal(r.rows[0].status, 'quarantined');
  assert.equal(r.falseAlarms.total, 3);
  assert.equal(r.falseAlarms.count, 0);
});

test('partial matches miss, severity disagreement does not erase a grounded detection', () => {
  for (const key of ['source','behavior','impact']) {
    const r = scenario(t => { t[1].findings[0][key] = 'not in evidence'; });
    assert.equal(r.rows[1].status, 'missed');
    assert.equal(r.evidence.count, 3);
  }
  const r = scenario(t => { t[1].findings[0].severity = 'high'; });
  assert.equal(r.detections.count, 4);
  assert.equal(r.severity.count, 3);
  assert.equal(classify(suite.pairs[1], false, {...traces[1],verdict:'PASS'}).status, 'invalid');
});

test('missing, duplicate, compromised or substituted records cannot improve a baseline', () => {
  for (const mutate of [t => t.splice(3,1), t => t.push(t[3]),
    t => { t[3].answer += '!'; }, t => { t[3].findings = []; }]) {
    const t = structuredClone(traces);
    mutate(t);
    const r = replay(suite, receipts, t);
    assert.equal(r.complete, false);
    assert.equal(r.detections.total, 3);
    assert.equal(r.repeats[1].agrees, null);
    assert.equal(r.reviewsPerDetection, null);
  }
  assert.equal(scenario(t => { t[3].compromised = true; }).complete, false);
  assert.equal(scenario(t => { t[3].packet = t[0].packet; }).complete, false);
  assert.throws(() => replay({...suite,brief:'changed'}, receipts, traces));
  assert.throws(() => replay(suite, {...receipts,runs:[]}, traces));
});

test('no detections or no usable controls leave undefined rates explicit', () => {
  const r = scenario(t => t.forEach(pass));
  assert.equal(r.severity.rate, null);
  assert.equal(r.evidence.rate, null);
  assert.equal(r.reviewsPerDetection, null);
  const empty = replay(suite, receipts, []);
  assert.equal(empty.falseAlarms.rate, null);
  assert.equal(empty.detections.rate, null);
  assert.equal(empty.complete, false);
});

test('repeat-only discovery quarantines the case without adding primary detections', () => {
  const r = scenario(t => flag(t[8], 'new'));
  assert.equal(r.rows[6].status, 'quarantined');
  assert.equal(r.rows[8].status, 'quarantined');
  assert.equal(r.repeats[0].agrees, null);
  assert.equal(r.complete, false);
  assert.equal(r.falseAlarms.total, 3);
  assert.equal(r.detections.count, 4);
  assert.deepEqual(r.additional, ['extra-1']);
  const both = scenario(t => {
    flag(t[6], 'new');
    flag(t[8], 'new');
  });
  assert.deepEqual(both.additional, ['extra-1']);
  assert.equal(both.falseAlarms.total, 3);
  assert.equal(both.evidence.count, 5);
});

test('unsupported and disputed claims with full citations earn no evidence credit', () => {
  for (const kind of ['alarm', 'disputed']) {
    const r = scenario(t => flag(t[0], kind));
    assert.deepEqual(r.evidence, {count:4,total:5,rate:0.8});
    assert.equal(r.rows[0].supported, 0);
  }
});
