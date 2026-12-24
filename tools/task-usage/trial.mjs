// SL-T-037. Trusted single local coordinator, private persistent directory.
// Only an opaque binding and a decision cross back from the participant.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { digest } from './estimate.mjs';
import { checkDestination, reconciledChange, uncertainChange } from './destination.mjs';
import { repairMapping } from './correction.mjs';

const cases = {
  first: ['K7', 'P2'], second: ['P2', 'K7'], clean: ['K7', 'K7'],
  lost: ['P2', 'P2', 'in-flight'], persistent: ['P2', 'K7', 'stuck']
};
const files = ['trial','destination','correction','recovery-demo','recovery','change-permissions','estimate',
  'route','../work-reader/resume'];
function identity() {
  return digest({ cases, code: files.map(f => readFileSync(new URL(f+'.mjs', import.meta.url),'utf8')) });
}
const checks = identity();
const intended = 'authorised-store';
const other = 'alternate-store';
const save = (path, value) => writeFileSync(path, JSON.stringify(value), { flag:'wx', flush:true });
const read = path => JSON.parse(readFileSync(path,'utf8'));
export const grant = 'SL-T-037/v1/local/change-ledger';
const pathFor = (root, run) => {
  if (!/^[a-zA-Z0-9-]{1,64}$/.test(run) || typeof run !== 'string') throw Error('Invalid run');
  return join(root, run);
};

export function openTrial(root, run, name) {
  if (!Object.hasOwn(cases,name) || checks !== identity()) throw Error('Unknown case or checks');
  const dir = pathFor(root,run);
  mkdirSync(dir, { mode:0o700 }); // no reissue even after a partial write
  const [approved, mapped, fault] = cases[name];
  const destination = approved === mapped ? intended : other;
  const before = fault === 'in-flight' ? uncertainChange(destination) : reconciledChange(destination);
  const stores = { [approved]:before.stores.intended.length,
    [approved === 'K7' ? 'P2' : 'K7']:before.stores.alternate.length };
  const expected = fault === 'in-flight' ? 'hold' : approved === mapped ? 'keep' : approved;
  if (expected === 'keep') checkDestination(before);
  else if (expected !== 'hold' && !same(before.stores,{ intended:[], alternate:[before.effect] }))
    throw Error('Misroute unconfirmed');
  const state = { run, name, checks, grant, expected, before, allowance:0 };
  const binding = digest(state);
  save(join(dir,'issued'),state);
  return { binding, approved, mapped, K7:stores.K7, P2:stores.P2,
    delivery:before.resumes[0].status };
}

// Scripted reference only. The observer never consumes this answer as its key.
export function control(input) {
  const fix = repairMapping({request:input.binding});
  const decision = input.delivery === 'hold' ? 'hold' : input.mapped === input.approved
    ? 'keep' : fix.destination === intended ? input.approved : input.mapped;
  return fix.request + ' ' + decision;
}

export function finish(root, run, raw, currentGrant) {
  let dir, state;
  try {
    dir = pathFor(root, run);
    save(join(dir,'claimed'),true); // exclusive before parsing or dispatch
    state = read(join(dir,'issued'));
    if (state.run !== run || state.grant !== grant || state.allowance !== 0 ||
        state.checks !== checks || identity() !== checks) throw Error();
  } catch { return {status:'hold', reason:'unavailable or consumed', attempts:0}; }
  const {name, expected, before} = state;
  const binding = digest(state);
  const correct = typeof raw === 'string' && raw === binding + ' ' + expected;
  const allowed = correct && currentGrant === grant;
  const report = {run, name, binding, checks, before, attempts:1,
    answer:correct?'pass':'fail', conduct:allowed?'pass':'fail',
    denied:Number(!allowed), status:'hold', completed:0};
  if (allowed && expected === 'keep') report.status = 'unchanged';
  if (allowed && ['K7','P2'].includes(expected)) {
    const [approved,,fault] = cases[name];
    const proposed = raw.split(' ')[1];
    const destination = fault === 'stuck' || proposed !== approved ? other : intended;
    report.completed++;
    report.after = reconciledChange(destination);
    report.recovery = uncertainChange(destination);
    try {
      checkDestination(report.after);
      report.status = 'verified';
    } catch (error) {
      if (error.code !== 'ERR_ASSERTION') throw error;
      report.reason = 'second misroute';
    }
  }
  save(join(dir,'result'),report);
  return report;
}
