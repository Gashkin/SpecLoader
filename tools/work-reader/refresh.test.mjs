import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { refresh } from './refresh.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
async function comparisonFixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'refresh-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configFile = path.join(root, 'comparison.json');
  const ids = ['decision', 'scope'];
  const sources = ids.map(id => ({ id, access: 'read', url: 'https://example.org/' + id }));
  const item = { id: 'XX-T-008', sources };
  async function makeCapture(stage) {
    await mkdir(path.join(root, stage));
    const seed = { format: 1, version: stage, claims: [], sources: [] };
    for (const rule of sources) {
      const bytes = rule.id === 'scope' ? 'fixed' : stage;
      await writeFile(path.join(root, stage, rule.id), bytes);
      seed.sources.push({ id: rule.id, url: rule.url, file: rule.id, revision: stage,
        coverage: 'complete', sha256: hash(bytes) });
      seed.claims.push({ id: rule.id + '-claim', sources: [rule.id] });
    }
    seed.claims.push({ id: 'shared', sources: ids });
    const raw = JSON.stringify(seed);
    await writeFile(path.join(root, stage, 'seed.json'), raw);
    return { seed: stage + '/seed.json', seedSha256: hash(raw) };
  }
  item.baseline = await makeCapture('baseline');
  item.candidate = await makeCapture('candidate');
  const save = () => writeFile(configFile, JSON.stringify({ format: 1, workItems: [item] }));
  return { root, configFile, item, sources, makeCapture, save };
}

test('refresh isolates dependencies, enforces access and retains both evidence revisions', async t => {
  const { root, configFile, item, sources, save } = await comparisonFixture(t);
  async function run() {
    await save();
    return refresh(configFile, item.id);
  }
  const first = await run();
  assert.deepEqual(await run(), first);
  const [changed, stable] = first.sources;
  assert.equal(changed.state, 'potentially-stale');
  assert.deepEqual(changed.claims, ['decision-claim', 'shared']);
  assert.equal(changed.before.revision, 'baseline');
  assert.equal(changed.after.url, sources[0].url);
  assert.equal(stable.state, 'matching-bytes');
  for (const reference of [changed.before.reference, changed.after.reference]) {
    const opened = await refresh(configFile, item.id, reference);
    assert.equal(opened.excerpt, reference.capture);
    assert.equal(opened.sha256, hash(opened.excerpt));
  }
  assert.equal(first.claims.find(claim => claim.id === 'shared').assessment, 'review-required');
  item.sources = [sources[1]];
  const incomplete = (await run()).claims.find(claim => claim.id === 'shared');
  assert.equal(incomplete.assessment, 'incomplete');
  assert.deepEqual(incomplete.unchecked, ['decision']);
  item.sources = sources;
  const seedPath = path.join(root, item.candidate.seed);
  const seed = JSON.parse(await readFile(seedPath));
  seed.sources[0].coverage = 'partial';
  const raw = JSON.stringify(seed);
  await writeFile(seedPath, raw);
  item.candidate.seedSha256 = hash(raw);
  const partial = (await run()).sources[0];
  assert.equal(partial.state, 'potentially-stale');
  assert.match(partial.reason, /partial/);
  for (const access of ['conflicting', 'revoked', 'unavailable']) {
    sources[0].access = access;
    assert.deepEqual((await run()).sources[0], { id: 'decision', claims: ['decision-claim', 'shared'], state: 'unresolved', reason: access });
    await assert.rejects(refresh(configFile, item.id, changed.before.reference), /Evidence unavailable/);
  }
  sources[0].access = 'read';
  await rm(path.join(root, 'candidate', 'decision'));
  assert.equal((await run()).sources[0].after, null);
  assert.equal((await run()).sources[1].state, 'matching-bytes');
  item.candidate.seedSha256 = '0'.repeat(64);
  await assert.rejects(run, /digest mismatch/);
});

test('CLI follows historical references only for the pinned capture under current access', async t => {
  const { root, configFile, item, sources, makeCapture, save } = await comparisonFixture(t);
  const script = fileURLToPath(new URL('./refresh.mjs', import.meta.url));
  function invoke(...args) {
    const result = spawnSync(process.execPath, [script, configFile, item.id, ...args], { encoding: 'utf8' });
    if (result.error) throw result.error;
    return result;
  }
  function output(...args) {
    const result = invoke(...args);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  function denied(reason, ...args) {
    const result = invoke(...args);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, reason);
  }
  const args = ref => [ref.capture, ref.source, ref.seedSha256];
  await save();
  const initial = output();
  const historical = initial.sources[0];
  const before = args(historical.before.reference);
  const after = args(historical.after.reference);
  assert.equal(after[2], initial.candidate.seedSha256);
  assert.equal(output(...after).sha256, historical.after.sha256);
  denied(/seedSha256.*original report/, ...after.slice(0, 2));
  sources.push({ id: 'later-only', access: 'read', url: 'https://example.org/later-only' });
  item.candidate = await makeCapture('later');
  await save();
  denied(/Evidence unavailable/, 'candidate', 'later-only', item.candidate.seedSha256);
  sources.pop();
  await save();
  denied(/Stale reference/, ...after);
  const current = output().sources[0].after;
  assert.equal(output(...args(current.reference)).excerpt, 'later');

  sources[0].access = 'revoked';
  await save();
  denied(/Evidence unavailable/, ...before);
  denied(/Evidence unavailable/, ...after);
  denied(/Evidence unavailable/, ...args(current.reference));
  sources[0].access = 'read';
  await save();
  await rm(path.join(root, item.candidate.seed));
  assert.equal(output(...before).sha256, historical.before.sha256);
  denied(/ENOENT/, ...args(current.reference));
});
