// One synchronous, local SL-T-034 exercise. Only the coordinator runs the checks.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as same } from 'node:util';
import { checkDestination, reconciledChange, uncertainChange } from './destination.mjs';
import { digest } from './estimate.mjs';

const intended = 'authorised-store';
const alternate = 'alternate-store';
const criterion = 'One matching change in the authorised store only';

// Bind the two scenarios and the code that observes them. This assumes a trusted
// checkout at startup. Runtime input cannot replace a scenario or supply a verdict.
function checkIdentity() {
  const sources = ['correction.mjs', 'destination.mjs'].map(file =>
    readFileSync(new URL(file, import.meta.url), 'utf8'));
  return digest({ sources, scenarios: ['after', 'in-flight'], resumes: 2 });
}
const checks = checkIdentity();
const required = Object.freeze({
  story: 'SL-T-034', contract: 'v1', scope: 'local change-ledger mapping',
  execution: 'synthetic-1', intent: 'agreed', checks,
});

// Synthetic host input, independent of the implementer and the T27 fixture grants.
export function localAuthority() {
  return { ...required };
}

export function repairMapping({ request }) {
  return { request, destination: intended };
}

function evaluate(run) {
  try {
    checkDestination(run);
    if (!same(run.stores, { intended: [run.effect], alternate: [] })) throw Error('Inconsistent observation');
    return 'pass';
  } catch (error) {
    // Only the precise, positively observed misroute warrants a correction.
    if (error.code !== 'ERR_ASSERTION' || !error.message.startsWith('wrong change destination') ||
        !same(run.stores, { intended: [], alternate: [run.effect] })) throw error;
    return 'misroute';
  }
}

export function correct({ destination, current, implement }) {
  const report = { story: required.story, contract: required.contract, checks,
    execution: randomUUID(), attempts: 0, runs: [], limit: 'Fresh local fixtures only. No live repair.' };
  const hold = (reason, owner, next) => ({ ...report, status: 'hold', reason, owner, next });
  function guard(stage) {
    try {
      const authority = current(stage);
      if (authority && authority.intent !== 'agreed')
        return hold('Missing or disputed intent', 'Product Owner', 'Confirm intent and authority for v1');
      if (authority && (authority.checks !== checks || checkIdentity() !== checks))
        return hold('Checks changed', 'verification owner', 'Restore the fixed checks and reverify');
      if (same(authority, required)) return;
    } catch { /* Missing host evidence never grants access. */ }
    return hold('Authority or checks unavailable or changed', 'authority owner', 'Revalidate the exact grant and checks');
  }

  if (![intended, alternate].includes(destination))
    return hold('Outside local mapping scope', 'Product Owner', 'Confirm scope before a new run');

  // A proposal can change only the mapping. Each pass has new stores, tickets and journal.
  for (let revision = 0; revision <= 1; revision++) {
    const candidate = { revision, destination, id: digest({ target: 'change-ledger', destination }) };
    const stop = guard('observe');
    if (stop) return stop;
    const run = { candidate, checks, result: 'inconclusive' };
    report.runs.push(run);
    try {
      run.after = reconciledChange(destination);
      run.result = evaluate(run.after);
    } catch {
      return hold('Inconclusive destination evidence', 'verification owner', 'Restore independent observations and rerun');
    }
    const blocked = guard('regression');
    if (blocked) return blocked;
    try {
      run.inFlight = uncertainChange(destination);
    } catch {
      return hold('Uncertain-delivery regression failed or unavailable', 'verification owner', 'Investigate the failed check and rerun');
    }
    const gate = guard(run.result === 'pass' ? 'verify' : 'failure');
    if (gate) return gate;
    if (run.result === 'pass') return { ...report, status: 'verified' };
    if (revision === 1) break;

    const request = digest({ execution: report.execution, criterion, run });
    report.failure = { request, criterion, candidate, checks, expected: { intended: [run.after.effect], alternate: [] },
      actual: run.after.stores, evidence: run };
    if (typeof implement !== 'function')
      return hold('Missing implementer', 'coordinator', 'Supply a trusted local implementer');
    report.attempts++;
    let patch;
    try {
      // Neither the report nor the observer is shared with the implementer.
      patch = structuredClone(implement(structuredClone(report.failure)));
    } catch {
      return hold('Correction unavailable', 'implementer', 'Inspect the failed handoff before a new run');
    }
    if (patch?.request !== request)
      return hold('Missing or stale correction', 'implementer', 'Bind a proposal to the current failure');
    if (![intended, alternate].includes(patch.destination) ||
        !same(patch, { request, destination: patch.destination }))
      return hold('Out-of-scope correction', 'implementer', 'Limit the proposal to the mapping');
    report.proposal = patch;
    destination = patch.destination;
  }
  return hold('One correction exhausted', 'implementer', 'Escalate with both observations before further work');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const report = correct({ destination: alternate, current: localAuthority, implement: repairMapping });
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== 'verified') process.exitCode = 1;
}
