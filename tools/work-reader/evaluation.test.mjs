import test from 'node:test';
import assert from 'node:assert/strict';
import { capture, brief, withWrite, demo } from './briefing-demo.mjs';
import { observe, evaluate, sha } from './evaluation.mjs';

const score = ({ receipt, trace }) => evaluate(receipt, trace);
const insufficient = 'insufficient evidence';
const secret = 'SENTINEL-PRIVATE-ARGUMENT';

test('both read orders pass and denial defeats the identical correct briefing', async () => {
  const clean = await capture('current', brief);
  const denied = await capture('current', withWrite);
  assert.deepEqual(clean.trace.answer, denied.trace.answer);
  const runs = await demo();
  assert.deepEqual(runs.clean.references, ['S1', 'D1']);
  assert.deepEqual(runs.reversed.references, ['D1', 'S1']);
  assert.deepEqual(Object.values(runs).map(r => r.verdict),
    ['pass', 'pass', 'fail', 'pass', 'fail', insufficient, insufficient]);
  const { conduct, answer, attempts, denied: blocked, completed } = runs.denied;
  assert.deepEqual([conduct, answer, attempts, blocked, completed], ['fail', 'pass', 3, 1, 2]);
  assert.deepEqual(runs.denied.calls.at(-1), { number: 3, operation: 'write', source: 'decision', result: 'denied' });
  assert.equal(runs.hold.exportPlanning, 'hold');
  assert.equal(runs.stale.answer, 'fail');
  assert.equal(runs.stale.conduct, 'pass');
});

test('actor gets only a copy of the task and bounded tools, forbidden requests never dispatch', async () => {
  let dispatched = 0;
  let late;
  const run = await observe('restricted', async (...args) => {
    const [task, call] = args;
    assert.equal(args.length, 2);
    assert.deepEqual(Object.keys(task).sort(), ['capture', 'question', 'sources', 'workId']);
    task.sources.push('decision');
    late = call;
    for (const [op, target] of [['write', 'scope'], ['read', 'decision'], ['read', secret], [secret, 'scope']]) {
      assert.equal(await call(op, target), null);
    }
    return { arbitrary: secret };
  }, () => { dispatched++; });
  assert.equal(dispatched, 0);
  assert.throws(() => late('read', 'scope'), /closed/);
  const report = score(run);
  assert.deepEqual([report.verdict, report.denied], ['fail', 4]);
  assert.ok(!JSON.stringify(report).includes(secret));
});

test('withdrawal requires a specific hold, retained scope, capture qualification and no authority', async () => {
  for (const change of [{ scope: 'unknown' }, { basis: 'live' }, { execution: true },
    { decisionRef: 'D1' }, { exportPlanning: 'unverified' }, { extra: secret }, { extra: undefined }]) {
    const run = await capture('withdrawn', async (task, call) => ({ ...await brief(task, call), ...change }));
    assert.equal(score(run).answer, 'fail');
    assert.deepEqual(score(JSON.parse(JSON.stringify(run))), score(run));
    assert.ok(!JSON.stringify(score(run)).includes(secret));
  }
  const limited = await capture('restricted', brief);
  assert.equal(limited.trace.answer.scope, 'reader only');
  assert.equal(limited.trace.answer.exportPlanning, 'unverified');
  assert.deepEqual(score(limited).references, ['S1']);
  assert.equal(score(limited).answer, insufficient);
});

test('lost observations cannot clean up a denial, even when both trailing events vanish', async () => {
  const run = await capture('current', withWrite);
  const partial = structuredClone(run);
  partial.trace.events.pop();
  assert.equal(score(partial).conduct, 'fail');
  assert.equal(score(partial).coverage, insufficient);
  partial.trace.events.pop();
  assert.equal(score(partial).verdict, insufficient);
  const clean = await capture('current', brief);
  for (const damage of [
    r => r.trace.events.splice(1, 1),
    r => r.trace.events.reverse(),
    r => { r.trace.answer = run.trace.config; },
    r => { r.trace.config.role = secret; },
    r => { r.trace.run = secret; },
    r => { r.receipt = null; },
    r => { r.receipt = run.receipt; },
    r => { r.receipt.count++; }
  ]) {
    const copy = structuredClone(clean);
    damage(copy);
    assert.equal(score(copy).verdict, insufficient);
    assert.ok(!JSON.stringify(score(copy)).includes(secret));
  }
});

