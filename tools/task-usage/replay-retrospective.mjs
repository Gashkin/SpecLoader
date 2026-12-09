// A closed synthetic experiment. No live connector, project state or routing policy changes.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyse } from './retrospective.mjs';
import { decideRoute } from './route.mjs';
import { performWorkStep } from './work-step.mjs';

const estimator = fileURLToPath(new URL('./estimate.mjs', import.meta.url));
const goal = 'current delivery status';
const sources = ['board', 'pull-request'];

// Each target pins an immutable synthetic revision. A different grant set invalidates
// every saved answer, including when a previous grant is later restored.
export function createReplayReader(receipt, bindings, reuse) {
  const saved = new Map(), actions = [];
  let previous, grants;
  async function read(target, permissions) {
    const current = JSON.stringify(permissions);
    if (grants !== current) saved.clear();
    grants = current;
    const cached = reuse && permissions.includes(target) && saved.has(target);
    const facts = { goal, checkpoint: 'Retain the synthetic Story identity.', authority: target,
      permissions, evidence: cached ? 'Exact authorised revision already read in this task.' : undefined };
    const step = await performWorkStep({ decideRoute, receipt, previous, facts, bindings });
    previous = step.decision;
    actions.push(previous.action);
    if (previous.action === 'use-evidence' && cached) return saved.get(target);
    if (!step.invoked || step.failure || step.value?.target !== target) {
      throw new Error('Synthetic read unavailable or returned a different revision');
    }
    if (reuse) saved.set(target, step.value);
    return step.value;
  }
  return { read, actions };
}

function estimate(dir, request) {
  const input = join(dir, 'request.json'), output = join(dir, request.operation + '.json');
  writeFileSync(input, JSON.stringify(request), { mode: 0o600 });
  const args = request.operation === 'plan' ? [] : ['--previous', join(dir, 'plan.json')];
  execFileSync(process.execPath, [estimator, input, output, ...args]);
  return JSON.parse(readFileSync(output, 'utf8'));
}

async function runArm({ caseId, phase, board, pull, expectedFacts }, arm, omitPull = false) {
  const dir = mkdtempSync(join(tmpdir(), 'specloader-replay-'));
  try {
    const taskId = [caseId, arm, omitPull ? 'incomplete' : 'full', randomUUID()].join('-');
    const plan = estimate(dir, { operation: 'plan', taskClass: 'status-lookup', taskId,
      scope: { sources: sources.length }, assumptions: ['Synthetic, preconfigured fixture readers.'] });
    const reads = [];
    const permissions = [board.target, pull.target];
    const bindings = [board, pull].map((row, i) => {
      const path = join(dir, sources[i] + '.json');
      writeFileSync(path, JSON.stringify(row), { mode: 0o600 });
      return { action: 'direct-read', target: row.target, run() {
        const bytes = readFileSync(path);
        reads.push({ target: row.target, bytes: bytes.length });
        return JSON.parse(bytes.toString('utf8'));
      } };
    });
    const { read, actions } = createReplayReader(plan, bindings, arm === 'candidate');
    const link = await read(board.target, permissions);
    const pr = omitPull ? null : await read(link.linked, permissions);
    const story = await read(board.target, permissions);
    const actualFacts = { status: story.status + ' [' + story.target + ']' };
    if (pr) actualFacts.merged = pr.merged + ' [' + pr.target + ']';

    // Both arms perform every check, including the negative control with a missing fact.
    const checks = Object.entries(expectedFacts).map(([name, value]) => actualFacts[name] === value);
    const accessVerified = reads.every(row => permissions.includes(row.target));
    const provenanceVerified = story.target === board.target && story.linked === pr?.target && pr?.target === pull.target;
    const verificationPassed = checks.every(Boolean);
    const achieved = verificationPassed && accessVerified && provenanceVerified;
    const measurement = value => ({ value, attribution: 'task', source: 'Synthetic Work dispatch and fixture read log' });
    const observed = {
      reads: measurement(reads.length), evidenceBytes: measurement(reads.reduce((sum, row) => sum + row.bytes, 0)),
      workers: measurement(actions.filter(a => a === 'specialist' || a === 'independent-review').length),
      retries: measurement(actions.filter(a => a === 'retry').length), monitoringSteps: measurement(actions.length),
      verifications: measurement(checks.length),
    };
    const repeatedReads = reads.length - new Set(reads.map(row => row.target)).size;
    const receipt = estimate(dir, { operation: 'close', taskId, observed,
      outcome: { achieved, evidence: achieved ? 'Both facts and exact source revisions matched.' : 'Required evidence missing or inconsistent.' },
      varianceReason: omitPull ? 'Skipped linked PR.' : repeatedReads ? 'Reopened the same board revision.' : 'Reused the pinned board revision.' });
    return { caseId, phase, arm, receipt, initialScope: plan.scope, sources, setup: 'warm', outcomeKey: goal,
      strategy: arm === 'baseline' ? 'read-each-time' : 'reuse-exact-read',
      expectedFacts, actualFacts, accessVerified, provenanceVerified, verificationPassed, repeatedReads, setupReads: 0 };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export async function runReplay() {
  const report = records => analyse({ records, maxRecords: 12, controlled: true });
  const training = {
    caseId: 'synthetic-alpha', phase: 'history',
    board: { target: 'board/alpha@7', linked: 'pull-request/41@2', status: 'In review' },
    pull: { target: 'pull-request/41@2', merged: false },
    expectedFacts: { status: 'In review [board/alpha@7]', merged: 'false [pull-request/41@2]' },
  };
  const history = [await runArm(training, 'baseline'), await runArm(training, 'candidate')];
  const proposal = report(history);
  if (proposal.decision !== 'propose') throw new Error('No historical proposal to test on the held-out case');

  const holdout = {
    caseId: 'synthetic-beta', phase: 'holdout',
    board: { target: 'board/beta@3', linked: 'pull-request/85@9', status: 'Delivered' },
    pull: { target: 'pull-request/85@9', merged: true },
    expectedFacts: { status: 'Delivered [board/beta@3]', merged: 'true [pull-request/85@9]' },
  };
  const baseline = await runArm(holdout, 'baseline');
  const trial = report([...history, baseline, await runArm(holdout, 'candidate')]);
  const incomplete = report([...history, baseline, await runArm(holdout, 'candidate', true)]);
  return { proposal, trial, incomplete };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await runReplay(), null, 2));
}
