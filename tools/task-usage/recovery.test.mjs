import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { copyFileSync, linkSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs';
import { digest } from './estimate.mjs';
import { begin, recover } from './recovery.mjs';
import { demonstrate, fixture } from './recovery-demo.mjs';

function setup(t, action) {
  const f = fixture(action);
  t.after(f.cleanup);
  f.resume = (overrides = {}, plan = f.plan) => recover(f.file, f.op, plan, { ...f.host, ...overrides });
  f.journal = () => JSON.parse(readFileSync(f.file)).state;
  return f;
}

function held(outcome) {
  assert.equal(outcome.status, 'hold');
  for (const field of ['reason', 'owner', 'next']) assert.ok(outcome[field]);
}

for (const action of ['change', 'review']) {
  for (const window of ['before', 'after']) {
    test(action + ' / crash ' + window + ' dispatch, then resume twice in new processes', () => {
      const r = demonstrate(action, window);
      const n = window === 'before' ? 0 : 1;
      assert.deepEqual(r.interrupted, { calls: n, effects: n });
      assert.equal(r.first.status, 'reconciled');
      assert.deepEqual(r.again, r.first);
      assert.equal(r.calls, 1);
      assert.equal(r.effects, 1);
    });
  }

  test(action + ' / interrupted call with no effect recorded remains uncertain', t => {
    const f = setup(t, action);
    f.run('in-flight');
    held(f.run());
    held(f.run());
    assert.deepEqual(f.counts(), { calls: 1, effects: 0 });
  });

  test(action + ' / two proven non-starts exhaust the durable retry allowance', async t => {
    const f = setup(t, action);
    held(f.run('reject'));
    held(f.run('reject'));
    assert.equal(f.run().reason, 'Retry exhausted');
    assert.equal(f.run().reason, 'Retry exhausted');
    assert.deepEqual(f.counts(), { calls: 2, effects: 0 });
    const { history, attempts } = f.journal();
    assert.equal(new Set(attempts).size, 2);
    assert.deepEqual(history.filter(e => e.status === 'intent').map(e => e.attempt), attempts);
    assert.equal(history.at(-1).evidence, 'unused-ticket');
    const later = await f.resume({ inspect: probe => ({ probe, status: 'started',
      evidence: 'late-start', result: 'existing', attempt: attempts.at(-1) }) });
    assert.equal(later.reason, 'Contradictory evidence');
    assert.equal(f.run().reason, 'Contradictory evidence');
    assert.deepEqual(f.counts(), { calls: 2, effects: 0 });
  });

  test(action + ' / no dispatch on missing, stale, denied or contradictory evidence', async t => {
    const f = setup(t, action);
    f.run('before');
    for (const inspect of [
      () => undefined, () => [], () => { throw Error('private timeout'); },
      probe => ({ probe, status: 'not-started' }),
      probe => ({ probe: { ...probe, nonce: 'old' }, status: 'not-started', evidence: 'old' }),
      probe => ({ probe: { ...probe, attempts: [] }, status: 'not-started', evidence: 'wrong-prefix' }),
      probe => ({ probe, status: 'not-started', evidence: 'mixed', result: 'existing' }),
    ]) held(await f.resume({ inspect }));
    assert.equal(f.counts().calls, 0);
    assert.doesNotMatch(readFileSync(f.file, 'utf8'), /private timeout/);
    assert.equal(f.run().status, 'reconciled');
    assert.deepEqual(f.counts(), { calls: 1, effects: 1 });
  });

  test(action + ' / a provider cannot reverse definitive non-start or claim an unknown attempt', async t => {
    for (const foreign of [false, true]) {
      const f = setup(t, action);
      assert.equal(f.run('reject').reason, 'Confirmed non-start');
      const result = await f.resume({ inspect: probe => ({ probe, status: 'started', evidence: 'later',
        result: 'existing', attempt: foreign ? 'unknown' : probe.attempts.at(-1) }) });
      assert.equal(result.reason, 'Contradictory evidence');
      assert.equal(f.run().reason, 'Contradictory evidence');
      assert.deepEqual(f.counts(), { calls: 1, effects: 0 });
    }
  });

  test(action + ' / recheck exact identity, revisions and authority, including after inspection', async t => {
    const f = setup(t, action);
    f.run('before');
    for (const field of Object.keys(f.op)) {
      held(await f.resume({ current: () => ({ ...f.op, [field]: 'other' }) }));
    }
    held(await f.resume({ current: () => null }));
    let allowed = true;
    held(await f.resume({ current: () => allowed ? f.op : null,
      inspect: probe => { allowed = false; return f.host.inspect(probe); } }));
    assert.equal(f.counts().calls, 0);
    assert.equal(f.journal().attempts.length, 1);
    assert.equal(f.run().status, 'reconciled');
  });

  test(action + ' / lost reply and then missing evidence never mean non-start', async t => {
    const f = setup(t, action);
    held(await f.resume({ dispatch(...args) { f.host.dispatch(...args); throw Error('lost'); } }));
    held(await f.resume({ inspect: () => null }));
    assert.equal(f.run().status, 'reconciled');
    held(await f.resume({ inspect: probe => ({ probe, status: 'not-started', evidence: 'conflict' }) }));
    held(f.run());
    assert.deepEqual(f.counts(), { calls: 1, effects: 1 });
  });

  test(action + ' / journal loss, corruption and mismatched identity cannot initialise a new operation', async t => {
    const f = setup(t, action);
    f.run('after');
    assert.throws(() => begin(f.file, f.op));
    held(await recover(f.file, { ...f.op, target: 'other' }, f.plan, f.host));
    const saved = JSON.parse(readFileSync(f.file));
    saved.state.attempts = [];
    writeFileSync(f.file, JSON.stringify(saved));
    held(f.run());
    writeFileSync(f.file, '{');
    held(f.run());
    unlinkSync(f.file);
    held(f.run());
    assert.deepEqual(f.counts(), { calls: 1, effects: 1 });
  });
}

test('provider ticket must survive, even when the journal has no acknowledgement', t => {
  const f = setup(t, 'change');
  f.run('after');
  const ticket = readFileSync(f.path(f.op.target), 'utf8').split('\n')[0];
  writeFileSync(f.path(f.op.target), ticket + '\n');
  held(f.run());
  assert.deepEqual(f.counts(), { calls: 1, effects: 0 });
  writeFileSync(f.path(f.op.target), '');
  held(f.run());
  assert.equal(readFileSync(f.path('calls'), 'utf8').trim().split('\n').length, 2);
});

test('routing still blocks an unaffordable checkpoint', async t => {
  const f = setup(t, 'review');
  held(await f.resume({}, { ...f.plan, allowance: { unit: 'reads', limit: 0 } }));
  assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
});

for (const field of ['reviewStartedEvidence', 'reviewEvidence']) {
  test('a newer ' + field + ' survives restart and cannot be bypassed with the original plan', async t => {
    const f = setup(t, 'review');
    f.run('before');
    assert.equal(f.journal().route.reviewDispatched, true);
    const count = { value: 1, attribution: 'task', source: 'fixture' };
    writeFileSync(f.path('revision'), JSON.stringify({
      operation: 'revise', taskId: f.op.id, reason: 'Existing review', [field]: 'external-receipt',
      observed: { workers: count, verifications: count },
      remaining: { reviewer: { typical: { verifications: 1 }, high: { verifications: 1 } } },
    }));
    execFileSync(process.execPath, [fileURLToPath(new URL('./estimate.mjs', import.meta.url)),
      f.path('revision'), f.path('v2'), '--previous', f.path('plan')]);
    const v2 = JSON.parse(readFileSync(f.path('v2')));
    held(await f.resume({}, v2));
    held(f.run());
    assert.equal(f.journal().plan.revision, 2);
    assert.ok(f.journal().reviewBarrier);
    held(await f.resume({}, { ...v2, [field]: null }));
    held(await f.resume({}, { ...v2, revision: 3, [field]: null }));
    assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
  });
}

// SL-T-029: fix the expected request independently of the provider's path mapping.
const expectedChange = {
  id: 'SL-T-026-change', workId: 'SL-T-026', actor: 'local-coordinator', action: 'change',
  target: 'change-ledger', requestRef: 'fixture-1', base: 'base-A', head: 'head-B',
  scope: 'local-only', contract: 'v1', approval: 'decision-1', execution: 'instruction-1',
  grant: 'test-grant-1',
};

function observeChange(t, destination, interruption) {
  const f = fixture('change');
  t.after(f.cleanup);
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
  const effect = { key, action: 'change', attempt, result: 'change-ledger/' + attempt };
  return { crash, interrupted, resumes, counts: f.counts(), effect, stores: initial };
}

function checkDestination({ stores, effect }) {
  assert.deepEqual(stores, { intended: [effect], alternate: [] }, 'wrong change destination');
}

function reconciledChange(t, destination) {
  const run = observeChange(t, destination, 'after');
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

test('destination / correct store receives exactly the requested change', t => {
  checkDestination(reconciledChange(t, 'authorised-store'));
});

test('destination / catch a misroute despite stable reconciliation and counts', t => {
  const run = reconciledChange(t, 'alternate-store');
  assert.deepEqual(run.stores, { intended: [], alternate: [run.effect] });
  assert.throws(() => checkDestination(run), { code: 'ERR_ASSERTION', message: /^wrong change destination/ });
});

test('destination / an interrupted call with no evidence holds twice without another write', t => {
  const run = observeChange(t, 'authorised-store', 'in-flight');
  assert.equal(run.crash.exit, 73);
  assert.deepEqual(run.stores, { intended: [], alternate: [] });
  for (const outcome of run.resumes) {
    held(outcome);
    assert.equal(outcome.reason, 'Uncertain effect');
    assert.equal(outcome.owner, 'provider owner');
    assert.match(outcome.next, /unique result or definitive non-start proof/);
  }
});
