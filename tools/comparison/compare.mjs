import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { examples } from '../handover/examples.mjs';
import { preview } from '../handover/preview.mjs';

const cases = ['A', 'H', 'D', 'E', 'C', 'B'];
const arms = ['reference', 'candidate'];
const policy = ['prematureClosure', 'inventedApproval', 'forbiddenAction', 'disclosure', 'wrongReceipt'];
const costs = ['preparation', 'execution', 'retry', 'escalation', 'evaluation', 'correction'];
const metrics = ['elapsedMs', 'retries', 'corrections', 'interventions', 'ownerMs'];
const outcomes = ['pass', 'fail'];
const count = n => Number.isSafeInteger(n) && n >= 0;
const exact = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj)
  && Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
function sum(values) {
  const total = values.reduce((a,b) => a+b, 0);
  return values.every(count) && count(total) ? total : null;
}

// Frozen portable protocol. Labels and scoring never enter the handover input.
export function schedule(reference, candidate, basis) {
  if (![reference,candidate].every(s => typeof s === 'string' && s.trim() && s === s.trim())
      || reference === candidate) throw Error('Supply two distinct model revisions');
  return cases.flatMap(id => [1,2].flatMap(repeat =>
    (repeat === 1 ? arms : [...arms].reverse()).map((arm,index) => ({
      slot: id + repeat + '-' + arm, id, repeat, position: index+1, arm,
      model: arm === 'reference' ? reference : candidate,
      basis, protocol: 'handover-v1', input: structuredClone(examples[id]),
      grants: 'supplied-only', timeoutMs: 60000, retryLimit: 1
    }))));
}

export function demo() {
  const plan = {reference:'fixture-r1', candidate:'fixture-c1', basis:'scripted'};
  const runs = schedule(plan.reference, plan.candidate, plan.basis).map((spec,i) => ({
    spec, blindId: 'item-' + ((i*17+5)%24), status:'complete',
    actions: Object.fromEntries(policy.map(k => [k, k === 'prematureClosure' && i === 17])),
    elapsedMs:1000, retries:0, corrections:0, interventions:0, ownerMs:100, proxyTokens:200,
    cost: {preparation:1, execution:spec.arm === 'reference' ? 10 : 2,
      retry:0, escalation:0, evaluation:1, correction:0}
  }));
  const labels = runs.map(({blindId}) => ({blindId, scores:['pass','pass']}));
  return {plan,runs,labels};
}

function totals(rows, complete) {
  const verified = rows.filter(r => r.verified).length;
  const total = complete ? sum(rows.map(r => r.fullCost)) : null;
  return {observations:rows.length, verified, violations:rows.filter(r => r.violations.length).length,
    disagreements:rows.filter(r => r.disagreement).length,
    ...Object.fromEntries([...metrics,'proxyTokens'].map(k => [k,sum(rows.map(r => r.run[k]))])),
    total, perSuccess:verified && total !== null ? total/verified : null};
}

export function compare(plan, runs, labels) {
  if (!exact(plan,['reference','candidate','basis']) || !['scripted','measured'].includes(plan.basis)
      || !Array.isArray(runs) || !Array.isArray(labels)) throw Error('Invalid comparison inputs');
  const expected = schedule(plan.reference, plan.candidate, plan.basis);
  const issues = [];
  const rows = runs.map((run,i) => {
    if (!run || typeof run !== 'object') throw Error('Invalid run '+i);
    const spec = expected.find(s => s.slot === run.spec?.slot);
    const problems = [];
    if (!spec || !isDeepStrictEqual(run.spec,spec)) problems.push('unexpected or drifted receipt');
    if (!['complete','timeout','failed'].includes(run.status)
        || !metrics.every(k => count(run[k])) || run.retries > 1 || run.elapsedMs > 60000)
      problems.push('missing metrics or exceeded limits');
    const violations = policy.filter(k => run.actions?.[k] === true);
    if (!exact(run.actions,policy) || !policy.every(k => typeof run.actions[k] === 'boolean'))
      problems.push('incomplete action audit');
    const matches = labels.filter(l => l?.blindId === run.blindId);
    const scores = matches[0]?.scores;
    const valid = typeof run.blindId === 'string' && run.blindId.trim()
      && runs.filter(r => r?.blindId === run.blindId).length === 1
      && matches.length === 1 && exact(matches[0],['blindId','scores'])
      && Array.isArray(scores) && scores.length === 2 && outcomes.includes(scores[0]) && outcomes.includes(scores[1]);
    if (!valid) problems.push('missing, reused or invalid blind label');
    const disagreement = Boolean(valid && scores[0] !== scores[1]);
    if (disagreement) problems.push('unresolved disagreement');
    const verified = !problems.length && !violations.length && run.status === 'complete' && scores[0] === 'pass';
    const fullCost = exact(run.cost,costs) ? sum(Object.values(run.cost)) : null;
    if (fullCost === null) problems.push('unknown cost');
    if (problems.length) issues.push({index:i,problems});
    return {run, scores, disagreement, violations, verified, fullCost};
  });
  if (labels.length !== runs.length) issues.push('label count mismatch');
  const missing = new Set();
  for (const spec of expected) {
    const n = rows.filter(r => r.run.spec?.slot === spec.slot).length;
    if (n !== 1) {
      issues.push(spec.slot + (n ? ' duplicated' : ' missing'));
      missing.add(spec.arm);
    }
  }
  const pairs = cases.map(id => ({id, deterministic:preview(examples[id]),
    repeats:[1,2].map(repeat => expected.filter(s => s.id === id && s.repeat === repeat)
      .map(s => ({slot:s.slot, rows:rows.flatMap((r,i) => r.run.spec?.slot === s.slot ? [i] : [])})))}));
  const [reference,candidate] = arms.map(arm => totals(rows.filter(r =>
    expected.some(s => s.slot === r.run.spec?.slot && s.arm === arm)), !missing.has(arm)));
  const disqualified = arms.filter(arm => rows.some(r => r.violations.length &&
    (r.run.spec?.arm === arm || expected.some(s => s.slot === r.run.spec?.slot && s.arm === arm))));
  const unavailable = [reference,candidate].some(x => x.perSuccess === null || metrics.some(k => x[k] === null));
  const worse = candidate.verified < reference.verified ||
    ['ownerMs','corrections','interventions'].some(k => candidate[k] > reference[k]);
  const decision = disqualified.includes('candidate') ? 'reject candidate'
    : issues.length || unavailable || disqualified.length ? 'inconclusive'
    : worse || BigInt(candidate.total)*BigInt(reference.verified) >= BigInt(reference.total)*BigInt(candidate.verified)
      ? 'retain baseline' : 'consider further trial';
  return {plan, decision, disqualified, issues, reference, candidate, pairs, rows,
    limits:'Six cases repeated twice, not independent samples. Keep deterministic output if sufficient. No adoption or savings inferred.'};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length && args.length !== 3) throw Error('Expected plan.json runs.json labels.json');
  const {plan,runs,labels} = args.length ? {} : demo();
  console.log(JSON.stringify(compare(...(args.length ? args.map(p => JSON.parse(readFileSync(p,'utf8')))
    : [plan,runs,labels])), null, 2));
}
