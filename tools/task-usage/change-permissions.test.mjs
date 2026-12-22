import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { digest } from './estimate.mjs';
import { recover } from './recovery.mjs';
import { fixture, demonstratePermissions } from './recovery-demo.mjs';

function setup(t) {
  const f = fixture('change');
  t.after(f.cleanup);
  const raw = name => readFileSync(f.path(name), 'utf8');
  return {
    ...f, raw,
    get: name => JSON.parse(raw(name)),
    put: (name, value) => writeFileSync(f.path(name), JSON.stringify(value)),
    remove: name => unlinkSync(f.path(name)),
    inspect: changes => f.host.inspect({ key: digest(f.op), attempts: [], nonce: randomUUID(), ...changes }),
    decisions: () => raw('decisions').trim().split('\n').map(line => JSON.parse(line)),
    resume: overrides => recover(f.file, f.op, f.plan, { ...f.host, ...overrides }),
  };
}

test('restart with read only, fresh restoration and repeat give one actual append', () => {
  const { revoked, restored, repeated } = demonstratePermissions();
  assert.deepEqual(revoked, { status: 'hold', lastDecision: 'revoked', inspections: 2, calls: 0, effects: 0 });
  assert.deepEqual(restored, { status: 'reconciled', lastDecision: 'allowed', inspections: 4, calls: 1, effects: 1 });
  assert.deepEqual(repeated, { ...restored, inspections: 5 });
});

test('wrong request, missing, ambiguous or stale read grant releases nothing and never inspects', async t => {
  const f = setup(t);
  const grant = f.get('inspect.grant');
  for (const change of [{ key: '*' }, { attempts: ['invented'] }, { target: 'other' }, { nonce: '' }]) {
    assert.equal(f.inspect(change), null);
  }
  for (const value of [null, [grant, grant], { ...grant, revoked: true }, { ...grant, revision: 2 },
    { ...grant, scope: { ...grant.scope, project: 'elsewhere' } }, f.get('append.grant')]) {
    f.put('inspect.grant', value);
    assert.equal(f.inspect(), null);
  }
  writeFileSync(f.path('inspect.grant'), '{"revoked":true,' + JSON.stringify(grant).slice(1));
  assert.equal(f.inspect(), null);
  f.remove('inspect.grant');
  assert.equal((await f.resume()).status, 'hold');
  assert.equal(f.raw('inspections'), '');
  assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
  assert.ok(f.decisions().every(d => !d.allowed && d.operation === 'inspect'));
});

test('each write permission is exact, time bounded and independent of a permitted read', async t => {
  const f = setup(t);
  const grant = f.get('append.grant');
  const scope = grant.scope;
  const future = Date.now() + 3600000;
  const cases = [
    null, [grant, grant], { ...grant, extra: true }, { ...grant, revoked: 'false' },
    { ...grant, start: 0, end: Date.now() }, { ...grant, start: future, end: future + 1 },
    { ...grant, end: 'never' }, { ...grant, revision: '1' }, f.get('inspect.grant'),
    ...Object.keys(scope).map(k => ({ ...grant, scope: { ...scope, [k]: '*' } })),
    ...Object.keys(f.op).map(k => ({ ...grant, scope: { ...scope, request: { ...f.op, [k]: 'private-marker' } } })),
  ];
  for (const value of cases) {
    f.put('append.grant', value);
    assert.equal((await f.resume()).status, 'hold');
  }
  f.remove('append.grant');
  assert.equal((await f.resume()).status, 'hold');
  assert.equal(f.raw('inspections').length, cases.length + 1);
  assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
  assert.deepEqual(f.get('journal').state.attempts, []);
  assert.doesNotMatch(f.raw('decisions'), /private-marker|ENOENT|local-coordinator|decision-1/);
  const denials = f.decisions().filter(d => !d.allowed);
  assert.equal(denials.length, cases.length + 1);
  assert.ok(denials.every(d => d.key === digest(f.op) && d.at > 0 && d.operation === 'append' && d.revision === 1));
  for (const reason of ['future', 'expired', 'scope', 'unavailable']) assert.ok(denials.some(d => d.reason === reason));
});

