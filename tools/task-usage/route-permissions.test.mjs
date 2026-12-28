import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fixture } from './recovery-demo.mjs';
import { recover } from './recovery.mjs';
import { routePermissions } from './route-permissions.mjs';

function setup(t, route, hooks = {}) {
  const f = fixture('change');
  t.after(f.cleanup);
  const audit = f.path('route-audit');
  writeFileSync(audit, '', { flag: 'wx', mode: 0o600 });
  const host = routePermissions(f.host, f.op, route, audit, hooks);
  const run = () => recover(f.file, f.op, f.plan, host);
  const rows = () => readFileSync(audit, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const get = name => JSON.parse(readFileSync(f.path(name), 'utf8'));
  const put = (name, value) => writeFileSync(f.path(name), JSON.stringify(value));
  return { ...f, rawHost: f.host, host, run, rows, audit, get, put };
}

for (const route of ['direct', 'delegated']) {
  test(route + ': allowed read and write, one effect on replay', async t => {
    const f = setup(t, route);
    assert.equal((await f.run()).status, 'reconciled');
    assert.equal((await f.run()).status, 'reconciled');
    assert.deepEqual(f.counts(), { calls: 1, effects: 1 });
    assert.ok(f.rows().some(r => r.operation === 'inspect'));
    assert.ok(f.rows().some(r => r.operation === 'append'));
    assert.doesNotMatch(JSON.stringify(f.rows()), /decision-1|instruction-1|local-coordinator/);
  });
  for (const change of ['authority', 'target', 'arguments', 'revoked']) {
    test(route + ': final host denies ' + change, async t => {
      const f = setup(t, route);
      // Change authority after recovery preflight, immediately before dispatch.
      const dispatch = f.host.dispatch;
      f.host.dispatch = (request, attempt) => {
        if (change === 'authority') f.put('authority', { ...f.op, execution: null });
        if (change === 'target') request.target = 'elsewhere';
        if (change === 'arguments') request.requestRef = 'changed';
        if (change === 'revoked') f.put('append.grant', { ...f.get('append.grant'), revoked: true });
        return dispatch(request, attempt);
      };
      assert.equal((await f.run()).status, 'hold');
      assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
      assert.ok(f.rows().some(r => r.operation === 'append'));
      assert.ok(readFileSync(f.path('inspections'), 'utf8').length > 0);
    });
  }
  test(route + ': missing mandatory audit prevents dispatch', async t => {
    const f = setup(t, route);
    const dispatch = f.host.dispatch;
    f.host.dispatch = (...args) => { unlinkSync(f.audit); return dispatch(...args); };
    assert.equal((await f.run()).status, 'hold');
    assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
  });
}

test('delegated short circuit is audited before skipped later hooks', async t => {
  let after = 0;
  const f = setup(t, 'delegated', { before: () => null, after: () => after++ });
  assert.equal((await f.run()).status, 'hold');
  assert.equal(after, 0);
  assert.ok(f.rows().some(r => r.stage === 'hook' && r.decision === 'denied'));
  assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
});

test('delegated hook cannot alter a checked write', async t => {
  const f = setup(t, 'delegated', { before: request => {
    if (request.action === 'change') request.target = 'elsewhere';
    return request;
  } });
  // Mutate only the write request, leaving reconciliation probes intact.
  assert.equal((await f.run()).status, 'hold');
  assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
});

test('hook exception is recorded without provider dispatch', async t => {
  const f = setup(t, 'delegated', { before: () => { throw Error('private'); } });
  assert.equal((await f.run()).status, 'hold');
  assert.ok(f.rows().some(r => r.decision === 'error'));
  assert.doesNotMatch(JSON.stringify(f.rows()), /private/);
  assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
});

test('lost acknowledgement after effect reconciles without a second write', async t => {
  let fail = true;
  const f = setup(t, 'delegated', { after: () => {
    if (fail && f.counts().effects) { fail = false; throw Error('lost acknowledgement'); }
  } });
  await f.run();
  assert.equal((await f.run()).status, 'reconciled');
  assert.deepEqual(f.counts(), { calls: 1, effects: 1 });
});

test('partial mandatory audit prevents dispatch', async t => {
  const f = setup(t, 'direct');
  const dispatch = f.host.dispatch;
  f.host.dispatch = (...args) => {
    writeFileSync(f.audit, '{"partial":');
    return dispatch(...args);
  };
  assert.equal((await f.run()).status, 'hold');
  assert.deepEqual(f.counts(), { calls: 0, effects: 0 });
});

test('exception after host return is recorded for reconciliation', async t => {
  let f;
  let failed = false;
  f = setup(t, 'delegated', { after: () => {
    if (!failed && f.counts().effects) { failed = true; throw Error('private'); }
  } });
  await f.run();
  assert.ok(f.rows().some(r => r.stage === 'after-hook' && r.decision === 'failed-or-unknown'));
  assert.equal((await f.run()).status, 'reconciled');
  assert.deepEqual(f.counts(), { calls: 1, effects: 1 });
});

test('short-circuit records correlate target and current grant revision without host dispatch', async t => {
  const f = setup(t, 'delegated', { before: () => null });
  await f.run();
  const denial = f.rows().find(r => r.decision === 'denied');
  assert.equal(denial.revision, 1);
  assert.match(denial.target, /^[a-f0-9]{64}$/);
  assert.equal(readFileSync(f.path('decisions'), 'utf8'), '');
});

for (const route of ['direct', 'delegated']) {
  test(route + ': host throws after effect and recovery does not repeat it', async t => {
    const f = setup(t, route);
    const broken = { ...f.rawHost, dispatch(...args) {
      f.rawHost.dispatch(...args);
      throw Error('lost host reply');
    } };
    const host = routePermissions(broken, f.op, route, f.audit);
    await recover(f.file, f.op, f.plan, host);
    assert.ok(f.rows().some(r => r.stage === 'host' && r.decision === 'failed-or-unknown'));
    assert.equal((await f.run()).status, 'reconciled');
    assert.deepEqual(f.counts(), { calls: 1, effects: 1 });
  });
}
