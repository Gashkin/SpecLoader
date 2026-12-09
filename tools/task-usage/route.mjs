// Admit one next operation from an open SL-T-010 receipt and current coordinator facts.
// This module has no host dependencies. A target is an exact operation-specific permission key.
const counts = ['reads', 'workers', 'retries', 'verifications', 'monitoringSteps'];
const units = [...counts, 'evidenceBytes', 'inputTokens', 'cachedInputTokens', 'outputTokens', 'credits'];
const hasText = value => typeof value === 'string' && value.trim().length > 0;
const readActions = ['direct-read', 'load-checkpoint', 'retry'];
const minima = {
  'use-evidence': {}, 'direct-read': { reads: 1 }, 'load-checkpoint': { reads: 1 },
  specialist: { workers: 1 }, 'independent-review': { workers: 1, verifications: 1 },
  retry: { reads: 1, retries: 1 },
};

function requireFact(condition, message) {
  if (!condition) throw new Error(message);
}

function quantity(value, unit) {
  const valid = unit === 'credits' ? Number.isFinite(value) : Number.isSafeInteger(value);
  requireFact(valid && value >= 0 && value <= Number.MAX_SAFE_INTEGER, 'Invalid quantity for ' + unit);
  return value;
}

function quantities(value) {
  requireFact(value && typeof value === 'object' && !Array.isArray(value), 'Expected operational quantities');
  for (const [unit, amount] of Object.entries(value)) {
    requireFact(units.includes(unit), 'Unknown unit ' + unit);
    quantity(amount, unit);
  }
  return value;
}

// Estimator allocations omit zero driver counts. Omitted resource quantities are unknown.
function planned(map, unit) {
  if (Object.hasOwn(map, unit)) return quantity(map[unit], unit);
  return counts.includes(unit) ? 0 : null;
}

function add(parts, unit) {
  return parts.includes(null) ? null : quantity(parts.reduce((sum, n) => sum + n, 0), unit);
}

function reserveParts(receipt) {
  const remaining = receipt.stage === 'plan' ? receipt.allocations : receipt.remaining;
  const committed = receipt.stage === 'plan' ? {} : receipt.committed;
  requireFact(remaining && committed, 'Use the active estimator allocations');
  return { remaining, committed };
}

function checkReview(receipt, remaining, committed) {
  if (!receipt.requiredReview || receipt.reviewEvidence) return;
  const reviewer = [remaining.reviewer, committed.reviewer].filter(Boolean);
  const reserved = unit => reviewer.reduce((n, role) => n + planned(role.typical, unit), 0);
  requireFact((receipt.reviewStartedEvidence || reserved('workers') >= 1) && reserved('verifications') >= 1,
    'The open receipt must reserve the outstanding independent review');
}

function observedFloor(receipt, facts, previous, decisionCount) {
  const floors = { ...previous?.observedFloors };
  for (const unit of units) {
    const floor = receipt.observedFloors?.[unit];
    if (floor != null) floors[unit] = Math.max(floors[unit] ?? 0, quantity(floor, unit));
    const reading = facts.observed?.[unit];
    if (!reading) continue;
    quantity(reading.value, unit);
    requireFact(hasText(reading.source) && ['task', 'incomplete', 'blended', 'concurrent'].includes(reading.attribution),
      'Supply the provenance and attribution for ' + unit);
    if (reading.attribution === 'task') {
      requireFact(reading.value >= (floors[unit] ?? 0), 'Cumulative reading decreased for ' + unit);
      if (unit === 'monitoringSteps') requireFact(reading.value >= decisionCount, 'Count the current routing decision');
      floors[unit] = reading.value;
    }
  }
  return floors;
}

function admissionBudget(receipt, facts, state, action, remaining, committed) {
  const allowance = receipt.allowance;
  if (!allowance) return null;
  const { unit, limit } = allowance;
  requireFact(units.includes(unit), 'Unknown allowance unit');
  quantity(limit, unit);
  const reading = facts.observed?.[unit];
  const consumed = reading?.attribution === 'task' ? reading.value : null;
  // A checkpoint, retry, or delegation may trigger nested reads/verification. Price the whole
  // admitted operation explicitly under a hard cap. Only a single direct read has a one-read bound.
  const composite = !['direct-read', 'use-evidence'].includes(action);
  const operation = Object.hasOwn(facts.nextCost ?? {}, unit) ? facts.nextCost[unit] :
    composite ? null : planned(minima[action], unit);
  const required = minima[action][unit] ?? 0;
  requireFact(operation === null || operation >= required, 'Step cost omits required ' + unit);

  const reservations = [];
  const reviewer = [];
  for (const [role, pair] of Object.entries(committed)) {
    const group = role === 'reviewer' && state.reviewPending ? reviewer : reservations;
    group.push(planned(pair.high, unit));
  }
  if (state.reviewPending && remaining.reviewer) reviewer.push(planned(remaining.reviewer.high, unit));
  if (Object.keys(state.verificationReserve).length) reservations.push(planned(state.verificationReserve, unit));
  if (unit === 'verifications') {
    for (const [role, pair] of Object.entries(remaining)) {
      if (role !== 'reviewer') reservations.push(planned(pair.high, unit));
    }
  }
  // Existing review capacity funds a review launch. Optional operations must leave it intact.
  // Compute a lower bound separately so missing components never erase a known obligation.
  const combine = (step, review) => {
    if (step === null || review === null) return null;
    return action === 'independent-review' ? Math.max(step, review) : step + review;
  };
  const knownSum = parts => parts.reduce((sum, part) => sum + (part ?? 0), 0);
  const floor = quantity((state.observedFloors[unit] ?? 0) + knownSum(reservations) +
    combine(operation ?? required, knownSum(reviewer)), unit);
  const projected = add([consumed, ...reservations, combine(operation, add(reviewer, unit))], unit);
  const receiptFloor = receipt.forecastFloor?.typical?.[unit];
  if (receiptFloor != null) quantity(receiptFloor, unit);
  const exceeds = Math.max(receiptFloor ?? 0, floor) > limit;
  return { unit, limit, consumed, projected, floor: Math.max(floor, receiptFloor ?? 0),
    status: exceeds ? 'exceeds' : projected === null ? 'unknown' : 'within' };
}

