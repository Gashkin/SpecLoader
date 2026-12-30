import { pathToFileURL } from 'node:url';
import { examples } from './examples.mjs';

const fields = ['project', 'item', 'pr', 'target'];
const labels = {
  merge: ['merged'], build: ['passed', 'cancelled', 'failed'],
  acceptance: ['accepted', 'held'], release: ['deployed'],
  summary: ['awaiting merge', 'merged and accepted', 'pending'],
  operator: ['confirmed']
};
const valid = s => typeof s === 'string' && s.trim() === s && s.length > 0;
const unique = xs => [...new Set(xs)];
const checks = xs => Array.isArray(xs) && xs.length && [...xs].every(valid);

// Scope and requirements are trusted inputs from the delivery owner.
// Each source observation stands on its own. Never resolve a conflict by order.
export function preview({scope, required, operatorRequired, observations}) {
  if (!fields.every(k => valid(scope?.[k])) || !checks(required) ||
      typeof operatorRequired !== 'boolean' || !Array.isArray(observations))
    throw new TypeError('Supply scope, required checks, operator rule and observations');

  const evidence = [], questions = [], excluded = [];
  function ask(role, action, refs = []) {
    questions.push({role, action, refs});
  }
  const seen = new Set();
  for (const row of observations) {
    if (!valid(row?.ref) || seen.has(row.ref)) throw new TypeError('Unique source reference required');
    const {ref, kind, value, observedAt, target, coverage} = row;
    seen.add(ref);
    function reject(role, action) {
      excluded.push(ref);
      ask(role, action, [ref]);
    }
    if (row.access !== 'allowed') {
      reject('access owner', 'Confirm permitted access to source');
    } else if (!fields.slice(0, 3).every(k => scope[k] === row[k]) || !valid(target)) {
      reject('delivery owner', 'Obtain a matching project, item, PR and revision');
    } else if (!valid(observedAt) || !Number.isFinite(Date.parse(observedAt)) ||
               new Date(observedAt).toISOString() !== observedAt) {
      reject('delivery owner', 'Confirm observation time in UTC');
    } else if (!valid(kind) || !Object.hasOwn(labels, kind) || !labels[kind].includes(value)) {
      reject('delivery owner', 'Classify unfamiliar evidence or narrative');
    } else {
      evidence.push({ref, kind, value, observedAt, target,
        ...(kind === 'build' && checks(coverage) ? {coverage: [...coverage]} : {})});
    }
  }

  const atTarget = kind => evidence.filter(e => e.target === scope.target && e.kind === kind);
  const refs = rows => rows.map(e => e.ref);
  function decision(kind, role, action) {
    const rows = atTarget(kind);
    const values = unique(rows.map(e => e.value));
    const state = values.length > 1 ? 'conflict' : values[0] ?? 'unknown';
    if (state === 'unknown' || state === 'conflict' || state === 'held')
      ask(role, action, refs(rows));
    return {state, refs: refs(rows)};
  }
  const merge = decision('merge', 'delivery owner', 'Check merge on target');
  const builds = atTarget('build');
  for (const run of evidence.filter(e => e.kind === 'build' && e.target !== scope.target && e.value === 'passed'))
    ask('delivery owner', 'Check whether revision ' + run.target + ' qualifies as a verified descendant and covers this item', [run.ref]);
  const complete = builds.filter(e => e.value === 'passed' &&
    required.every(check => e.coverage?.includes(check)));
  const verified = complete.length > 0 && builds.every(e => e.value === 'passed');
  if (!verified) ask('delivery owner', 'Resolve run outcomes and confirm required coverage on target', refs(builds));
  const verification = {state: verified ? 'covered' : 'unknown', required: [...required],
    refs: refs(verified ? complete : builds)};
  const operator = operatorRequired ? decision('operator', 'operator', 'Supply required operator proof on target') : null;
  const acceptance = decision('acceptance', 'product owner', 'Confirm applicable acceptance or resolve hold');
  const summary = decision('summary', 'delivery owner', 'Confirm current summary and its meaning');
  if (summary.state === 'pending') ask('delivery owner', 'Identify the pending decision', summary.refs);
  const supported = merge.state === 'merged' && verified && acceptance.state === 'accepted'
    && !questions.length;
  if (summary.state === 'merged and accepted' && !supported)
    ask('delivery owner', 'Reconcile summary with applicable evidence', summary.refs);
  const stale = summary.state === 'awaiting merge' && merge.state === 'merged';
  if (stale) ask('delivery owner', supported ? 'Review wording correction and retain history' :
    'Reconcile merge wording without clearing holds', [...summary.refs, ...merge.refs]);
  // Deployment is independent of the historical merge and acceptance question.
  const deployment = decision('release', 'release owner', 'Check deployment record if release matters');
  return {scope: Object.fromEntries(fields.map(k => [k, scope[k]])), evidence, excluded, merge, operator, verification, acceptance, deployment, summary, stale,
    proposal: stale && supported ? {
      text: 'Merged and accepted on ' + scope.target + '.',
      refs: [...summary.refs, ...merge.refs, ...verification.refs, ...acceptance.refs, ...refs(atTarget('operator'))]
    } : null, questions};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const id = process.argv[2] ?? 'A';
  if (!Object.hasOwn(examples, id)) throw new Error('Choose A through H');
  console.log(JSON.stringify(preview(examples[id]), null, 2));
}
