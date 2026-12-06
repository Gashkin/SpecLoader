import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./estimate.mjs', import.meta.url));

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'task-usage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let next = 0;
  return function run(request, output, options = [], expectSuccess = true) {
    const input = join(dir, 'request-' + next++ + '.json');
    const destination = join(dir, output);
    writeFileSync(input, JSON.stringify(request));
    const args = options.flatMap(([flag, file]) => [flag, join(dir, file)]);
    const result = spawnSync(process.execPath, [cli, input, destination, ...args], { encoding: 'utf8' });
    if (!expectSuccess) {
      assert.notEqual(result.status, 0, 'invalid request should fail');
      return existsSync(destination) ? JSON.parse(readFileSync(destination, 'utf8')) : null;
    }
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(readFileSync(destination, 'utf8'));
  };
}

const settings = { model: 'example-model', effort: 'high', speed: 'standard' };
const lookup = (id) => ({
  operation: 'plan', taskId: id, taskClass: 'status-lookup', scope: { sources: 2 }, settings,
});
const count = (value) => ({ value, attribution: 'task', source: 'Example run log' });
const closed = (id) => ({
  operation: 'close', taskId: id, observed: { reads: count(3), evidenceBytes: count(800) },
  outcome: { achieved: true, evidence: 'The exact work ID and PR state were matched.' },
  varianceReason: 'One extra source clarified the revision.',
});

test('a live-style lookup produces an immutable receipt; missing usage stays unknown', t => {
  const run = workspace(t);
  const plan = lookup('status-one');
  const first = run(plan, 'plan');
  assert.equal(first.requiredReview, false);
  assert.ok(first.forecast.typical.reads > 0);
  assert.equal(first.forecast.typical.credits, null);
  assert.deepEqual(run(plan, 'plan'), first);
  const conflict = run(lookup('another-task'), 'plan', [], false);
  assert.deepEqual(conflict, first);
  const close = run(closed(plan.taskId), 'close', [['--previous', 'plan']]);
  assert.equal(close.reconciliation.reads.observed, 3);
  assert.equal(close.reconciliation.credits.observed, null);
  const next = lookup('status-two');
  const once = run(next, 'next', [['--history', 'close']]);
  const twice = run(next, 'next-again', [['--history', 'close'], ['--history', 'close']]);
  assert.deepEqual(twice.calibration, once.calibration);
  assert.deepEqual(twice.forecast, once.forecast);
});

test('an implementation reserves review and reports additional work following a retry', t => {
  const run = workspace(t);
  const taskId = 'patch-one';
  const p = run({ operation: 'plan', taskClass: 'bounded-implementation', taskId, scope: { modules: 1 }, settings }, 'p');
  assert.equal(p.requiredReview, true);
  assert.ok(p.allocations.reviewer);
  const alloc = (reads, workers, retries, verifications) => ({
    typical: { reads, workers, retries, verifications },
    high: { reads: reads + 1, workers, retries, verifications },
  });
  const revise = {
    operation: 'revise', taskId, reason: 'One failed check requires another read and verification.',
    observed: { reads: count(4), workers: count(0), retries: count(0), verifications: count(1) },
    remaining: { parent: alloc(2, 0, 1, 1) },
    committed: { reviewer: alloc(1, 1, 0, 1) },
  };
  const revised = run(revise, 'r', [['--previous', 'p']]);
  assert.equal(revised.forecast.typical.reads, 7);
  assert.equal(revised.forecast.typical.retries, 1);
  assert.equal(revised.forecast.typical.workers, 1);
  assert.equal(revised.forecast.typical.credits, null);
  assert.equal(run(closed(taskId), 'invalid', [['--previous', 'r']], false), null);
  assert.equal(run({ ...closed(taskId), reviewEvidence: 'Example reviewer', observed: { reads: count(3) } }, 'falling-count', [['--previous', 'r']], false), null);
  const close = run({ ...closed(taskId), observed: { reads: count(7), verifications: count(3), workers: count(1), retries: count(1) }, reviewEvidence: 'Example independent review receipt' }, 'c', [['--previous', 'r']]);
  assert.equal(close.stage, 'close');
  assert.equal(run({ ...revise, taskId: 'wrong' }, 'wrong', [['--previous', 'r']], false), null);
});

