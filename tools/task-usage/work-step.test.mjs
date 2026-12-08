import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decideRoute } from './route.mjs';
import { performWorkStep } from './work-step.mjs';

const target = 'fixture-board/SL-T-999/Status';
const facts = {
  goal: 'Read the Story status', checkpoint: 'Keep the Story identity.', authority: target,
  permissions: [target], nextCost: { reads: 1 },
  observed: { reads: { value: 0, attribution: 'task', source: 'Connector log' },
    monitoringSteps: { value: 1, attribution: 'task', source: 'Router log' } },
};

function plan(t, inputFields = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'specloader-routing-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'request.json'), output = join(dir, 'plan.json');
  writeFileSync(input, JSON.stringify({
    operation: 'plan', taskClass: 'status-lookup', taskId: 'fixture-status',
    scope: { sources: 1 }, ...inputFields
  }));
  execFileSync(process.execPath, [fileURLToPath(new URL('./estimate.mjs', import.meta.url)), input, output]);
  return JSON.parse(readFileSync(output, 'utf8'));
}

test('a real estimator receipt admits only the exact status reader and reuses the result', async t => {
  const receipt = plan(t, { allowance: { unit: 'reads', limit: 3, checkpoint: 'Retain the Story ID.' } });
  let calls = 0;
  const bindings = [
    { action: 'direct-read', target, run: () => { calls++; return 'In Verification'; } },
    { action: 'specialist', target, run: () => assert.fail('Unexpected worker') }
  ];
  const first = await performWorkStep({ decideRoute, receipt, facts, bindings });
  assert.equal(first.decision.action, 'direct-read');
  assert.equal(first.value, 'In Verification');
  const second = await performWorkStep({ decideRoute, receipt, previous: first.decision,
    facts: { ...facts, evidence: 'Verified Story field: In Verification.', observed: {
      reads: { ...facts.observed.reads, value: 1 }, monitoringSteps: { ...facts.observed.monitoringSteps, value: 2 }
    } }, bindings });
  assert.equal(second.decision.action, 'use-evidence');
  assert.equal(second.invoked, false);
  assert.equal(calls, 1);
  const missing = await performWorkStep({ decideRoute, receipt, facts, bindings: [] });
  assert.equal(missing.decision.action, 'stop');
  assert.equal(missing.decision.bindingUnavailable, true);
  assert.equal(missing.decision.lastAttempt, null);
  assert.equal(missing.decision.reviewDispatched, false);
});

test('a missing or ambiguous exact binding never falls back to another target or action', async () => {
  const decide = () => ({ action: 'direct-read', target });
  const binding = { action: 'direct-read', target, run: () => assert.fail('Unexpected invocation') };
  for (const bindings of [[], [binding, binding], [{ ...binding, target: 'other' }], [{ ...binding, action: 'retry' }]]) {
    const outcome = await performWorkStep({ decideRoute: decide, bindings });
    assert.equal(outcome.invoked, false);
    assert.ok(outcome.issue);
  }
});

test('a throwing or rejected connector response returns a bounded failure for the next decision', async () => {
  for (const run of [() => { throw Error('private error'); }, () => ({ isError: true, message: 'private error' })]) {
    for (const kind of ['quota', 'unknown']) {
      const step = await performWorkStep({ decideRoute: () => ({ action: 'direct-read', target }),
        bindings: [{ action: 'direct-read', target, run }], classifyFailure: () => kind });
      assert.deepEqual(step.failure, { kind, target });
      assert.equal(step.invoked, true);
      assert.ok(!JSON.stringify(step).includes('private error'));
    }
  }
});

test('a confirmed pre-start review failure can recover without counting an extra reviewer', async t => {
  const receipt = plan(t, { taskClass: 'bounded-implementation' });
  let attempts = 0, workers = 0;
  const target = 'fixture-review/exact-head';
  const facts = { goal: 'Independent review', checkpoint: 'Keep exact head.', permissions: [target], reviewTarget: target };
  const bindings = [{ action: 'independent-review', target, run() {
    if (++attempts === 1) throw Error('provider rejected before launch');
    workers++; return 'reviewer-started';
  } }];
  const args = { decideRoute, receipt, bindings, classifyFailure: () => ({ kind: 'quota', launchState: 'not-started' }) };
  const failed = await performWorkStep({ ...args, facts });
  assert.equal(failed.failure.launchState, 'not-started');
  const blocked = await performWorkStep({ ...args, previous: failed.decision, facts: { ...facts, failure: failed.failure } });
  assert.equal(blocked.invoked, false);
  const restored = await performWorkStep({ ...args, previous: blocked.decision, facts: {
    ...facts, restored: { target, evidence: 'Provider confirmed available capacity.' }
  } });
  assert.equal(restored.value, 'reviewer-started');
  assert.equal(workers, 1);
});

test('a retry invokes the original exact read binding once', async t => {
  const receipt = plan(t);
  let calls = 0;
  const args = { decideRoute, receipt, classifyFailure: () => 'transient',
    bindings: [{ action: 'direct-read', target, run() {
      if (++calls === 1) throw Error('temporary provider failure');
      return 'current status';
    } }] };
  const current = { ...facts, observed: {} };
  const first = await performWorkStep({ ...args, facts: current });
  const second = await performWorkStep({ ...args, previous: first.decision,
    facts: { ...current, failure: { ...first.failure, changedCondition: 'Provider reports its endpoint recovered.' } } });
  assert.equal(second.decision.action, 'retry');
  assert.equal(second.value, 'current status');
  assert.equal(calls, 2);
});
