import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changeHost, provision } from './change-permissions.mjs';
import { digest } from './estimate.mjs';
import { begin, recover } from './recovery.mjs';

const script = fileURLToPath(import.meta.url);
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, value) => writeFileSync(file, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
const operation = action => Object.freeze({
  id: 'SL-T-026-' + action, workId: 'SL-T-026', actor: 'local-coordinator', action,
  target: action === 'review' ? 'review-queue' : 'change-ledger',
  requestRef: 'fixture-1', base: 'base-A', head: 'head-B', scope: 'local-only',
  contract: 'v1', approval: 'decision-1', execution: 'instruction-1', grant: 'test-grant-1',
});

// The isolated provider owns a pre-issued ticket and a synchronous, append-only target.
// Every dispatch is counted. An empty/missing target is not a ticket. No deduplication.
function localHost(dir, op, fault) {
  if (!['change', 'review'].includes(op.action)) throw Error('Unknown fixture');
  const target = join(dir, op.target);
  const calls = join(dir, 'calls');
  const provider = {
    current: () => read(join(dir, 'authority')),
    inspect(probe) {
      if (op.action === 'change') appendFileSync(join(dir, 'inspections'), '1');
      const [ticket, ...effects] = readLedger(target);
      const [issued, ...events] = readLedger(calls);
      if (ticket.ticket !== probe.key || issued.ticket !== probe.key || effects.length > 1) return null;
      // A call without a conclusive outcome is in doubt, even with an intact unused ticket.
      const pending = new Set();
      for (const { type, attempt } of events) {
        if (!probe.attempts.includes(attempt)) return null;
        if (type === 'call' && !pending.has(attempt)) pending.add(attempt);
        else if (type !== 'rejected' || !pending.delete(attempt)) return null;
      }
      if (!effects.length && !pending.size) return { probe, status: 'not-started', evidence: 'unused-ticket' };
      const effect = effects[0];
      if (!effect || pending.size !== 1 || !pending.has(effect.attempt)) return null;
      if (effect.key !== probe.key || effect.action !== op.action) return null;
      return { probe, status: 'started', evidence: op.target + '/1',
        attempt: effect.attempt, result: effect.result };
    },
    dispatch(request, attempt) {
      if (fault === 'before') process.exit(71);
      appendFileSync(calls, row({ type: 'call', attempt }), { flush: true });
      if (fault === 'in-flight') process.exit(73);
      if (fault === 'reject') {
        appendFileSync(calls, row({ type: 'rejected', attempt }), { flush: true });
        return;
      }
      const effect = { key: digest(request), action: request.action, attempt, result: op.target + '/' + attempt };
      appendFileSync(target, row(effect), { flush: true });
      if (fault === 'after') process.exit(72);
    },
  };
  return op.action === 'change' ? changeHost(dir, op, provider) : provider;
}

const row = value => JSON.stringify({ value, checksum: digest(value) }) + '\n';
function readLedger(target) {
  const data = readFileSync(target, 'utf8');
  if (!data.endsWith('\n')) throw Error('Partial record');
  return data.slice(0, -1).split('\n').map(line => {
    const { value, checksum } = JSON.parse(line);
    if (digest(value) !== checksum) throw Error('Damaged record');
    return value;
  });
}

export function fixture(action) {
  const dir = mkdtempSync(join(tmpdir(), 'spec-recovery-'));
  const op = operation(action);
  const path = name => join(dir, name);
  const file = path('journal');
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  try {
    write(path('authority'), op);
    if (action === 'change') {
      provision(dir, op);
      writeFileSync(path('inspections'), '', { flag: 'wx' });
    }
    write(path('request'), { operation: 'plan', taskClass: 'bounded-implementation',
      taskId: op.id, scope: { sources: 2 } });
    execFileSync(process.execPath, [fileURLToPath(new URL('./estimate.mjs', import.meta.url)),
      path('request'), path('plan')]);
    writeFileSync(path(op.target), row({ ticket: digest(op) }), { flag: 'wx' });
    writeFileSync(path('calls'), row({ ticket: digest(op) }), { flag: 'wx' });
    begin(file, op);
    return {
      op, path, file, cleanup, host: localHost(dir, op), plan: read(path('plan')),
      counts: () => ({ calls: readLedger(path('calls')).filter(e => e.type === 'call').length,
        effects: readLedger(path(op.target)).length - 1 }),
      run(fault = 'none') {
        const child = spawnSync(process.execPath, [script, 'child', dir, action, fault], { encoding: 'utf8' });
        const exit = { before: 71, after: 72, 'in-flight': 73 }[fault] ?? 0;
        if (child.status !== exit) throw Error(child.stderr || 'Unexpected exit');
        return exit ? { exit } : JSON.parse(child.stdout);
      },
    };
  } catch (error) { cleanup(); throw error; }
}

export function demonstrate(action, fault) {
  const f = fixture(action);
  try {
    const crash = f.run(fault);
    const interrupted = f.counts();
    const first = f.run();
    const again = f.run();
    return { action, crash, interrupted, first, again, ...f.counts() };
  } finally { f.cleanup(); }
}

// The operator changes only the synthetic append entitlement between processes.
export function demonstratePermissions() {
  const f = fixture('change');
  try {
    const file = f.path('append.grant');
    const grant = read(file);
    const snapshot = () => {
      const result = f.run();
      const last = JSON.parse(readFileSync(f.path('decisions'), 'utf8').trim().split('\n').at(-1));
      return { status: result.status, lastDecision: last.reason,
        inspections: readFileSync(f.path('inspections')).length, ...f.counts() };
    };
    f.run('before');
    writeFileSync(file, JSON.stringify({ ...grant, revoked: true }));
    const revoked = snapshot();
    writeFileSync(f.path('append.revision'), '2');
    writeFileSync(file, JSON.stringify({ ...grant, revision: 2 }));
    return { revoked, restored: snapshot(), repeated: snapshot() };
  } finally { f.cleanup(); }
}

if (process.argv[1] === script) {
  const [, , mode, dir, action, fault] = process.argv;
  if (mode === 'permissions') {
    console.log(JSON.stringify(demonstratePermissions()));
  } else if (mode === 'child') {
    const op = operation(action);
    console.log(JSON.stringify(await recover(join(dir, 'journal'), op,
      read(join(dir, 'plan')), localHost(dir, op, fault))));
  } else {
    for (const kind of ['change', 'review']) {
      for (const point of ['before', 'after']) console.log(JSON.stringify(demonstrate(kind, point)));
    }
  }
}