test('unattributable readings remain unknown at close', t => {
  const run = workspace(t);
  const taskId = 'mixed';
  run(lookup(taskId), 'p');
  const request = closed(taskId);
  request.observed.credits = { value: 12, attribution: 'blended', source: 'Account total across concurrent work' };
  const receipt = run(request, 'c', [['--previous', 'p']]);
  assert.equal(receipt.reconciliation.credits.observed, null);
  assert.equal(receipt.reconciliation.credits.varianceFromTypical, null);
});

test('only distinct completed comparable tasks calibrate the next forecast', t => {
  const run = workspace(t);
  const history = [];
  for (const [id, reads, sources, achieved] of [
    ['one', 5, 2, true], ['two', 6, 2, true], ['three', 7, 2, true],
    ['larger', 50, 20, true], ['failed', 80, 2, false],
  ]) {
    run({ ...lookup(id), scope: { sources } }, id + '-p');
    const end = closed(id);
    end.observed.reads = count(reads);
    end.outcome.achieved = achieved;
    run(end, id + '-c', [['--previous', id + '-p']]);
    history.push(['--history', id + '-c']);
  }
  const estimate = run(lookup('fresh'), 'f', [...history, history[0]]);
  assert.equal(estimate.calibration.units.reads.sampleCount, 3);
  assert.equal(estimate.forecast.typical.reads, 6);
  assert.ok(estimate.forecast.high.reads >= 7);
  assert.equal(estimate.forecast.typical.credits, null);
});

test('an allowance flags the high case and preserves the recovery instruction', t => {
  const run = workspace(t);
  const p = run({ ...lookup('tight'), allowance: { unit: 'reads', limit: 2, checkpoint: 'Save the checked revision.' } }, 'p');
  assert.equal(p.allowance.status, 'at-risk');
  const r = run({
    operation: 'revise', taskId: 'tight', reason: 'One extra source is required.',
    observed: { reads: count(2) }, remaining: { parent: { typical: { reads: 1 }, high: { reads: 2 } } },
  }, 'r', [['--previous', 'p']]);
  assert.equal(r.allowance.status, 'exceeds');
  assert.equal(r.allowance.checkpoint, 'Save the checked revision.');
});

test('the published implementation example counts each role and token category once', t => {
  const request = JSON.parse(readFileSync(new URL('./implementation.example.json', import.meta.url), 'utf8'));
  const r = workspace(t)(request, 'p');
  assert.equal(r.forecast.typical.workers, 1);
  assert.equal(r.forecast.typical.monitoringSteps, 1);
  assert.deepEqual(['inputTokens', 'cachedInputTokens', 'outputTokens'].map(k => r.forecast.typical[k]), [25000, 20000, 5000]);
  assert.deepEqual(['inputTokens', 'cachedInputTokens', 'outputTokens'].map(k => r.forecast.high[k]), [60000, 80000, 12000]);
  assert.equal(r.forecast.typical.credits, null);
});

