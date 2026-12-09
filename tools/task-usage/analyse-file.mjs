import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest } from './estimate.mjs';
import { analyse } from './retrospective.mjs';

// Read only the two measured probes in the saved SL-T-012 envelope. The enclosing delivery,
// the warm illustration and the exhausted-budget counterfactual are not independent samples.
export function qualifyWorkEvidence(document) {
  const { simple, change } = document;
  const { plan, revised, closed } = change.receipts;
  const [pr, run] = change.sourceEvidence;
  const status = simple.receipt;
  const historyValid = plan.taskId === revised.taskId && revised.taskId === closed.taskId &&
    plan.stage === 'plan' && revised.stage === 'revise' && digest(plan) === revised.previousDigest &&
    digest(revised) === closed.previousDigest;
  const statusValid = simple.row.Status && simple.row.url && status.outcome.evidence.includes(simple.row.url) &&
    status.outcome.evidence.includes(simple.row.Status) && status.observed.reads.value === simple.bootstrapReads + simple.authorityReads;
  const changedValid = pr?.merge && pr.merge === run?.requestedCommit && run.event === 'push' &&
    closed.outcome.evidence.includes(run.source) && change.sourceEvidence.length === 2 &&
    closed.observed.reads.value === change.directAuthorityReads + change.bootstrap.moduleReads;
  const common = { phase: 'history', arm: 'baseline', setup: 'cold', repeatedReads: 0 };
  return [
    { ...common, caseId: 'single-field', receipt: status, initialScope: status.scope,
      sources: ['Notion board'], outcomeKey: simple.request, setupReads: simple.bootstrapReads,
      expectedFacts: { status: simple.row.Status }, actualFacts: { status: simple.row.Status },
      qualificationError: !statusValid, accessVerified: Boolean(statusValid), provenanceVerified: Boolean(statusValid),
      verificationPassed: simple.verificationChecks > 0 && status.outcome.achieved },
    { ...common, caseId: 'expanded-verification', receipt: closed, initialScope: plan.scope, revisedScopes: [revised.scope],
      sources: ['GitHub PR', 'GitHub Actions'], outcomeKey: change.request, setupReads: change.bootstrap.moduleReads,
      expectedFacts: { revision: pr.merge, conclusion: 'success' },
      actualFacts: { revision: run.requestedCommit, conclusion: run.conclusion },
      qualificationError: !historyValid || !changedValid, accessVerified: Boolean(changedValid),
      provenanceVerified: Boolean(changedValid), verificationPassed: closed.outcome.achieved && run.conclusion === 'success',
      scopeChanged: digest(plan.scope) !== digest(revised.scope) || change.directAuthorityReads !== plan.scope.sources }
  ];
}

// The byte cap is enforced before parsing, and a short or changing file cannot become a partial cohort.
export function analyseFile(path, maxRecords, maxBytes) {
  const start = performance.now();
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || maxBytes > 1048576 ||
      !Number.isSafeInteger(maxRecords) || maxRecords < 0 || maxRecords > 64) {
    throw Error('Provide bounds of 0–64 records and 0–1048576 input bytes.');
  }
  const overhead = { localFilesOpened: 0, bytesRead: 0 };
  function finish(report) {
    return { ...report, overhead: { ...report.overhead, ...overhead, elapsedMs: performance.now() - start } };
  }
  function stop(reason) {
    return finish({ decision: 'insufficient', reason, recommendation: null, liveChangeAuthorised: false,
      next: 'Supply a smaller complete authorised comparison.', overhead: { examined: 0, workerStarts: 0 } });
  }
  if (!maxRecords || !maxBytes) return stop('No remaining allowance for this retrospective.');
  const fd = openSync(path, 'r');
  overhead.localFilesOpened++;
  let document;
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > maxBytes) return stop('The evidence input exceeds the byte allowance or is not a regular file.');
    const data = Buffer.alloc(stat.size);
    while (overhead.bytesRead < data.length) {
      const n = readSync(fd, data, overhead.bytesRead, data.length - overhead.bytesRead);
      if (!n) return stop('The evidence input changed during the read.');
      overhead.bytesRead += n;
    }
    const after = fstatSync(fd);
    if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) return stop('The evidence input changed during the read.');
    document = JSON.parse(data.toString('utf8'));
  } finally { closeSync(fd); }
  if (document.story === 'SL-T-012') {
    if (maxRecords < 2) return stop('The allowance must cover both SL-T-012 probes.');
    const report = analyse({ records: qualifyWorkEvidence(document), controlled: false, maxRecords });
    return finish(report);
  }
  return finish(analyse({ records: document.records, controlled: document.controlled, maxRecords }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [, , path, records, bytes] = process.argv;
    console.log(JSON.stringify(analyseFile(path, Number(records), Number(bytes)), null, 2));
  } catch {
    console.error('Cannot verify the private input. Check the authorised file, schema and limits. No recommendation.');
    process.exitCode = 1;
  }
}
