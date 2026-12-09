import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decideRoute } from './route.mjs';

const estimator = fileURLToPath(new URL('./estimate.mjs', import.meta.url));
const facts = {
  goal: 'Find the current Story status', checkpoint: 'Retain the Story ID and unresolved check.',
  permissions: ['status', 'head', 'state', 'specialist', 'review'],
};
const pair = (typical, high = typical) => ({ typical, high });
const observed = (unit, value, attribution = 'task') => ({ [unit]: { value, attribution, source: 'Synthetic task log' } });
const allowance = (unit, limit) => ({ unit, limit, checkpoint: facts.checkpoint });

function estimate(options = {}, previous) {
  const dir = mkdtempSync(join(tmpdir(), 'route-test-'));
  try {
    const request = previous
      ? { operation: 'revise', taskId: previous.taskId, reason: 'New evidence', observed: {}, remaining: { parent: pair({ reads: 1 }) }, ...options }
      : { operation: 'plan', taskClass: 'status-lookup', taskId: 'test', scope: { sources: 1 }, ...options };
    const input = join(dir, 'input.json');
    const output = join(dir, 'receipt.json');
    const args = [estimator, input, output];
    if (previous) {
      const prior = join(dir, 'previous.json');
      writeFileSync(prior, JSON.stringify(previous));
      args.push('--previous', prior);
    }
    writeFileSync(input, JSON.stringify(request));
    execFileSync(process.execPath, args);
    return JSON.parse(readFileSync(output, 'utf8'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const plan = estimate();
const changed = estimate({}, plan);
const route = (extra, previous, receipt = plan) => decideRoute(receipt, { ...facts, ...extra }, previous);

test('current evidence, bounded saved state and a known authority take precedence over a specialist', () => {
  const candidates = { authority: 'status', specialist: { gap: 'Independently assess the migration result', target: 'specialist' } };
  assert.equal(route({ ...candidates, evidence: 'Current authorised Story record', savedState: 'state' }).action, 'use-evidence');
  assert.equal(route({ ...candidates, savedState: 'state' }).action, 'load-checkpoint');
  assert.equal(route(candidates).action, 'direct-read');
  assert.equal(route({ specialist: { target: 'specialist' } }).action, 'stop');
  assert.equal(route({ specialist: candidates.specialist }).action, 'specialist');
});

test('a material change needs a newer receipt and fresh permissions, even after an intermediate stop', () => {
  const first = route({ authority: 'status' });
  const held = route({ authority: 'head', change: 'Also check validation at the merged head' }, first);
  assert.equal(held.action, 'stop');
  assert.equal(route({ authority: 'head' }, held).action, 'stop');
  assert.equal(route({ authority: 'head' }, held, changed).action, 'direct-read');
  assert.equal(route({ authority: 'head', permissions: ['status'] }, held, changed).action, 'stop');
  assert.equal(route({ goal: 'Inspect new scope', authority: 'head' }, first).action, 'stop');
  assert.throws(() => route({}, first, { ...changed, taskId: 'different' }), /mismatch/);
});

test('provider blocks persist across revisions, substitutions, and an attempted transient reclassification', () => {
  for (const kind of ['quota', 'denied', 'unknown']) {
    const initial = route({ authority: 'status' });
    const blocked = route({ failure: { kind, target: 'status' }, authority: 'head' }, initial);
    assert.equal(blocked.action, 'stop');
    assert.equal(blocked.checkpoint, facts.checkpoint);
    const reroute = route({ specialist: { target: 'specialist', gap: 'Read through another worker' } }, blocked, changed);
    assert.equal(reroute.action, 'stop');
    assert.equal(route({ failure: { kind: 'transient', target: 'status', changedCondition: 'Different client' } }, reroute, changed).action, 'stop');
    assert.equal(route({ authority: 'status', restored: { target: 'head', evidence: 'Other access' } }, reroute, changed).action, 'stop');
    assert.equal(route({ authority: 'status', restored: { target: 'status', evidence: 'Provider confirmed restoration' } }, reroute, changed).action, 'direct-read');
  }
});

test('one transient retry requires a changed condition, the original read, and current permission', () => {
  const initial = route({ authority: 'status' });
  const failure = { kind: 'transient', target: 'status' };
  const withoutChange = route({ failure }, initial);
  assert.equal(withoutChange.action, 'stop');
  const retryFacts = { failure: { ...failure, changedCondition: 'Provider has restored the upstream connection' } };
  assert.equal(route({ ...retryFacts, permissions: ['head'] }, withoutChange).action, 'stop');
  assert.equal(route({ failure: { ...retryFacts.failure, target: 'head' } }, initial).action, 'stop');
  const retry = route(retryFacts, withoutChange, changed);
  assert.equal(retry.action, 'retry');
  assert.equal(retry.target, 'status');
  assert.equal(route(retryFacts, retry, changed).action, 'stop');
  assert.equal(route({ evidence: 'Restored source response' }, retry, changed).action, 'use-evidence');
});

test('high review and committed costs survive revision and cannot be spent on optional operations', () => {
  const receipt = estimate({ taskClass: 'bounded-implementation', allowance: allowance('reads', 5),
    allocations: { parent: pair({ reads: 1 }), reviewer: pair({ reads: 1, workers: 1, verifications: 1 }, { reads: 2, workers: 1, verifications: 2 }) } });
  const next = estimate({ observed: observed('reads', 2),
    committed: { monitoring: pair({ reads: 1 }) }, remaining: receipt.allocations }, receipt);
  const optional = { authority: 'head', observed: observed('reads', 2) };
  const decision = route(optional, null, next);
  assert.equal(decision.action, 'stop');
  assert.equal(decision.reviewPending, true);
  assert.equal(decision.budget.projected, 6);
  assert.equal(decision.budget.status, 'exceeds');
  const ready = route({ reviewTarget: 'review', evidence: 'Change ready', savedState: 'state',
    observed: observed('reads', 2), nextCost: { reads: 2 } }, decision, next);
  assert.equal(ready.action, 'independent-review');
  assert.equal(ready.budget.projected, 5);
  assert.equal(route({ reviewTarget: 'review' }, ready, next).action, 'stop');
  assert.throws(() => route({}, ready, { ...next, requiredReview: false }), /Retain/);
});

test('explicit future verification reserve carries forward and can stop work before exhaustion', () => {
  const limited = estimate({ allowance: allowance('reads', 3) });
  const first = route({ authority: 'status', verificationReserve: { reads: 1 }, observed: observed('reads', 0) }, null, limited);
  assert.equal(first.action, 'direct-read');
  const stopped = route({ authority: 'head', observed: observed('reads', 2) }, first, limited);
  assert.equal(stopped.action, 'stop');
  assert.equal(stopped.budget.projected, 4);
  assert.throws(() => route({ authority: 'head', verificationReserve: {} }, stopped, limited), /releasing/);
});

test('partial observations and unknown costs stay unknown, while previously proven floors still stop work', () => {
  const limited = estimate({ allowance: allowance('evidenceBytes', 100),
    allocations: { parent: pair({ evidenceBytes: 60 }) } });
  const opts = { authority: 'status', nextCost: { evidenceBytes: 30 } };
  assert.equal(route(opts, null, limited).budget.status, 'unknown');
  assert.equal(route({ authority: 'status', observed: observed('evidenceBytes', 0) }, null, limited).budget.status, 'unknown');
  const first = route({ ...opts, observed: observed('evidenceBytes', 60) }, null, limited);
  assert.equal(first.budget.projected, 90);
  const held = route({ ...opts, observed: observed('evidenceBytes', 80, 'blended') }, first, limited);
  assert.equal(held.budget.status, 'unknown');
  assert.equal(held.budget.consumed, null);
  const exhausted = route({ ...opts, nextCost: { evidenceBytes: 41 } }, held, limited);
  assert.equal(exhausted.budget.status, 'exceeds');
  assert.throws(() => route({ ...opts, observed: observed('evidenceBytes', 2) }, first, limited), /decreased/);
});

test('a capped composite operation requires its complete cost and one invocation counts as one decision', () => {
  const limited = estimate({ allowance: allowance('reads', 3) });
  const checkpoint = { savedState: 'state', observed: observed('reads', 0) };
  assert.equal(route(checkpoint, null, limited).budget.status, 'unknown');
  assert.equal(route({ ...checkpoint, observed: observed('reads', 3) }, null, limited).budget.status, 'exceeds');
  assert.equal(route({ ...checkpoint, nextCost: { reads: 2 } }, null, limited).action, 'load-checkpoint');
  const worker = { specialist: { target: 'specialist', gap: 'Independent evaluation of separate component' }, observed: observed('reads', 2) };
  assert.equal(route(worker, null, limited).action, 'stop');
  assert.equal(route({ ...worker, nextCost: { reads: 2 } }, null, limited).budget.status, 'exceeds');
  assert.throws(() => route({ ...checkpoint, nextCost: { reads: 0 } }, null, limited), /omits/);
  const calls = estimate({ allowance: allowance('monitoringSteps', 1) });
  const first = route({ authority: 'status', observed: observed('monitoringSteps', 1) }, null, calls);
  assert.equal(first.action, 'direct-read');
  assert.equal(first.decisionCount, 1);
  assert.throws(() => route({ evidence: 'Current status', observed: observed('monitoringSteps', 1) }, first, calls), /current routing decision/);
  assert.equal(route({ evidence: 'Current status', observed: observed('monitoringSteps', 2) }, first, calls).budget.status, 'exceeds');
});

test('review dispatch resumes only after authority restoration and reliable reconciliation of an ambiguous launch', () => {
  const receipt = estimate({ taskClass: 'bounded-implementation' });
  const ready = { reviewTarget: 'review' };
  const initial = route(ready, null, receipt);
  const failed = route({ ...ready, failure: { kind: 'unknown', target: 'review' } }, initial, receipt);
  const restored = { target: 'review', evidence: 'Provider has restored access' };
  const reconcile = { target: 'review', state: 'not-started', evidence: 'The launch receipt confirms no worker started' };
  assert.equal(failed.action, 'stop');
  assert.equal(route({ ...ready, reviewLaunch: reconcile }, failed, receipt).action, 'stop');
  const held = route({ ...ready, restored }, failed, receipt);
  assert.equal(held.action, 'stop');
  assert.equal(route({ ...ready, reviewLaunch: { ...reconcile, target: 'head' } }, held, receipt).action, 'stop');
  assert.equal(route({ ...ready, reviewLaunch: { ...reconcile, evidence: '' } }, held, receipt).action, 'stop');
  assert.equal(route({ ...ready, reviewLaunch: reconcile }, held, receipt).action, 'independent-review');

  const started = estimate({ reviewStartedEvidence: 'Authoritative worker launch event',
    observed: observed('workers', 1), remaining: { reviewer: pair({ verifications: 1 }) } }, receipt);
  assert.equal(route({ ...ready, reviewLaunch: reconcile, restored }, failed, started).action, 'stop');
});

test('confirmed restoration permits current evidence after an exhausted read, and a spent target stays spent', () => {
  const init = route({ savedState: 'state' });
  const failure = { kind: 'transient', target: 'state', changedCondition: 'Provider confirms recovery' };
  const retried = route({ failure }, init);
  assert.equal(retried.operation, 'load-checkpoint');
  const exhausted = route({ failure }, retried);
  assert.equal(exhausted.action, 'stop');
  const restored = { target: 'state', evidence: 'Verified provider response' };
  assert.equal(route({ restored, savedState: 'state' }, exhausted).action, 'stop');
  const answer = route({ restored, evidence: 'Current authorised source already in hand' }, exhausted);
  assert.equal(answer.action, 'use-evidence');
  assert.equal(route({ authority: 'state' }, answer).action, 'stop');
  assert.equal(route({ authority: 'head' }, answer).action, 'direct-read');
});

test('a non-read transient failure can recover without a read retry', () => {
  const worker = route({ specialist: { target: 'specialist', gap: 'Independent evaluation' } });
  const blocked = route({ failure: { kind: 'transient', target: 'specialist', changedCondition: 'Service available' } }, worker);
  assert.equal(blocked.action, 'stop');
  const next = route({ authority: 'head',
    restored: { target: 'specialist', evidence: 'Confirmed provider recovery' } }, blocked);
  assert.equal(next.action, 'direct-read');
  assert.deepEqual(next.retryTargets, []);
});

test('each exact specialist assignment launches once across revisions, including uncertain delivery', () => {
  const request = { specialist: { target: 'specialist', gap: 'Independently verify one migration' } };
  const initial = route(request);
  assert.equal(route(request, initial, changed).action, 'stop');
  const failed = route({ ...request, failure: { kind: 'quota', target: 'specialist' } }, initial);
  const restored = { target: 'specialist', evidence: 'Quota restored' };
  const unresolved = route({ ...request, restored }, failed, changed);
  assert.equal(unresolved.action, 'stop');
  assert.equal(route({ specialist: { ...request.specialist, target: 'other' }, permissions: ['other'] }, unresolved, changed).action, 'specialist');
  const reconciliation = { state: 'not-started', evidence: 'Provider has confirmed no worker started' };
  assert.equal(route({ ...request, specialistLaunch: { ...reconciliation, target: 'head' } }, unresolved, changed).action, 'stop');
  assert.equal(route({ ...request, specialistLaunch: { ...reconciliation, target: 'specialist' } }, unresolved, changed).action, 'specialist');
  const rejected = route({ ...request, failure: { kind: 'denied', target: 'specialist', launchState: 'not-started' } }, initial);
  assert.equal(route(request, rejected).action, 'stop');
  assert.equal(route({ ...request, restored }, rejected).action, 'specialist');
});

test('withheld and then restored permission preserves the original read and its one retry', () => {
  const init = route({ savedState: 'state' });
  const held = route({ permissions: [], failure: { target: 'state', kind: 'transient', changedCondition: 'Provider recovered' } }, init);
  assert.equal(held.action, 'stop');
  const next = route({ authority: 'state', restored: { target: 'state', evidence: 'Access restored' } }, held);
  assert.equal(next.action, 'retry');
  assert.equal(next.operation, 'load-checkpoint');
  assert.deepEqual(next.retryTargets, ['state']);
});