test('same permission text at an obsolete revision cannot authorise a restart', t => {
  const f = setup(t);
  f.put('append.revision', 2);
  assert.equal(f.run().status, 'hold');
  assert.equal(f.decisions().at(-1).reason, 'stale');
  f.put('append.grant', { ...f.get('append.grant'), revision: 2 });
  assert.equal(f.run().status, 'reconciled');
  assert.deepEqual(f.counts(), { calls: 1, effects: 1 });
});

for (const field of ['revoked', 'approval', 'execution', 'target', 'requestRef', 'revision', 'audit']) {
  test('change after preflight cannot reach append: ' + field, async t => {
    const f = setup(t);
    const result = await f.resume({ dispatch(request, attempt) {
      if (field === 'revoked') f.put('append.grant', { ...f.get('append.grant'), revoked: true });
      else if (field === 'revision') f.put('append.revision', 2);
      else if (field === 'audit') f.remove('decisions');
      else if (['approval', 'execution'].includes(field)) f.put('authority', { ...f.op, [field]: null });
      else request[field] = 'private-marker';
      f.host.dispatch(request, attempt);
    } });
    assert.equal(result.status, 'hold');
    assert.equal(f.raw('inspections').length, 1);
    assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
    if (field !== 'audit') {
      const decision = f.decisions().at(-1);
      assert.equal(decision.stage, 'provider');
      assert.equal(decision.allowed, false);
      assert.doesNotMatch(f.raw('decisions'), /private-marker/);
    }
  });
}

test('no audit, no read or append', t => {
  const f = setup(t);
  f.remove('decisions');
  assert.equal(f.run().status, 'hold');
  assert.equal(f.raw('inspections'), '');
  assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
});

test('a direct call needs fresh inspection and matching durable intent, replay is refused', async t => {
  const f = setup(t);
  assert.equal(f.inspect().status, 'not-started');
  assert.throws(() => f.host.dispatch(f.op, randomUUID()), /withheld/);
  assert.equal(f.counts().calls, 0);
  const result = await f.resume({ dispatch(request, attempt) {
    f.host.dispatch(request, attempt);
    assert.throws(() => f.host.dispatch(request, attempt), /withheld/);
  } });
  assert.equal(result.status, 'reconciled');
  assert.deepEqual(f.counts(), { calls: 1, effects: 1 });
});

test('reconcile an existing effect under read-only access without reissuing it', t => {
  const f = setup(t);
  f.run('after');
  f.remove('append.grant');
  assert.equal(f.run().status, 'reconciled');
  assert.deepEqual(f.counts(), { calls: 1, effects: 1 });
  assert.equal(f.decisions().filter(d => d.operation === 'append' && d.stage === 'provider').length, 1);
});

for (const operation of ['inspect', 'append']) {
  test(operation + ' expires during audit flush before provider entry', async t => {
    const f = setup(t);
    const { end } = f.get(operation + '.grant');
    // Advance the clock only when the provider-stage allow is on disk.
    t.mock.method(Date, 'now', () => {
      const last = f.raw('decisions').trim().split('\n').at(-1);
      const entry = last && JSON.parse(last);
      return entry?.operation === operation && entry.stage === 'provider' ? end : end - 1;
    });
    const result = await f.resume();
    assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
    assert.equal(f.raw('inspections').length, operation === 'inspect' ? 0 : 1);
    assert.equal(result.status, 'hold');
    const last = f.decisions().at(-1);
    assert.equal(last.operation, operation);
    assert.equal(last.allowed, false);
    assert.equal(last.reason, 'expired');
  });

  test(operation + ' holds on an incomplete audit tail and preserves the fragment', async t => {
    const f = setup(t);
    const damage = () => writeFileSync(f.path('decisions'), '{"key":"abc', { flag: 'a' });
    if (operation === 'inspect') damage();
    const result = await f.resume({ dispatch(request, attempt) {
      if (operation === 'append') damage();
      f.host.dispatch(request, attempt);
    } });
    assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
    assert.equal(f.raw('inspections').length, operation === 'inspect' ? 0 : 1);
    assert.equal(result.status, 'hold');
    assert.ok(f.raw('decisions').endsWith('{"key":"abc'));
    assert.equal(f.run().status, 'hold');
    assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
  });
}