// A target identifies one assignment. Retain admitted launches across revisions. Only authoritative
// non-start evidence for a failed exact assignment can release it for another launch.
function outstandingLaunches(previous, facts, receipt) {
  return (previous?.launches ?? []).flatMap(launch => {
    const isReview = launch.action === 'independent-review';
    const failed = facts.failure?.target === launch.target && previous.lastAttempt?.target === launch.target &&
      previous.lastAttempt.action === launch.action;
    const uncertain = launch.uncertain || failed;
    const reconciliation = isReview ? facts.reviewLaunch : facts.specialistLaunch;
    const resolved = uncertain && reconciliation?.target === launch.target &&
      reconciliation.state === 'not-started' && hasText(reconciliation.evidence);
    const notStarted = (failed && facts.failure.launchState === 'not-started') || resolved;
    if (notStarted && !(isReview && receipt.reviewStartedEvidence)) return [];
    return [{ ...launch, uncertain }];
  });
}

function choose(receipt, facts, state) {
  const reviewReady = state.reviewPending && hasText(facts.reviewTarget);
  if (hasText(facts.evidence) && !reviewReady) return ['use-evidence', null, 'Current authorised evidence answers the immediate question.'];
  if (!hasText(facts.evidence)) {
    if (hasText(facts.savedState)) return ['load-checkpoint', facts.savedState, 'The next step depends on saved task state.'];
    if (hasText(facts.authority)) return ['direct-read', facts.authority, 'Read the exact authority for the missing fact.'];
  }
  if (reviewReady) {
    if (receipt.reviewStartedEvidence) return ['stop', null, 'Await the independent review already started.'];
    if (state.reviewDispatched) return ['stop', null, 'Reconcile the previous independent-review launch before dispatching another.'];
    return ['independent-review', facts.reviewTarget, 'The work is ready for its required independent review.'];
  }
  if (hasText(facts.specialist?.target) && hasText(facts.specialist.gap)) {
    if (state.launches.some(launch => launch.action === 'specialist' && launch.target === facts.specialist.target)) {
      return ['stop', null, 'Use or reconcile the previously dispatched specialist for this assignment.'];
    }
    return ['specialist', facts.specialist.target, 'Independent work is needed for this gap: ' + facts.specialist.gap];
  }
  return ['stop', null, 'Identify the missing evidence, its authority, or a concrete independent work item.'];
}

/**
 * Pass the preceding decision for the same task on every subsequent call. Keep the receipt and
 * facts under coordinator control. Record the current invocation in cumulative monitoringSteps;
 * a hard allowance requires a current task-attributed reading in its unit. Supply nextCost for a
 * composite step or a unit absent from the direct operation defaults. verificationReserve covers additional mandatory
 * work, disjoint from committed, reviewer, and remaining verification counts in the receipt.
 * On a material change, pass change and a newer estimator revision. Provide fresh permissions
 * on every call. Clear an access or quota block only with confirmed restoration for that target.
 */
