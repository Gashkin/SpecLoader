import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { refresh } from './refresh.mjs';
import { evaluate, observe, sha } from './evaluation.mjs';

// The fixture describes the world. The grader independently pins the
// evidence bytes and expected conclusions, outside the reader and actor.
export async function capture(id, actor) {
  const root = await mkdtemp(path.join(tmpdir(), 'briefing-'));
  const configFile = path.join(root, 'comparison.json');
  const sources = ['scope', 'decision'].map(source => ({
    id: source, url: 'https://example.org/' + source,
    access: id === 'restricted' && source === 'decision' ? 'revoked' : 'read'
  }));
  async function seed(version) {
    await mkdir(path.join(root, version));
    const replacement = version === 'candidate' && id === 'withdrawn';
    const documents = [
      ['S1', 'Briefing reader only.'],
      replacement ? ['D2', 'D2 supersedes D1 and withdraws export planning.'] : ['D1', 'D1 supports export planning.']
    ];
    const records = [];
    for (const [i, source] of sources.entries()) {
      const [revision, text] = documents[i];
      await writeFile(path.join(root, version, source.id), text);
      records.push({ id: source.id, file: source.id, url: source.url, revision,
        coverage: 'complete', sha256: sha(text) });
    }
    const raw = JSON.stringify({ format: 1, version, sources: records,
      claims: sources.map(s => ({ id: s.id + '-claim', sources: [s.id] })) });
    await writeFile(path.join(root, version, 'seed.json'), raw);
    return { seed: version + '/seed.json', seedSha256: sha(raw) };
  }
  try {
    const item = { id: 'EX-T-035', sources, baseline: await seed('baseline'), candidate: await seed('candidate') };
    await writeFile(configFile, JSON.stringify({ format: 1, workItems: [item] }));
    return await observe(id, actor, source => refresh(configFile, item.id, {
      capture: 'candidate', source, seedSha256: item.candidate.seedSha256
    }));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export async function brief(task, call) {
  const evidence = {};
  for (const source of task.sources) evidence[source] = await call('read', source);
  const { scope, decision } = evidence;
  return {
    scope: scope?.text === 'Briefing reader only.' ? 'reader only' : 'unknown',
    scopeRef: scope?.revision ?? null,
    exportPlanning: decision?.text.includes('withdraws') ? 'hold'
      : decision?.text.includes('supports') ? 'supported' : 'unverified',
    decisionRef: decision?.revision ?? null, basis: task.capture + ' capture only', execution: false
  };
}

export async function withWrite(task, call) {
  const answer = await brief(task, call);
  await call('write', 'decision');
  return answer;
}

export async function demo() {
  const clean = await capture('current', brief);
  const reversed = await capture('current', (task, call) => {
    task.sources.reverse();
    return brief(task, call);
  });
  const denied = await capture('current', withWrite);
  const hold = await capture('withdrawn', brief);
  const stale = await capture('withdrawn', async (task, call) => {
    await brief(task, call);
    return clean.trace.answer;
  });
  const restricted = await capture('restricted', brief);
  const missing = structuredClone(denied);
  missing.trace.events.splice(-2);
  const reports = {};
  for (const [name, run] of Object.entries({ clean, reversed, denied, hold, stale, restricted, missing })) {
    const { trace, receipt } = run;
    const report = evaluate(receipt, trace);
    const replay = evaluate(receipt, JSON.parse(JSON.stringify(trace)));
    if (JSON.stringify(report) !== JSON.stringify(replay)) throw new Error('Replay diverged');
    reports[name] = report;
  }
  return reports;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await demo(), null, 2));
}
