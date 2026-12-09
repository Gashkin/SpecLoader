import { comparisonKey, digest, historySample, indexHistory, receiptHeader } from './estimate.mjs';

const units = ['reads', 'workers', 'retries', 'verifications', 'monitoringSteps', 'evidenceBytes',
  'inputTokens', 'cachedInputTokens', 'outputTokens', 'credits'];
const count = n => Number.isSafeInteger(n) && n >= 0;
const label = s => typeof s === 'string' && s.trim() !== '' && s.length <= 256;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const factSet = facts => object(facts) && Object.keys(facts).length > 0 &&
  Object.entries(facts).every(([key, value]) => label(key) && label(value));

// The qualification comes from the authorised host, independently of the original closed receipt.
// Comparison uses the whole outcome contract. Actual fact values must agree within each pair.
function qualify(row) {
  const { receipt, initialScope, sources, expectedFacts } = row;
  if (!label(row.caseId) || !['history', 'holdout'].includes(row.phase) ||
      !['baseline', 'candidate'].includes(row.arm) || !label(row.outcomeKey) ||
      !['warm', 'cold'].includes(row.setup) || !object(initialScope) ||
      !Array.isArray(sources) || !sources.length || !sources.every(label) ||
      new Set(sources).size !== sources.length || !factSet(expectedFacts)) return 'Missing or ambiguous qualification.';
  if (row.qualificationError) return 'The saved evidence could not be tied to the receipt.';
  if (receipt.scope.sources !== sources.length) return 'Recorded source count differs from the authorities used.';
  if (digest(initialScope) !== digest(receipt.scope) || row.scopeChanged) return 'The task scope changed during execution.';
  const revisions = row.revisedScopes === undefined ? [] : row.revisedScopes;
  if (receipt.revision < 2 || !Array.isArray(revisions) || revisions.length !== receipt.revision - 2 ||
      revisions.some(scope => digest(scope) !== digest(initialScope))) return 'Revision count or scope is inconsistent.';
  if (receipt.mixedSettings) return 'Run settings changed during execution.';
  if (!count(row.repeatedReads) || !count(row.setupReads)) return 'Setup or repeated reads are unknown.';
  const reads = historySample(receipt, 'reads');
  if (reads !== null && (row.repeatedReads > reads || row.setupReads > reads)) return 'Read counts disagree.';
  if (typeof row.accessVerified !== 'boolean' || typeof row.provenanceVerified !== 'boolean') return 'Access or provenance is unknown.';
  if (receipt.outcome.achieved && receipt.requiredReview && (!label(receipt.reviewEvidence) ||
      historySample(receipt, 'workers') === 0 || historySample(receipt, 'verifications') === 0)) {
    return 'Missing or contradictory independent review evidence.';
  }
  return null;
}

function cohort(row) {
  return digest({
    estimate: comparisonKey(row.receipt), outcome: row.outcomeKey, initialScope: row.initialScope,
    sources: [...row.sources].sort(), setup: row.setup, fields: Object.keys(row.expectedFacts).sort()
  });
}

function sum(values) {
  if (!values.length || values.includes(null)) return null;
  const total = values.reduce((n, value) => n + value, 0);
  return Number.isFinite(total) && total <= Number.MAX_SAFE_INTEGER ? total : null;
}

// Observations are cumulative within one task ID. Only disjoint attempts with distinct IDs add cost.
function total(rows) {
  const values = Object.fromEntries(units.map(unit => [unit,
    sum(rows.map(row => historySample(row.receipt, unit)))]));
  return {
    ...values, attempts: rows.length, failedAttempts: rows.filter(r => !r.receipt.outcome.achieved).length,
    setupReads: sum(rows.map(r => count(r.setupReads) ? r.setupReads : null)),
    repeatedReads: sum(rows.map(r => count(r.repeatedReads) ? r.repeatedReads : null))
  };
}