export function decideRoute(receipt, facts, previous = null, canDispatch = null) {
  requireFact(receipt?.schemaVersion === 1 && hasText(receipt.taskId) && ['plan', 'revise'].includes(receipt.stage) &&
    Number.isSafeInteger(receipt.revision) && receipt.revision >= 1 && typeof receipt.requiredReview === 'boolean',
    'Use an open SL-T-010 estimator receipt');
  requireFact(!previous || (previous.taskId === receipt.taskId && receipt.revision >= previous.revision), 'Task or revision mismatch');
  requireFact(!(previous?.requiredReview || receipt.taskClass === 'bounded-implementation') || receipt.requiredReview,
    'Retain the required independent review');
  requireFact(hasText(facts?.goal) && Array.isArray(facts.permissions) && facts.permissions.every(hasText), 'Supply goal and exact permissions');
  const checkpoint = facts.checkpoint ?? receipt.allowance?.checkpoint;
  requireFact(hasText(checkpoint), 'Supply a recoverable checkpoint');
  const { remaining, committed } = reserveParts(receipt);
  checkReview(receipt, remaining, committed);
  const decisionCount = (previous?.decisionCount ?? 0) + 1;
  const verificationReserve = quantities(facts.verificationReserve ?? previous?.verificationReserve ?? {});
  if (previous?.revision === receipt.revision) {
    for (const [unit, n] of Object.entries(previous.verificationReserve)) {
      requireFact((verificationReserve[unit] ?? 0) >= n, 'Revise the estimate before releasing a verification reserve');
    }
  }
  quantities(facts.nextCost ?? {});
  const launches = outstandingLaunches(previous, facts, receipt);
  const state = {
    taskId: receipt.taskId, revision: receipt.revision, goal: facts.goal, checkpoint, decisionCount,
    requiredReview: receipt.requiredReview, reviewPending: receipt.requiredReview && !receipt.reviewEvidence,
    launches, reviewDispatched: launches.some(launch => launch.action === 'independent-review'),
    verificationReserve: { ...verificationReserve },
    observedFloors: observedFloor(receipt, facts, previous, decisionCount),
    retryTargets: [...previous?.retryTargets ?? []], failedReads: [...previous?.failedReads ?? []], blocked: previous?.blocked ?? null,
    pendingRevision: previous?.pendingRevision ?? null, lastAttempt: previous?.lastAttempt ?? null,
  };
  const stop = reason => ({ ...state, action: 'stop', target: null, reason });
  if (facts.failure) {
    const f = facts.failure;
    requireFact(!state.blocked || f.target === state.blocked.target, 'Resolve the outstanding failed target first');
    requireFact(hasText(f.target) && ['denied', 'quota', 'unknown', 'transient'].includes(f.kind), 'Unrecognised failure');
    if (f.kind === 'transient' && state.lastAttempt?.target === f.target && readActions.includes(state.lastAttempt.action)) {
      const earlier = state.failedReads.find(read => read.target === f.target);
      state.failedReads = state.failedReads.filter(read => read.target !== f.target);
      state.failedReads.push({ target: f.target, operation: state.lastAttempt.operation ?? state.lastAttempt.action,
        condition: f.changedCondition ?? earlier?.condition ?? null });
    }
    // Later observations cannot overwrite a pending authority/quota block with a retryable error.
    if (!state.blocked || (state.blocked.kind === 'transient' && state.blocked.target === f.target)) {
      state.blocked = { kind: f.kind, target: f.target };
    }
  }
  if (previous && (hasText(facts.change) || facts.goal !== previous.goal) && receipt.revision === previous.revision) {
    state.pendingRevision = receipt.revision + 1;
  }
  if (state.pendingRevision !== null && receipt.revision >= state.pendingRevision) state.pendingRevision = null;
  if (state.pendingRevision !== null) return stop('Revise the estimate for the material change before continuing.');

  let choice;
  if (state.blocked) {
    const { kind, target } = state.blocked;
    const restored = !facts.failure && facts.restored?.target === target &&
      facts.permissions.includes(target) && hasText(facts.restored.evidence);
    if (restored) {
      state.blocked = null;
      state.failedReads = state.failedReads.map(read =>
        read.target === target ? { ...read, condition: facts.restored.evidence } : read);
    } else if (kind === 'transient' && state.lastAttempt?.target === target && readActions.includes(state.lastAttempt.action)) {
      choice = ['retry', target, 'Consider one retry of the original read.'];
    } else {
      return stop('Resolve the ' + kind + ' failure at ' + target + ' before issuing further operations.');
    }
  }
  let [action, target, reason] = choice ?? choose(receipt, facts, state);
  let operation = action;
  if (readActions.includes(action)) {
    const failed = state.failedReads.find(read => read.target === target);
    if (state.retryTargets.includes(target)) return stop('The single retry for this read target has already been used.');
    if (failed) {
      if (!hasText(failed.condition)) return stop('A retry of the failed read needs a changed condition.');
      action = 'retry';
      operation = failed.operation;
      reason = 'One retry of the original read is justified by: ' + failed.condition;
    }
  }
  if (action === 'stop') return stop(reason);
  if (target !== null && !facts.permissions.includes(target)) {
    state.blocked = { kind: 'denied', target };
    return stop('Permission is missing for the selected operation at ' + target + '.');
  }
  const budget = admissionBudget(receipt, facts, state, action, remaining, committed);
  if (budget && budget.status !== 'within') {
    return { ...stop(budget.status === 'exceeds' ? 'The allowance cannot cover this step and reserved work.'
      : 'Current usage or a required cost is unknown in the allowance unit.'), budget };
  }
  if (target !== null && canDispatch && !canDispatch(action, target, operation)) {
    return { ...stop('The selected operation needs one exact authorised host binding.'), bindingUnavailable: true, budget };
  }
  if (action === 'retry') {
    state.retryTargets.push(target);
    state.blocked = null;
  }
  if (action === 'specialist' || action === 'independent-review') state.launches.push({ action, target, uncertain: false });
  if (action === 'independent-review') state.reviewDispatched = true;
  if (target !== null) state.lastAttempt = { action, target, operation };
  return { ...state, action, target, operation, reason, budget };
}
