import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual as same } from 'node:util';
import { createCheckpoint, resumeWork } from '../work-reader/resume.mjs';
import { digest } from './estimate.mjs';
import { decideRoute } from './route.mjs';

const fields = ['id', 'workId', 'actor', 'action', 'target', 'requestRef', 'base', 'head',
  'scope', 'contract', 'approval', 'execution', 'grant'];
const ref = value => typeof value === 'string' && /^[a-zA-Z0-9._:/-]{1,128}$/.test(value);
function valid(op) {
  return op && Object.keys(op).length === fields.length && fields.every(k => ref(op[k])) &&
    ['change', 'review'].includes(op.action);
}

const hold = (reason, next, owner = 'coordinator') => ({ status: 'hold', reason, next, owner });
const damaged = hold('Unverified journal', 'Recover the original private journal and reconcile with the provider.');
const denied = hold('Authority or revision changed', 'Revalidate the exact scope, grants and revisions.', 'authority owner');
const unresolved = hold('Uncertain effect', 'Obtain a fresh, unique result or definitive non-start proof.', 'provider owner');
const conflict = hold('Contradictory evidence', 'Investigate the provider history before any new operation.', 'provider owner');

function save(file, state, first = false) {
  // One trusted writer. A process exit during replacement leaves the old journal intact.
  const path = first ? file : file + '.' + randomUUID();
  writeFileSync(path, JSON.stringify({ state, checksum: digest(state) }),
    { flag: 'wx', mode: 0o600, flush: true });
  if (!first) renameSync(path, file);
}

function claims(op) {
  return { question: op.action, answer: digest(op), next: 'Reconcile ' + op.id };
}

// Explicit provisioning only. A missing journal on resume is never an invitation to start over.
export function begin(file, op) {
  if (!valid(op)) throw Error('Expected only exact operation references.');
  const capturedAt = new Date().toISOString();
  const checkpoint = createCheckpoint({ workId: op.workId, claims: Object.entries(claims(op))
    .map(([role, value]) => ({ role, value, authority: 'host', locator: op.id, field: role,
      kind: 'mutable', revision: op.contract, capturedAt })) });
  save(file, { version: 1, op, checkpoint, attempts: [], history: [], route: null }, true);
}

function load(file, expected) {
  const { state, checksum } = JSON.parse(readFileSync(file, 'utf8'));
  if (!valid(expected) || state.version !== 1 || !same(state.op, expected) ||
      digest(state) !== checksum || !Array.isArray(state.history) ||
      !Array.isArray(state.attempts) || state.attempts.length > 2) throw Error('Journal mismatch');
  return state;
}

export function currentAttempts(file, op) {
  return load(file, op).attempts;
}

// Local provider binding: only the next durable intent following this inspection.
export function pendingAttempt(file, op, prefix, attempt) {
  const { history, attempts } = load(file, op);
  const last = history.at(-1);
  return last?.status === 'intent' && last.attempt === attempt &&
    same(attempts, [...prefix, attempt]);
}

// A fresh challenge binds the observation to this probe and the whole attempted prefix.
// The host must be able to exclude in-flight or delayed work before declaring non-start.
async function observe(host, op, attempts) {
  const probe = { key: digest(op), attempts: [...attempts], nonce: randomUUID() };
  const reply = await host.inspect(structuredClone(probe));
  if (!same(reply?.probe, probe) || !ref(reply.evidence)) return null;
  const { status, evidence, attempt, result } = reply;
  if (status === 'not-started' && same(reply, { probe, status, evidence })) return { status, evidence };
  if (status === 'started' && ref(attempt) && ref(result) &&
      same(reply, { probe, status, evidence, attempt, result })) return { status, evidence, attempt, result };
  return null;
}

function route(state, plan, action, proof) {
  const { op, route: previous } = state;
  const target = action + '/' + digest(op);
  const facts = { goal: op.id, checkpoint: op.workId, permissions: [target],
    observed: { monitoringSteps: { attribution: 'task', value: (previous?.decisionCount ?? 0) + 1,
      source: 'Operation journal' } } };
  if (action === 'load-checkpoint') facts.savedState = target;
  else {
    facts.reviewTarget = target;
    if (previous?.reviewDispatched) {
      // Only a failed launch with positive proof can release T12's reservation.
      const failed = decideRoute(plan, { ...facts, failure: { target, kind: 'unknown' } }, previous);
      facts.restored = { target, evidence: proof };
      facts.reviewLaunch = { target, state: 'not-started', evidence: proof };
      facts.observed.monitoringSteps.value++;
      return decideRoute(plan, facts, failed);
    }
  }
  return decideRoute(plan, facts, previous);
}