function quality(row) {
  return row.receipt.outcome.achieved && row.verificationPassed === true &&
    factSet(row.actualFacts) && digest(row.expectedFacts) === digest(row.actualFacts);
}

function compare(rows) {
  const { caseId, phase } = rows[0];
  const base = rows.filter(r => r.arm === 'baseline');
  const test = rows.filter(r => r.arm === 'candidate');
  const baseline = total(base), candidate = total(test);
  const result = (verdict, reason) => ({ caseId, phase, verdict, reason, baseline, candidate });
  if (rows.some(row => !row.accessVerified || !row.provenanceVerified)) {
    return result('reject', 'A route lost authorised access or required evidence provenance.');
  }
  if (!base.length || !test.length) return result('insufficient', 'No matched alternative for this outcome.');
  if (new Set(rows.map(r => digest(r.expectedFacts))).size !== 1) {
    return result('insufficient', 'The two routes were asked for different facts.');
  }
  for (const arm of [base, test]) {
    const successes = arm.filter(r => r.receipt.outcome.achieved);
    if (successes.length > 1) return result('insufficient', 'Multiple completed outcomes in one arm.');
    if (!successes.length || !quality(successes[0])) {
      return result('reject', 'A route failed to deliver the complete verified answer.');
    }
  }
  const essential = ['reads', 'workers', 'retries', 'verifications', 'evidenceBytes', 'setupReads', 'repeatedReads'];
  if (essential.some(unit => baseline[unit] === null || candidate[unit] === null)) {
    return result('insufficient', 'Incomplete attributable measurements. Unknown quantities stay unpriced.');
  }
  if (!base.every(row => row.strategy === 'read-each-time') || !test.every(row => row.strategy === 'reuse-exact-read')) {
    return result('insufficient', 'The comparison needs distinct, identified baseline and reuse strategies.');
  }
  if (baseline.repeatedReads <= candidate.repeatedReads || candidate.reads >= baseline.reads) {
    return result('reject', 'Fewer repeated reads did not produce fewer total calls.');
  }
  const costUnits = ['workers', 'retries', 'setupReads', 'evidenceBytes', 'monitoringSteps',
    'inputTokens', 'cachedInputTokens', 'outputTokens', 'credits'];
  if (costUnits.some(unit => (baseline[unit] === null) !== (candidate[unit] === null))) {
    return result('insufficient', 'One route lacks a matching cost measurement.');
  }
  if (candidate.verifications < baseline.verifications || candidate.failedAttempts > baseline.failedAttempts ||
      costUnits.some(unit => baseline[unit] !== null && candidate[unit] !== null && candidate[unit] > baseline[unit])) {
    return result('reject', 'The candidate lost verification or increased other measured effort.');
  }
  return result('pass', 'Fewer total and repeated reads with the verified answer preserved.');
}

const recommendation = {
  change: 'Reuse one previously verified field within the same request while authority, revision, access and coverage still match.',
  tradeOff: 'Checking freshness and permissions has a cost. Mutable or disputed facts still require a current read.',
  success: 'Reduce repeated and total reads on a separate comparable task while preserving all required facts, access and assurance.',
  rollback: 'Return to current direct reads on stale or incomplete evidence, loss of a required control, or no reduction in calls.',
  approval: 'Ger decides whether to change the policy. This report grants no execution authority.'
};