test('an in-flight reviewer is counted once and missing readings preserve the measured floor', t => {
  const run = workspace(t);
  const taskId = 'in-flight';
  run({ operation: 'plan', taskClass: 'bounded-implementation', taskId, scope: { modules: 1 } }, 'p');
  const pending = { reviewer: { typical: { verifications: 1 }, high: { verifications: 1 } } };
  const revise = {
    operation: 'revise', taskId, reason: 'Reviewer started; checking final evidence.',
    reviewStartedEvidence: 'Independent reviewer started.',
    observed: { workers: count(1), reads: count(5), verifications: count(1) },
    committed: pending, remaining: {},
  };
  const r = run(revise, 'r', [['--previous', 'p']]);
  assert.equal(r.forecast.typical.workers, 1);
  assert.equal(r.forecast.typical.verifications, 2);
  const missing = run({ ...revise, observed: {} }, 'r2', [['--previous', 'r']]);
  assert.equal(missing.forecast.typical.reads, null);
  const invalid = { ...closed(taskId), reviewEvidence: 'Independent review completed.', observed: { reads: count(4) } };
  assert.equal(run(invalid, 'lower', [['--previous', 'r2']], false), null);
  assert.equal(run({ ...invalid, observed: { workers: count(0) } }, 'zero', [['--previous', 'r2']], false), null);
});

test('whole-task history cannot hide a known role budget when another role has unknown usage', t => {
  const run = workspace(t);
  const history = [];
  function plan(taskId, inputTokens) {
    return {
      operation: 'plan', taskClass: 'bounded-implementation', taskId, scope: { modules: 1 }, settings,
      allocations: { parent: { typical: { inputTokens }, high: { inputTokens } } },
      allowance: { unit: 'inputTokens', limit: 100, checkpoint: 'Save the patch and pending review.' },
    };
  }
  for (const id of ['case-a', 'case-b', 'case-c']) {
    run(plan(id, 5), id + 'p');
    run({ ...closed(id), observed: { inputTokens: count(10), workers: count(1), verifications: count(1) },
      reviewEvidence: 'Independent review complete.' }, id + 'c', [['--previous', id + 'p']]);
    history.push(['--history', id + 'c']);
  }
  const r = run(plan('larger', 1000), 'p', history);
  assert.equal(r.calibration.units.inputTokens.sampleCount, 3);
  assert.equal(r.forecast.typical.inputTokens, null);
  assert.equal(r.forecastFloor.typical.inputTokens, 1000);
  assert.equal(r.allowance.status, 'exceeds');
});

test('missing a later reading cannot erase the measured minimum plus outstanding work', t => {
  const run = workspace(t);
  const taskId = 'later-gap';
  run({ ...lookup(taskId), allowance: { unit: 'reads', limit: 6, checkpoint: 'Save source pointers.' } }, 'p');
  const role = reads => ({ typical: { reads }, high: { reads } });
  const revise = { operation: 'revise', taskId, reason: 'Extra sources', observed: { reads: count(4) }, remaining: { parent: role(1) } };
  run(revise, 'r', [['--previous', 'p']]);
  const r = run({ ...revise, observed: {}, committed: { worker: role(3) }, remaining: { parent: role(2) } }, 'r2', [['--previous', 'r']]);
  assert.equal(r.forecast.typical.reads, null);
  assert.equal(r.forecastFloor.typical.reads, 9);
  assert.equal(r.allowance.status, 'exceeds');
});

test('split review reservations work, and review evidence cannot contradict a zero reading', t => {
  const run = workspace(t);
  const taskId = 'split';
  run({ operation: 'plan', taskClass: 'bounded-implementation', taskId, scope: { modules: 1 } }, 'p');
  const same = values => ({ typical: values, high: values });
  const r = run({ operation: 'revise', taskId, reason: 'Booked the reviewer; verification is still outstanding.',
    observed: { workers: count(0), verifications: count(0) },
    committed: { reviewer: same({ workers: 1 }) }, remaining: { reviewer: same({ verifications: 1 }) } }, 'r', [['--previous', 'p']]);
  assert.equal(r.forecast.typical.workers, 1);
  assert.equal(r.forecast.typical.verifications, 1);
  for (const zero of ['workers', 'verifications']) {
    assert.equal(run({ ...closed(taskId), observed: { [zero]: count(0) }, reviewEvidence: 'Claims the review completed.' }, zero, [['--previous', 'r']], false), null);
  }
});
