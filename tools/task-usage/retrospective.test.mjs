import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { analyse } from './retrospective.mjs';
import { analyseFile, qualifyWorkEvidence } from './analyse-file.mjs';
import { digest } from './estimate.mjs';

const measurement = value => ({ value, attribution: 'task', source: 'Controlled run' });
function record(arm, id = arm) {
  const count = arm === 'baseline' ? 3 : 2;
  const forecast = { reads: count, workers: 0, verifications: 2, monitoringSteps: 0, retries: 0,
    evidenceBytes: null, inputTokens: null, cachedInputTokens: null, outputTokens: null, credits: null };
  const facts = { status: 'board/item-1@1 In Verification', merge: 'PR/item-1@2 merged' };
  const observed = { reads: measurement(count), workers: measurement(0), verifications: measurement(2),
    evidenceBytes: measurement(35 * count), retries: measurement(0) };
  return {
    caseId: 'original', phase: 'history', arm, setup: 'warm', sources: ['board', 'PR'],
    outcomeKey: 'Delivery status', initialScope: { sources: 2 }, repeatedReads: count - 2, setupReads: 0,
    expectedFacts: facts, actualFacts: { ...facts }, accessVerified: true, provenanceVerified: true,
    verificationPassed: true, strategy: arm === 'baseline' ? 'read-each-time' : 'reuse-exact-read',
    receipt: { schemaVersion: 1, revision: 2, taskId: id, taskClass: 'status-lookup', stage: 'close',
      settings: {}, scope: { sources: 2 }, mixedSettings: false, routeRoles: ['parent'], requiredReview: false,
      forecast: { typical: forecast, high: forecast }, observed,
      observedFloors: Object.fromEntries(Object.keys(forecast).map(unit => [unit, null])),
      outcome: { achieved: true, evidence: 'Both verified facts.' } }
  };
}
const pair = () => [record('baseline'), record('candidate')];
const report = records => analyse({ records, maxRecords: 12, controlled: true });

test('same receipt is counted once; conflicting data or qualification removes the whole ID', () => {
  const [base, candidate] = pair();
  const result = report([base, candidate, structuredClone(base)]);
  assert.equal(result.duplicateRows, 1);
  assert.equal(result.measured.reads, 5);
  assert.equal(result.decision, 'propose');
  for (const edit of [r => r.receipt.observed.reads.value++, r => { r.setup = 'cold'; }]) {
    const changed = structuredClone(base);
    edit(changed);
    const conflict = report([base, candidate, changed]);
    assert.equal(conflict.decision, 'insufficient');
    assert.match(conflict.records[0].reason, /Conflicting/);
    assert.equal(conflict.measured.reads, 2);
  }
});

test('failed attempts and retries count against the route and cannot manufacture savings', () => {
  const abandoned = record('candidate', 'first-attempt');
  abandoned.receipt.outcome = { achieved: false, evidence: 'Abandoned after retry.' };
  abandoned.receipt.observed.retries = measurement(1);
  const result = report([abandoned, ...pair()]);
  assert.equal(result.cases[0].candidate.failedAttempts, 1);
  assert.equal(result.cases[0].candidate.reads, 4);
  assert.equal(result.cases[0].candidate.retries, 1);
  assert.equal(result.decision, 'reject');
});

test('missing, shared and unpriced observations stay unknown', () => {
  for (const edit of [row => delete row.receipt.observed.reads, row => { row.receipt.observed.reads.attribution = 'blended'; }]) {
    const [base, candidate] = pair();
    edit(candidate);
    candidate.receipt.observed.credits = measurement(200);
    const result = report([base, candidate]);
    assert.equal(result.decision, 'insufficient');
    assert.equal(result.measured.reads, null);
    assert.equal(result.measured.credits, null);
  }
});

test('scope drift, missing review and incomparable settings preclude a recommendation', () => {
  for (const edit of [
    row => { row.initialScope.sources = 1; },
    row => { row.sources = ['board']; },
    row => { row.setup = 'cold'; },
    row => { row.receipt.requiredReview = true; },
    row => { row.receipt.settings = { model: 'different' }; },
    row => { row.receipt.revision = 3; row.revisedScopes = [{ sources: 4 }]; },
    row => { row.receipt.revision = 1; },
    row => { row.revisedScopes = [{ sources: 4 }]; },
    row => { row.receipt.revision = 3; },
    row => { row.receipt.stage = 'plan'; }
  ]) {
    const [base, candidate] = pair();
    edit(candidate);
    assert.equal(report([base, candidate]).decision, 'insufficient');
  }
});