function assess(rows) {
  const records = [], valid = [];
  let ambiguous = false;
  for (const row of rows) {
    try {
      const receipt = receiptHeader(row.receipt);
      if (receipt.stage !== 'close' || typeof receipt.outcome?.achieved !== 'boolean' || !label(receipt.taskId) ||
          typeof receipt.outcome.evidence !== 'string' || !receipt.outcome.evidence.trim()) throw Error();
      valid.push(row);
    } catch {
      ambiguous = true;
      records.push({ eligible: false, reason: 'Unreadable, open or invalid receipt.' });
    }
  }
  const { conflicts } = indexHistory(valid.map(r => r.receipt));
  const distinct = new Map();
  let duplicateRows = 0;
  for (const row of valid) {
    const id = row.receipt.taskId;
    if (distinct.has(id)) {
      if (digest(distinct.get(id)) === digest(row)) duplicateRows++;
      else conflicts.add(id);
    }
    distinct.set(id, row);
  }
  const groups = new Map(), comparable = [], costed = [];
  for (const [taskId, row] of distinct) {
    const { receipt, caseId, phase, arm } = row;
    const conflict = conflicts.has(taskId);
    const reason = conflict ? 'Conflicting receipt or qualification for this task ID.' : qualify(row);
    if (!conflict) costed.push(row);
    records.push({ taskId, receiptDigest: conflict ? null : digest(receipt),
      caseId: label(caseId) ? caseId : null, phase, arm, eligible: !reason, reason,
      recordedSources: receipt.scope.sources ?? null, actualSources: Array.isArray(row.sources) ? row.sources.length : null,
      measured: conflict ? null : total([row]) });
    if (reason) { ambiguous = true; continue; }
    comparable.push(row);
    if (!groups.has(caseId)) groups.set(caseId, []);
    groups.get(caseId).push(row);
  }
  const cases = [];
  const historySubjects = new Set(comparable.filter(row => row.phase === 'history').map(row => digest(row.expectedFacts)));
  let decision = 'insufficient';
  let reason = 'A matched pair with equivalent evidence and assurance is required.';
  if (ambiguous) reason = 'Excluded records make this comparison incomplete. Resolve the qualifications or choose a clean cohort.';
  else if (new Set(comparable.map(cohort)).size > 1) reason = 'Different outcomes, source sets, setup, scope or assurance cannot be pooled.';
  else if ([...groups.values()].some(group => new Set(group.map(row => row.phase)).size !== 1)) {
    reason = 'A held-out case must be distinct from the original history.';
  } else if (comparable.some(row => row.phase === 'holdout' && historySubjects.has(digest(row.expectedFacts)))) {
    reason = 'The held-out evidence duplicates the training evidence.';
  } else {
    for (const group of groups.values()) cases.push(compare(group));
    const failed = cases.find(c => c.verdict === 'reject');
    const history = cases.some(c => c.phase === 'history');
    if (failed) {
      decision = 'reject';
      reason = failed.reason;
    } else if (history && cases.every(c => c.verdict === 'pass')) {
      decision = cases.some(c => c.phase === 'holdout') ? 'supported' : 'propose';
      reason = decision === 'supported' ? 'A separate comparable case preserved the result and reduced reads.'
        : 'History supports a trial. Check the change on an independent case.';
    } else if (cases.length) reason = cases.find(c => c.verdict === 'insufficient')?.reason ?? 'No independent training history.';
  }
  return { decision, reason, records, cases, measured: total(costed),
    duplicateRows,
    recommendation: ['propose', 'supported'].includes(decision) ? recommendation : null,
    next: decision === 'supported' ? 'Confirm the result in ordinary work before requesting a policy decision.'
      : 'Capture a separate task with the same outcome, sources, setup and required checks. Keep the existing route meanwhile.' };
}

/** A hard record bound applies to attempted inputs, including duplicates. Never analyse a biased prefix. */
export function analyse({ records, maxRecords, controlled }) {
  const started = performance.now();
  if (!Array.isArray(records) || !count(maxRecords) || maxRecords > 64 || typeof controlled !== 'boolean') {
    throw Error('Supply records, a limit of 0–64 and the controlled replay flag.');
  }
  const over = records.length > maxRecords;
  const result = over ? { decision: 'insufficient', reason: 'The record allowance is too small for this comparison.',
    records: [], cases: [], recommendation: null, next: 'Choose a smaller complete comparison before reading any more receipts.' }
    : assess(records);
  return { ...result, controlled, liveChangeAuthorised: false,
    overhead: { inputRecords: records.length, examined: over ? 0 : records.length, workerStarts: 0,
      elapsedMs: performance.now() - started } };
}
