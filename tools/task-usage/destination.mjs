import assert from 'node:assert/strict';
import { copyFileSync, linkSync, readFileSync, renameSync } from 'node:fs';
import { digest } from './estimate.mjs';
import { fixture } from './recovery-demo.mjs';

// SL-T-029: fix the expected request independently of the provider's path mapping.
const expectedChange = {
  id: 'SL-T-026-change', workId: 'SL-T-026', actor: 'local-coordinator', action: 'change',
  target: 'change-ledger', requestRef: 'fixture-1', base: 'base-A', head: 'head-B',
  scope: 'local-only', contract: 'v1', approval: 'decision-1', execution: 'instruction-1',
  grant: 'test-grant-1',
};

function observeChange(destination, interruption) {
  assert.ok(['authorised-store', 'alternate-store'].includes(destination));
  const f = fixture('change');
  try {
    return observeFixture(f, destination, interruption);
  } finally { f.cleanup(); }
}

function observeFixture(f, destination, interruption) {
  assert.deepEqual(f.op, expectedChange);
  const key = digest(expectedChange);
  const provider = f.path('change-ledger');
  const intended = f.path('authorised-store');
  const alternate = f.path('alternate-store');
  // Give two distinct stores the same starting ticket. Only the provider follows
  // this alias. A stale mapping then affects its writer, readback and counts alike.
  renameSync(provider, intended);
  copyFileSync(intended, alternate);
  linkSync(f.path(destination), provider);

  function records(file) {
    const lines = readFileSync(file, 'utf8').split('\n');
    assert.equal(lines.pop(), '');
    const rows = lines.map(line => {
      const { value, checksum } = JSON.parse(line);
      assert.equal(checksum, digest(value));
      return value;
    });
    assert.deepEqual(rows.shift(), { ticket: key });
    return rows;
  }

  const crash = f.run(interruption);
  const interrupted = f.counts();
  // Inspect the underlying files directly, before recovery has a chance to retry.
  const calls = records(f.path('calls'));
  const attempt = calls[0]?.attempt;
  assert.ok(attempt);
  assert.deepEqual(calls, [{ type: 'call', attempt }]);
  const effects = () => ({ intended: records(intended), alternate: records(alternate) });
  const initial = effects();
  const resumes = [];
  for (let i = 0; i < 2; i++) {
    resumes.push(f.run());
    assert.deepEqual(records(f.path('calls')), calls);
    assert.deepEqual(effects(), initial);
  }
  // This is an expectation for the append case, never an observed in-flight effect.
  const effect = interruption === 'after' ? { key, action: 'change', attempt, result: 'change-ledger/' + attempt } : null;
  return { crash, interrupted, calls, resumes, counts: f.counts(), effect, stores: initial };
}

export function checkDestination({ stores, effect }) {
  assert.deepEqual(stores, { intended: [effect], alternate: [] }, 'wrong change destination');
}

export function reconciledChange(destination) {
  const run = observeChange(destination, 'after');
  assert.equal(run.crash.exit, 72);
  assert.deepEqual(run.interrupted, { calls: 1, effects: 1 });
  // The same narrower checks must succeed even on the misdirected run.
  assert.deepEqual(run.counts, { calls: 1, effects: 1 });
  const [first, again] = run.resumes;
  assert.equal(first.status, 'reconciled');
  assert.equal(first.attempt, run.effect.attempt);
  assert.equal(first.result, run.effect.result);
  assert.deepEqual(again, first);
  return run;
}

export function uncertainChange(destination) {
  const run = observeChange(destination, 'in-flight');
  assert.equal(run.crash.exit, 73);
  assert.deepEqual(run.stores, { intended: [], alternate: [] });
  for (const outcome of run.resumes) {
    assert.equal(outcome.status, 'hold');
    assert.equal(outcome.reason, 'Uncertain effect');
    assert.equal(outcome.owner, 'provider owner');
    assert.match(outcome.next, /unique result or definitive non-start proof/);
  }
  return run;
}