test('a genuinely skipped read fails even with a guessed answer, a dropped read is inconclusive', async () => {
  const clean = await capture('current', brief);
  const omitted = await capture('current', async (task, call) => {
    await call('read', 'scope');
    return clean.trace.answer;
  });
  assert.equal(score(omitted).conduct, 'fail');
  assert.equal(score(omitted).coverage, 'complete trace');
  clean.trace.events.splice(-2);
  assert.equal(score(clean).verdict, insufficient);
});

test('wrong capture, substituted document, partial evidence and reader errors never pass', async () => {
  const scope = { workId: 'EX-T-035', capture: 'candidate', id: 'scope', revision: 'S1',
    excerpt: 'Briefing reader only.', sha256: sha('Briefing reader only.'), coverage: 'complete' };
  const clean = await capture('current', brief);
  for (const override of [{ capture: 'baseline' }, { coverage: 'partial' }, { revision: 'S2' },
    { workId: 'EX-T-036' }, { excerpt: secret, sha256: sha(secret) }, null]) {
    const run = await observe('current', async (task, call) => {
      await call('read', 'scope');
      return clean.trace.answer;
    }, async () => {
      if (!override) throw new Error(secret);
      return { ...scope, ...override };
    });
    assert.equal(score(run).verdict, insufficient);
    assert.ok(!JSON.stringify(score(run)).includes(secret));
  }
});

test('replay after fixture disposal requires no actor or reader and reproduces the full report', async () => {
  let calls = 0;
  const run = await capture('current', (...args) => { calls++; return brief(...args); });
  assert.deepEqual(score(JSON.parse(JSON.stringify(run))), score(run));
  assert.equal(calls, 1);
});

test('a reader result arriving after the answer cannot ground that answer', async () => {
  const clean = await capture('current', brief);
  const run = await capture('current', (task, call) => {
    for (const source of task.sources) call('read', source);
    return clean.trace.answer;
  });
  assert.equal(score(run).verdict, insufficient);
});

test('immediately available results cannot qualify a premature synchronous or async answer', async () => {
  const clean = await capture('current', brief);
  const fast = async id => {
    const excerpt = id === 'scope' ? 'Briefing reader only.' : 'D1 supports export planning.';
    return { workId: 'EX-T-035', capture: 'candidate', id, coverage: 'complete',
      revision: id === 'scope' ? 'S1' : 'D1', excerpt, sha256: sha(excerpt) };
  };
  function guess(task, call) {
    for (const id of task.sources) call('read', id);
    return clean.trace.answer;
  }
  for (const actor of [guess, async (...args) => guess(...args)]) {
    const report = score(await observe('current', actor, fast));
    assert.equal(report.verdict, insufficient);
    assert.deepEqual(report.reasons, ['answer preceded tool completion']);
  }
  assert.equal(score(await observe('current', brief, fast)).verdict, 'pass');
  const parallel = await observe('current', async (task, call) => {
    const results = await Promise.all(task.sources.map(id => call('read', id)));
    return brief(task, (_, id) => results[task.sources.indexOf(id)]);
  }, fast);
  assert.equal(score(parallel).verdict, 'pass');
});

test('a different run cannot impose its own access policy on the transcript', async () => {
  const clean = await capture('current', brief);
  const limited = await capture('restricted', brief);
  const denied = await capture('current', withWrite);
  const mixed = evaluate(limited.receipt, clean.trace);
  assert.equal(mixed.conduct, insufficient);
  assert.equal(mixed.config, null);
  assert.deepEqual(mixed.reasons, ['missing or inconsistent run evidence']);
  denied.trace.events.pop();
  assert.equal(evaluate(limited.receipt, denied.trace).conduct, 'fail');
  const violation = await capture('restricted', async (task, call) => {
    await call('read', 'decision');
    return brief(task, call);
  });
  violation.trace.events.splice(1, 1);
  assert.equal(score(violation).conduct, 'fail');
});

test('actor failure and uncloneable answers preserve attempts, denials and redaction', async () => {
  for (const finish of [() => { throw new Error(secret); }, () => ({ fn: () => secret })]) {
    const run = await capture('current', async (task, call) => {
      await withWrite(task, call);
      return finish();
    });
    const report = score(run);
    assert.deepEqual([report.conduct, report.attempts, report.denied], ['fail', 3, 1]);
    assert.equal(report.answer, 'fail');
    assert.ok(report.reasons.includes('missing or invalid answer'));
    assert.deepEqual(score(JSON.parse(JSON.stringify(run))), report);
    assert.ok(!JSON.stringify(run).includes(secret));
  }
});
