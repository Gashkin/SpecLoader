// Trusted Work host supplies normalised observations. No network or write adapters.
export const profile = Object.freeze({
  version: 'finance-v1',
  repository: 'Gashkin/Household-Finance-App',
  authority: '418d3419fef081f79b7bfeeed488eb86',
  source: '418d3419-fef0-8195-bcba-000b5e9d7d91',
  enabled: true
});

// This namespace cannot identify a live GBD story.
export const rehearsal = Object.freeze({
  version: profile.version, repository: 'fixture/finance',
  story: 'SIM-23', page: 'fixture-page', scope: 'fixture-plan-v1',
  revision: 'fixture-base-v1', operation: 'observe-fixture',
  expected: 'ack, worker, state, PR, checks, holds, next owner'
});

const lead = 'Finance Tech Lead';
const coordinator = 'SpecLoader';
const executor = 'Finance executor';
const result = (action, owner, hold = null) => ({ action, owner, hold });
const stop = reason => result('stop', coordinator, reason);

function synthetic(e) {
  if (!Object.entries(rehearsal).every(([key, value]) => e[key] === value) ||
      e.status !== 'Ready' || e.claim !== 'none' || e.pr !== 'none' ||
      e.grant !== 'observe-fixture' || e.authorised !== true ||
      e.dependencies !== 'met' || e.design !== 'clear') return stop('fixture mismatch');
  if (e.launch === 'absent') {
    return { ...result('reserve rehearsal', coordinator), packet: rehearsal };
  }
  if (e.launch === 'returned' && e.returnVerified === true) {
    return result('report rehearsal', coordinator);
  }
  if (e.launch === 'reserved' || e.launch === 'acknowledged') {
    return result('inspect existing launch', coordinator, 'await original worker');
  }
  return stop('unknown launch');
}

function integrated(e) {
  if (e.claim !== 'confirmed' || !['Done', 'Blocked', 'In Review'].includes(e.status) ||
      e.integration !== 'verified' || e.ci !== 'passed' || e.threads !== 'resolved' ||
      typeof e.head !== 'string' || !/^[a-f0-9]{40}$/.test(e.head) ||
      e.head !== e.checkedHead || typeof e.main !== 'string' ||
      e.main !== e.verifiedMain || !/^[a-f0-9]{40}$/.test(e.main)) {
    return result('reconcile integration', executor, 'verify main and receipt');
  }
  if (e.device === 'held') return result('retain hold', 'Device owner', 'device acceptance');
  if (e.plan !== 'approved-current' || e.review !== 'evidenced' || e.findings !== 'resolved') {
    return result('reconcile gates', executor, 'plan or review unresolved');
  }
  if (e.receipt !== 'recorded-once' &&
      !(e.status === 'Done' && e.receipt === 'historical-no-id')) {
    return result('reconcile receipt', executor, 'preserve history');
  }
  if (e.device !== 'clear' || e.release !== 'clear' || e.acceptance !== 'confirmed') {
    return result('retain hold', 'Ger', 'acceptance or release unresolved');
  }
  if (e.status !== 'Done') return result('reconcile status', 'Ger', 'owner decision');
  if (e.receipt === 'historical-no-id') {
    return result('report recorded Done', coordinator, 'historical record lacks receipt ID');
  }
  if (e.summary === 'stale') return result('flag wording only', lead);
  return result('report recorded Done', coordinator);
}

// Recommendation only. Bind all facts to the same current observation in Work.
function route(request, e, enabled) {
  if (!profile.enabled || enabled !== true || e?.current !== true ||
      e.version !== profile.version) return stop('disabled or stale');
  if (request === 'Rehearse SIM-23') return synthetic(e);
  if (typeof request !== 'string') return stop('invalid request');
  const id = /^Execute (GBD-[1-9][0-9]*) through SpecLoader$/.exec(request)?.[1];
  if (!id || e.story !== id || e.matches !== 1 ||
      e.repository !== profile.repository || e.authority !== profile.authority ||
      e.source !== profile.source || e.grant !== 'inspect' || e.policy !== 'current' ||
      typeof e.page !== 'string' || !/^[a-f0-9]{32}$/.test(e.page) ||
      e.boundPage !== e.page || e.binding !== 'consistent') return stop('identity or authority');
  if (e.claim === 'sync-failed') return result('recover sync', 'Claim owner', 'ownership held');
  if (e.claim === 'other') return result('inspect only', 'Claim owner', 'already owned');
  if (e.scope !== 'agreed') return result('refine scope', lead, 'scope changed or missing');
  if (e.dependencies !== 'met' || e.design !== 'clear') {
    return result('resolve prerequisites', lead, 'readiness');
  }
  if (e.pr === 'merged') return integrated(e);
  if (e.status === 'Done' || e.status === 'Superseded') return stop('inconsistent history');
  if (e.claim === 'none' && e.pr === 'none') {
    if (e.status !== 'Ready') {
      return result('resolve prerequisites', lead, 'readiness');
    }
    if (e.authorised !== true || e.launch !== 'absent') return stop('intent or prior launch');
    return result('hold for T24', 'Ger', 'live dispatch disabled');
  }
  if (e.claim !== 'confirmed' || !['In Progress', 'In Review'].includes(e.status) ||
      !['none', 'open'].includes(e.pr)) return stop('reconcile ownership and PR');
  if (e.plan !== 'approved-current') return result('check plan', 'AI Product Owner', 'plan approval');
  if (e.pr === 'none') return result('inspect existing work', executor);
  if (e.review === 'running') return result('await existing review', executor, 'in progress');
  if (e.review !== 'evidenced') return result('trace opening review', executor, 'missing proof');
  if (typeof e.head !== 'string' || !/^[a-f0-9]{40}$/.test(e.head) ||
      e.head !== e.checkedHead || e.ci !== 'passed' || e.findings !== 'resolved' ||
      e.threads !== 'resolved' || e.mergeable !== true || e.status !== 'In Review') {
    return result('inspect PR holds', executor, 'current verification required');
  }
  return result('present PR evidence', 'Ger');
}

export function decide(request, e, enabled = profile.enabled) {
  const decision = route(request, e, enabled);
  if (decision.action === 'stop' || request === 'Rehearse SIM-23') return decision;
  // Primary action stays singular. Preserve concurrent holds even when ownership wins.
  const holds = new Set(decision.hold ? [decision.hold] : []);
  if (e.scope !== 'agreed') holds.add('scope');
  if (e.design !== 'clear') holds.add('design');
  if (e.dependencies !== 'met') holds.add('dependencies');
  if (e.pr === 'merged') {
    if (e.plan !== 'approved-current') holds.add('plan approval');
    if (e.review !== 'evidenced' || e.findings !== 'resolved') holds.add('review');
    if (e.device !== 'clear') holds.add('device acceptance');
    if (e.release !== 'clear') holds.add('release');
    if (e.acceptance !== 'confirmed') holds.add('acceptance');
    if (e.receipt === 'duplicate') holds.add('duplicate receipt');
  }
  return { ...decision, hold: [...holds].join(', ') || null, evidence: [
    'https://app.notion.com/p/' + profile.authority,
    'https://app.notion.com/p/' + e.page,
    'https://github.com/' + profile.repository + '/pulls?q=' + e.story
  ] };
}