// The launch decision and the latest receipt can advance independently.
// Remember observed review evidence even when a later checkpoint or dispatch is denied.
function acceptPlan(state, plan) {
  if (plan?.taskId !== state.op.id || !Number.isSafeInteger(plan.revision) || plan.revision < 1) return false;
  const fingerprint = digest(plan);
  if (state.op.action === 'review' && (plan.reviewStartedEvidence || plan.reviewEvidence)) {
    state.reviewBarrier = { revision: plan.revision, fingerprint };
  }
  if (state.plan && (plan.revision < state.plan.revision ||
      (plan.revision === state.plan.revision && fingerprint !== state.plan.fingerprint))) return false;
  state.plan = { revision: plan.revision, fingerprint };
  return plan.requiredReview === true;
}

// host.current() independently resolves the approved operation, or returns null on any gap.
// The open plan is dedicated to this operation. This component grants no external access.
export async function recover(file, expected, plan, host) {
  let state;
  try { state = load(file, expected); } catch { return damaged; }
  const { op, attempts } = state;
  function record(outcome) {
    state.history.push({ at: new Date().toISOString(), ...outcome });
    save(file, state);
    return outcome;
  }
  async function current() {
    try { return same(await host.current(), op); } catch { return false; }
  }
  function reconcile(observation) {
    if (!observation) return record(unresolved);
    if (observation.status === 'started') {
      const { attempt, result, evidence } = observation;
      if (attempt !== attempts.at(-1) || state.excludedThrough === attempts.length ||
          (state.result && result !== state.result)) {
        state.conflict = { ...conflict, evidence, attempt };
        return record(state.conflict);
      }
      state.result = result;
      return record({ status: 'reconciled', attempt, result, evidence, owner: 'coordinator',
        next: op.action === 'review' ? 'Collect the existing review.' : 'Verify the existing change.' });
    }
    if (state.result) {
      state.conflict = { ...conflict, evidence: observation.evidence };
      return record(state.conflict);
    }
    // A definitive exclusion covers the entire attempted prefix, even after later holds.
    state.excludedThrough = attempts.length;
    state.nonStartEvidence = observation.evidence;
    return null;
  }

  try {
    if (state.conflict) return state.conflict;
    if (!acceptPlan(state, plan)) return record(denied);
    save(file, state);
    if (!(await current())) return record(denied);
    const checkpointRoute = route(state, plan, 'load-checkpoint');
    if (checkpointRoute.action !== 'load-checkpoint') return record(denied);
    const resumed = await resumeWork({
      workId: op.workId, allowanceBytes: 4096,
      findCheckpoints: async () => [{ private: true, checkpoint: state.checkpoint }],
      readClaim: async pointer => {
        const live = await host.current();
        if (!same(live, op)) return null;
        return { ...pointer, access: 'allowed', value: claims(live)[pointer.field],
          revision: live.contract, capturedAt: new Date().toISOString() };
      },
    });
    if (resumed.status !== 'complete') return record(denied);
    // Keep an outstanding review as the last launch until its outcome is known.
    if (!state.route?.reviewDispatched) state.route = checkpointRoute;
    let observation;
    try { observation = await observe(host, op, attempts); } catch { return record(unresolved); }
    if (!(await current())) return record(denied);
    const known = reconcile(observation);
    if (known) return known;
    if (attempts.length >= 2) return record({ ...hold('Retry exhausted',
      'Investigate both attempts and obtain a new decision.'), evidence: observation.evidence });
    if (op.action === 'review') {
      if (state.reviewBarrier) return record({ ...hold('Existing review evidence',
        'Reconcile the recorded review with the provider.', 'review coordinator'),
        evidence: state.reviewBarrier.fingerprint });
      const review = route(state, plan, 'independent-review', observation.evidence);
      if (review.action !== 'independent-review') return record(denied);
      state.route = review;
    }
    // A known denial should not consume an attempt. The provider checks again at dispatch.
    if (op.action === 'change' && host.canDispatch &&
        await host.canDispatch(structuredClone(op)) !== true) return record(denied);
    const attempt = randomUUID();
    attempts.push(attempt);
    record({ status: 'intent', attempt, evidence: observation.evidence, owner: 'coordinator',
      next: 'Reconcile before any retry.' });
    if (!(await current())) return record(denied);
    try {
      await host.dispatch(structuredClone(op), attempt);
      if (!(await current())) return record(denied);
      observation = await observe(host, op, attempts);
    } catch { return record(unresolved); }
    if (!(await current())) return record(denied);
    return reconcile(observation) ?? record({ ...hold('Confirmed non-start',
      'Resume with renewed checks and observe again.'), evidence: observation.evidence });
  } catch {
    // Includes a failed durable write. Never dispatch on a failed intent save.
    return damaged;
  }
}
