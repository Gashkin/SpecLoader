import test from 'node:test';
import assert from 'node:assert/strict';
import { createReplayReader, runReplay } from './replay-retrospective.mjs';

test('paired synthetic history precedes a new held-out case and an incomplete negative control', async () => {
  const { proposal, trial, incomplete } = await runReplay();
  assert.equal(proposal.decision, 'propose');
  assert.equal(trial.decision, 'supported');
  assert.equal(incomplete.decision, 'reject');
  for (const report of [proposal, trial, incomplete]) {
    assert.equal(report.controlled, true);
    assert.equal(report.liveChangeAuthorised, false);
  }
  assert.deepEqual(proposal.cases.map(pair => pair.phase), ['history']);
  const history = trial.cases.find(pair => pair.phase === 'history');
  const holdout = trial.cases.find(pair => pair.phase === 'holdout');
  assert.equal(proposal.cases[0].caseId, history.caseId);
  assert.notEqual(history.caseId, holdout.caseId);
  assert.equal(new Set(trial.records.map(record => record.taskId)).size, 4);
  for (const { baseline, candidate } of [history, holdout]) {
    assert.deepEqual([baseline.reads, candidate.reads], [3, 2]);
    assert.deepEqual([baseline.repeatedReads, candidate.repeatedReads], [1, 0]);
    assert.deepEqual([baseline.verifications, candidate.verifications], [2, 2]);
    assert.deepEqual([baseline.monitoringSteps, candidate.monitoringSteps], [3, 3]);
    assert.ok(baseline.evidenceBytes > candidate.evidenceBytes && candidate.evidenceBytes > 0);
    assert.equal(candidate.credits, null);
  }
  const rejected = incomplete.records.find(record => record.phase === 'holdout' && record.arm === 'candidate');
  assert.equal(rejected.caseId, holdout.caseId);
  assert.equal(rejected.measured.reads, 1);
  assert.equal(rejected.measured.verifications, 2);
  assert.equal(rejected.measured.failedAttempts, 1);
  assert.equal(incomplete.recommendation, null);
});

const plan = taskId => ({
  schemaVersion: 1, stage: 'plan', revision: 1, taskClass: 'status-lookup', requiredReview: false,
  taskId, allocations: { parent: { typical: { reads: 2 }, high: { reads: 3 } } },
});

test('reuse is limited to one task, permission set and immutable revision', async () => {
  const first = 'board/story@1', next = 'board/story@2';
  const grants = [first, next], fetched = [];
  const bindings = grants.map(target => ({ action: 'direct-read', target, run() {
    fetched.push(target);
    return { target };
  } }));
  const reader = createReplayReader(plan('one'), bindings, true);
  await reader.read(first, grants);
  await reader.read(first, grants);
  await reader.read(next, grants);
  await reader.read(next, [next]);
  await createReplayReader(plan('two'), bindings, true).read(next, [next]);
  assert.deepEqual(fetched, [first, next, next, next]);
  assert.deepEqual(reader.actions, ['direct-read', 'use-evidence', 'direct-read', 'direct-read']);
  await assert.rejects(reader.read(next, []), /unavailable/);
  assert.equal(fetched.length, 4);
});

test('a mismatched return cannot seed the saved evidence', async () => {
  const target = 'board/story@3';
  const reader = createReplayReader(plan('three'), [
    { action: 'direct-read', target, run: () => ({ target: 'board/story@2' }) },
  ], true);
  await assert.rejects(reader.read(target, [target]), /different revision/);
  await assert.rejects(reader.read(target, [target]), /different revision/);
  assert.deepEqual(reader.actions, ['direct-read', 'direct-read']);
});
