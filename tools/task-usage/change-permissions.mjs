import { appendFileSync, constants, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { digest } from './estimate.mjs';
import { currentAttempts, pendingAttempt } from './recovery.mjs';

// Fixed local provider. The fixture owner provisions these files, never the request.
const scope = (operation, op) => ({ project: 'SpecLoader', actor: 'local-coordinator',
  resource: 'change-ledger', operation, request: op });

export function provision(dir, op) {
  const write = (name, value) => writeFileSync(join(dir, name), JSON.stringify(value),
    { mode: 0o600, flag: 'wx' });
  const start = Date.now();
  for (const operation of ['inspect', 'append']) {
    write(operation + '.revision', 1);
    write(operation + '.grant', { scope: scope(operation, op), revision: 1,
      start, end: start + 3600000, revoked: false });
  }
  writeFileSync(join(dir, 'decisions'), '', { mode: 0o600, flag: 'wx' });
}

// Require the fixture writer's exact JSON encoding. Duplicate keys must not silently win.
function read(file) {
  const raw = readFileSync(file, 'utf8');
  const value = JSON.parse(raw);
  if (JSON.stringify(value) !== raw) throw Error('Invalid authority');
  return value;
}

function check(grant, expected, revision, now) {
  const { start, end } = grant;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end ||
      !Number.isSafeInteger(revision) || revision < 1) return 'invalid';
  if (grant.revoked === true) return 'revoked';
  if (grant.revision !== revision) return 'stale';
  if (!same(grant, { scope: expected, revision, start, end, revoked: false })) return 'scope';
  return validity(grant, now);
}

function validity({ start, end }, now) {
  if (!Number.isSafeInteger(now)) return 'invalid';
  if (now < start) return 'future';
  if (now >= end) return 'expired';
  return 'allowed';
}

// This small, private fixture has a single writer. A crash may leave a partial
// final line. Preserve it for recovery instead of joining it to a new decision.
function audit(file, decision) {
  const history = readFileSync(file, 'utf8');
  if (history && !history.endsWith('\n')) return false;
  appendFileSync(file, JSON.stringify(decision) + '\n',
    { flag: constants.O_APPEND | constants.O_WRONLY, flush: true });
  return true;
}

export function changeHost(dir, op, provider) {
  const key = digest(op);
  const path = name => join(dir, name);
  const current = () => read(path('authority'));

  function permit(operation, stage, matches) {
    let reason = 'unavailable';
    let revision = null;
    let grant;
    let at = Date.now();
    try {
      const version = read(path(operation + '.revision'));
      if (Number.isSafeInteger(version) && version > 0) revision = version;
      grant = read(path(operation + '.grant'));
      if (!matches()) reason = 'request';
      else if (operation === 'append' && !same(current(), op)) reason = 'authority';
      else {
        at = Date.now();
        reason = check(grant, scope(operation, op), revision, at);
      }
    } catch { /* Missing or malformed authority is never a grant. */ }
    const allowed = reason === 'allowed';
    const decision = { key, at, operation, stage, revision, allowed, reason };
    try {
      if (!audit(path('decisions'), decision) || !allowed) return false;
      // The clock can cross the exclusive end during a blocking flush.
      const now = Date.now();
      const final = validity(grant, now);
      if (final === 'allowed') return true;
      audit(path('decisions'), { ...decision, at: now, allowed: false, reason: final });
      return false;
    } catch { return false; }
  }

  // A read alone cannot dispatch. Consume a successful non-start observation once,
  // and only for the next intent recorded by recovery for this request.
  let inspected;
  return {
    current,
    // Audit metadata only. Permission is still rechecked at the provider boundary.
    revision(operation) {
      if (!['inspect', 'append'].includes(operation)) return null;
      try {
        const value = read(path(operation + '.revision'));
        return Number.isSafeInteger(value) && value > 0 ? value : null;
      } catch { return null; }
    },
    inspect(probe) {
      inspected = undefined;
      if (!permit('inspect', 'provider', () => probe.key === key &&
          typeof probe.nonce === 'string' && /^[a-f0-9-]{36}$/.test(probe.nonce) &&
          same(probe.attempts, currentAttempts(path('journal'), op)) &&
          same(probe, { key, nonce: probe.nonce, attempts: probe.attempts }))) return null;
      const result = provider.inspect(probe);
      if (result?.status === 'not-started') inspected = [...probe.attempts];
      return result;
    },
    canDispatch(request) {
      return permit('append', 'preflight', () => same(request, op));
    },
    dispatch(request, attempt) {
      const prefix = inspected;
      inspected = undefined;
      if (!permit('append', 'provider', () => same(request, op) && prefix &&
          pendingAttempt(path('journal'), op, prefix, attempt))) throw Error('Append withheld');
      // Only trusted values reach the effect. No asynchronous gap or caller callback.
      provider.dispatch(op, attempt);
    },
  };
}

