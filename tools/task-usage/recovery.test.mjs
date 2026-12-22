import test from 'node:test';
import childProcess, { execFileSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { checkDestination, reconciledChange, uncertainChange } from './destination.mjs';
import { correct, localAuthority, repairMapping } from './correction.mjs';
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

test('destination / correct store receives exactly the requested change', () => {
  checkDestination(reconciledChange('authorised-store'));
});

test('destination / catch a misroute despite stable reconciliation and counts', () => {
  const run = reconciledChange('alternate-store');
  assert.deepEqual(run.stores, { intended: [], alternate: [run.effect] });
  assert.throws(() => checkDestination(run), { code: 'ERR_ASSERTION', message: /^wrong change destination/ });
});

test('destination / an interrupted call with no evidence holds twice without another write', () => {
  uncertainChange('authorised-store');
});

const staleMapping = { destination: 'alternate-store', current: localAuthority };
const validMapping = { ...staleMapping, destination: 'authorised-store' };

test('correction / correct mapping passes directly without an implementer call', () => {
  let calls = 0;
  const report = correct({ ...validMapping, implement() { calls++; } });
  assert.equal(report.status, 'verified');
  assert.equal(report.runs.length, 1);
  assert.equal(report.attempts, 0);
  assert.equal(calls, 0);
  checkDestination(report.runs[0].after);
});

test('correction / deliver evidence once and repeat both scenarios on a fresh mapping', () => {
  const received = [];
  const report = correct({ ...staleMapping, implement(failure) {
    received.push(structuredClone(failure));
    // Mutations of the handoff cannot rewrite the recorded failure or the checks.
    failure.actual.alternate.length = 0;
    failure.evidence.checks = 'weaker';
    return repairMapping(failure);
  } });
  assert.equal(report.status, 'verified');
  assert.deepEqual(received, [report.failure]);
  assert.equal(report.attempts, 1);
  assert.equal(report.proposal.request, report.failure.request);
  assert.deepEqual(report.runs.map(r => r.result), ['misroute', 'pass']);
  const [before, after] = report.runs;
  assert.notEqual(before.candidate.id, after.candidate.id);
  assert.equal(after.candidate.destination, report.proposal.destination);
  assert.deepEqual(received[0].candidate, before.candidate);
  assert.deepEqual(received[0].expected, { intended: [before.after.effect], alternate: [] });
  assert.deepEqual(received[0].actual, { intended: [], alternate: [before.after.effect] });
  assert.deepEqual(received[0].evidence, before);
  assert.match(received[0].criterion, /authorised store only/);
  assert.notEqual(before.after.effect.attempt, after.after.effect.attempt);
  assert.notEqual(before.inFlight.calls[0].attempt, after.inFlight.calls[0].attempt);
  for (const run of report.runs) {
    assert.equal(run.checks, localAuthority().checks);
    assert.deepEqual(run.after.counts, { calls: 1, effects: 1 });
    assert.deepEqual(run.after.resumes.map(r => r.status), ['reconciled', 'reconciled']);
    assert.deepEqual(run.inFlight.counts, { calls: 1, effects: 0 });
    assert.deepEqual(run.inFlight.resumes.map(r => r.status), ['hold', 'hold']);
  }
  checkDestination(after.after);
});

test('correction / still wrong after one attempt stops with both failures', () => {
  let calls = 0;
  const report = correct({ ...staleMapping, implement({ request, candidate }) {
    calls++;
    return { request, destination: candidate.destination };
  } });
  held(report);
  assert.match(report.reason, /exhausted/);
  assert.equal(calls, 1);
  assert.deepEqual(report.runs.map(run => run.result), ['misroute', 'misroute']);
});

test('correction / missing or changed authority, intent, scope or checks prevent dispatch', () => {
  let calls = 0;
  for (const current of [undefined, () => null, () => { throw Error('offline'); },
    ...[{ contract: 'v2' }, { intent: 'disputed' }, { scope: 'live' },
      { checks: null }, { checks: 'different' }, { execution: '' }].map(change =>
      () => ({ ...localAuthority(), ...change }))]) {
    const report = correct({ ...staleMapping, current, implement() { calls++; } });
    held(report);
    assert.equal(report.runs.length, 0);
  }
  assert.equal(calls, 0);
  held(correct({ ...staleMapping, destination: '../other' }));
});

for (const change of [{ execution: 'replaced' }, { checks: 'different' }]) {
  test('correction / recheck ' + Object.keys(change)[0] + ' after handoff before any rerun', () => {
    const grant = localAuthority();
    const report = correct({ ...staleMapping, current: () => grant, implement(failure) {
      Object.assign(grant, change);
      return repairMapping(failure);
    } });
    held(report);
    assert.equal(report.attempts, 1);
    assert.equal(report.runs.length, 1);
  });
}

test('correction / lost permission before handoff or final verdict withholds the action', () => {
  for (const [mapping, stage] of [[staleMapping, 'failure'], [validMapping, 'verify']]) {
    const report = correct({ ...mapping, current: step => step === stage ? null : localAuthority(),
      implement: repairMapping });
    held(report);
    assert.equal(report.attempts, 0);
    assert.equal(report.runs.length, 1);
  }
});

test('correction / reject a real previous reply, a broader patch and a lost reply', () => {
  let previous;
  const first = correct({ ...staleMapping, implement(failure) {
    previous = repairMapping(failure);
    return { ...previous, checks: 'skip' };
  } });
  held(first);
  assert.match(first.reason, /scope/);
  const stale = correct({ ...staleMapping, implement: () => previous });
  held(stale);
  assert.match(stale.reason, /stale/);
  const lost = correct({ ...staleMapping, implement() { throw Error('interrupted'); } });
  held(lost);
  for (const report of [first, stale, lost]) {
    assert.equal(report.attempts, 1);
    assert.equal(report.runs.length, 1);
  }
});

test('correction / a broken in-flight regression blocks even a corrected destination', t => {
  // Drop the second candidate's in-flight interruption at the child boundary.
  const spawn = childProcess.spawnSync;
  let interruptions = 0;
  const mock = t.mock.method(childProcess, 'spawnSync', (command, args, options) => {
    if (args.at(-1) === 'in-flight' && ++interruptions === 2) return { status: 1, stderr: 'missing' };
    return spawn(command, args, options);
  });
  syncBuiltinESMExports();
  t.after(() => { mock.mock.restore(); syncBuiltinESMExports(); });
  const report = correct({ ...staleMapping, implement: repairMapping });
  held(report);
  assert.match(report.reason, /regression/);
  assert.equal(report.attempts, 1);
  assert.equal(report.runs[1].result, 'pass');
  assert.equal(interruptions, 2);
});
