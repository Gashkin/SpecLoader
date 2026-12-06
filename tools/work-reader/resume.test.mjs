import test from 'node:test';
import assert from 'node:assert/strict';
import { createCheckpoint, resumeWork } from './resume.mjs';

const workId = 'SL-T-999';
const capturedAt = '2026-01-08T10:00:00Z';
const make = (role, value, overrides = {}) => ({
  role, authority: 'Fixture authority', locator: 'https://example.test/work/999',
  field: role, kind: 'mutable', revision: 'v1', capturedAt, value, ...overrides,
});
const claims = [
  make('question', 'Has the patch landed?'),
  make('answer', 'open'),
  make('answer', 'verified at the pinned revision', { kind: 'pinned', field: 'check' }),
  make('next', 'Seek the owner decision.'),
];
const cp = (items = claims) => createCheckpoint({ workId, claims: items });
const results = new Map(claims.map(c => [c.field, c.field === 'answer' ? 'MERGED_LIVE' : c.value]));
async function answer({ items = claims, budget = 8192, read, matches } = {}) {
  const calls = [];
  const result = await resumeWork({
    workId, allowanceBytes: budget,
    findCheckpoints: async () => matches ?? [{ checkpoint: cp(items), private: true }],
    readClaim: async p => {
      calls.push(p);
      if (read) return read(p);
      return { ...p, access: 'allowed', value: results.get(p.field), revision: p.revision ?? 'v2', capturedAt };
    },
  });
  assert.ok(Buffer.byteLength(result.text) <= budget);
  return { ...result, calls };
}

test('rechecks mutable evidence, keeps its historical sibling pinned and deduplicates reads', async () => {
  const r = await answer({ items: [...claims, { ...claims[1], role: 'open' }] });
  assert.equal(r.status, 'complete');
  assert.match(r.text, /MERGED_LIVE/);
  assert.match(r.text, /"changedSinceCheckpoint":true/);
  assert.match(r.text, /verified at the pinned revision/);
  assert.doesNotMatch(r.text, /"value":"open"/);
  assert.equal(r.calls.length, 4);
  assert.equal(r.metrics.sourceReads, 4);
  assert.ok(r.metrics.checkpointBytes > 0);
});

test('removed access withholds the saved claim, its locator, a downstream action and host error text', async () => {
  const items = claims.map(c => c.field === 'answer' ? { ...c, locator: 'https://private.test/secret', value: 'SECRET_OLD' } : c);
  const r = await answer({ items, read: async p => {
    if (p.field === 'answer') throw Error('SECRET_PROVIDER_DIAGNOSTIC');
    return { ...p, access: 'allowed', value: results.get(p.field), revision: p.revision ?? 'v2', capturedAt };
  } });
  assert.equal(r.status, 'partial');
  assert.doesNotMatch(r.text, /SECRET_|private.test|Seek the owner decision/);
  assert.match(r.text, /verif|recheck/i);
});

test('a different returned identity or changed pinned revision cannot support the claim', async () => {
  for (const mismatch of [{ workId: 'SL-T-111' }, { revision: 'other-commit' }]) {
    const r = await answer({ read: async p => ({
      ...p, access: 'allowed', revision: p.revision ?? 'v2', value: results.get(p.field),
      capturedAt, ...(p.kind === 'pinned' ? mismatch : {}),
    }) });
    assert.equal(r.status, 'partial');
    assert.doesNotMatch(r.text, /verified at the pinned revision|Seek the owner decision/);
  }
});

test('an absent, duplicate, nonprivate or differently bound checkpoint stops before fetching evidence', async () => {
  const match = { checkpoint: cp(), private: true };
  for (const matches of [[], [match, match], [{ ...match, private: false }],
    [{ ...match, checkpoint: { ...match.checkpoint, workId: 'OTHER-100' } }]]) {
    const r = await answer({ matches });
    assert.equal(r.calls.length, 0);
    assert.notEqual(r.status, 'complete');
    assert.doesNotMatch(r.text, /Has the patch landed|Seek the owner decision/);
  }
});

test('a small UTF-8 allowance produces a bounded partial answer with a next read', async () => {
  const items = claims.map(c => c.role === 'answer' && c.kind === 'mutable' ? { ...c, value: 'é'.repeat(500) } : c);
  const r = await answer({ items, budget: 120 });
  assert.notEqual(r.status, 'complete');
  assert.match(r.text, /read|verify|check/i);
  assert.doesNotMatch(r.text, /Seek the owner decision/);
  const zero = await answer({ budget: 0 });
  assert.equal(zero.text, '');
  assert.equal(zero.calls.length, 0);
});
