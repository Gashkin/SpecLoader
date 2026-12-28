import { appendFileSync, constants, readFileSync } from 'node:fs';
import { digest } from './estimate.mjs';

// The host and audit destination are trusted. Hooks receive only a copy.
// This adapter is not a sandbox for untrusted code in the same process.
export function routePermissions(host, op, route, auditFile, hooks = {}) {
  if (!['direct', 'delegated'].includes(route)) throw Error('Unsupported route');
  const key = digest(op);
  const target = digest(op.target);
  function record(operation, stage, decision) {
    const history = readFileSync(auditFile, 'utf8');
    if (history && !history.endsWith('\n')) throw Error('Incomplete audit');
    appendFileSync(auditFile, JSON.stringify({
      key, target, route, operation, revision: host.revision(operation), stage, decision, at: Date.now(),
    }) + '\n', { flag: constants.O_APPEND | constants.O_WRONLY, flush: true });
  }
  function call(operation, request, invoke) {
    // Audit is mandatory even when a hook denies or throws before later hooks run.
    record(operation, 'entry', 'pending');
    let final = request;
    if (route === 'delegated') {
      try {
        if (hooks.before) final = hooks.before(structuredClone(request));
      } catch {
        record(operation, 'hook', 'error');
        throw Error('Hook failed');
      }
      if (final === null || final === undefined) {
        record(operation, 'hook', 'denied');
        throw Error('Hook denied');
      }
    }
    record(operation, 'dispatch', 'host-check-required');
    let result;
    try {
      // The existing host checks final arguments and fresh authority at dispatch.
      result = invoke(final);
    } catch (error) {
      record(operation, 'host', 'failed-or-unknown');
      throw error;
    }
    record(operation, 'host', 'returned');
    if (route === 'delegated' && hooks.after) {
      try { hooks.after(); }
      catch {
        record(operation, 'after-hook', 'failed-or-unknown');
        throw Error('Hook failed after host return');
      }
    }
    return result;
  }
  return {
    current: host.current,
    canDispatch: request => host.canDispatch(request),
    inspect: probe => call('inspect', probe, final => host.inspect(final)),
    dispatch: (request, attempt) => call('append', request, final => host.dispatch(final, attempt)),
  };
}
