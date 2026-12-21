import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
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

  test(action + ' / two proven non-starts exhaust the durable retry allowance', t => {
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
      probe => ({ probe, status: 'started', evidence: 'other', result: 'existing', attempt: 'wrong' }),
    ]) held(await f.resume({ inspect }));
    assert.equal(f.counts().calls, 0);
    assert.doesNotMatch(readFileSync(f.file, 'utf8'), /private timeout/);
    assert.equal(f.run().status, 'reconciled');
    assert.deepEqual(f.counts(), { calls: 1, effects: 1 });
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

test('routing policy still blocks unaffordable checkpoints and previously started reviews', async t => {
  const f = setup(t, 'review');
  held(await f.resume({}, { ...f.plan, allowance: { unit: 'reads', limit: 0 } }));
  held(await f.resume({}, { ...f.plan, reviewStartedEvidence: 'existing-review' }));
  held(await f.resume({}, { ...f.plan, reviewEvidence: 'existing-verdict' }));
  assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
  assert.equal(f.run().status, 'reconciled');
  assert.equal(f.journal().route.reviewDispatched, true);
});