test('a strategy change must be identifiable on both arms before a proposal', () => {
  for (const strategy of [undefined, 'reuse-exact-read', 'other']) {
    const [base, candidate] = pair();
    base.strategy = strategy;
    assert.equal(report([base, candidate]).decision, 'insufficient');
  }
});

test('fewer reads cannot mask token or credit regressions and asymmetric coverage', () => {
  for (const unit of ['inputTokens', 'cachedInputTokens', 'outputTokens', 'credits']) {
    const [base, candidate] = pair();
    for (const row of [base, candidate]) {
      row.receipt.settings = { model: 'fixture', effort: 'high', speed: 'normal', billingUnit: 'credits', rateDate: '2026-12-09' };
    }
    base.receipt.observed[unit] = measurement(100);
    assert.equal(report([base, candidate]).decision, 'insufficient');
    candidate.receipt.observed[unit] = measurement(150000);
    assert.equal(report([base, candidate]).decision, 'reject');
    candidate.receipt.observed[unit] = measurement(90);
    assert.equal(report([base, candidate]).decision, 'propose');
  }
});

test('quality failures and a more expensive measured candidate block the change', () => {
  for (const edit of [
    row => delete row.actualFacts.merge, row => { row.accessVerified = false; },
    row => { row.verificationPassed = false; }, row => { row.receipt.observed.workers.value++; }
  ]) {
    const [base, candidate] = pair();
    edit(candidate);
    assert.equal(report([base, candidate]).decision, 'reject');
  }
});

test('renaming identical evidence does not create an independent holdout', () => {
  const reuse = pair().map(r => ({ ...r, phase: 'holdout', caseId: 'new',
    receipt: { ...r.receipt, taskId: 'new-' + r.receipt.taskId } }));
  assert.equal(report([...pair(), ...reuse]).decision, 'insufficient');
  assert.equal(report([...pair(), { ...reuse[0], caseId: 'original' }]).decision, 'insufficient');
});

test('record and byte ceilings apply before comparison, including duplicate inputs', t => {
  const dir = mkdtempSync(join(tmpdir(), 'burn-limit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'private.json');
  assert.equal(analyseFile(file, 0, 1000).overhead.localFilesOpened, 0);
  const records = pair();
  writeFileSync(file, JSON.stringify({ controlled: true, records: [...records, records[0]] }));
  const size = statSync(file).size;
  assert.equal(analyseFile(file, 3, size - 1).overhead.bytesRead, 0);
  assert.equal(analyseFile(file, 2, size).overhead.examined, 0);
  assert.equal(analyseFile(file, 3, size).decision, 'propose');
});

test('the historical Work adapter detects a changed task recorded as one source and verifies its receipt chain', () => {
  const status = record('baseline').receipt;
  status.scope = { sources: 1 };
  status.outcome.evidence = 'board-url returned Open';
  const plan = { taskId: 'second', stage: 'plan', scope: { sources: 1 } };
  const revised = { ...plan, stage: 'revise', previousDigest: digest(plan) };
  const closed = { ...record('candidate').receipt, taskId: plan.taskId, scope: plan.scope, revision: 3,
    previousDigest: digest(revised), outcome: { achieved: true, evidence: 'run-url passed' } };
  const doc = { simple: { row: { url: 'board-url', Status: 'Open' }, request: 'Board status',
      receipt: status, authorityReads: 1, bootstrapReads: 2, verificationChecks: 1 },
    change: { receipts: { plan, revised, closed }, request: 'Check post-merge validation',
      sourceEvidence: [{ merge: 'merged-sha' }, { requestedCommit: 'merged-sha', source: 'run-url', event: 'push', conclusion: 'success' }],
      directAuthorityReads: 2, bootstrap: { moduleReads: 0 } } };
  const result = report(qualifyWorkEvidence(doc));
  assert.equal(result.decision, 'insufficient');
  assert.match(result.records[1].reason, /source count/);
  assert.equal(result.records[1].actualSources, 2);
  assert.equal(closed.scope.sources, 1);
  revised.previousDigest = 'unknown';
  assert.match(report(qualifyWorkEvidence(doc)).records[1].reason, /tied/);
});
