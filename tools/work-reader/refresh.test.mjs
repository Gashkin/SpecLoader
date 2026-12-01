import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { refresh } from './refresh.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
test('refresh isolates dependencies, enforces access and retains both evidence revisions', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'refresh-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configFile = path.join(root, 'comparison.json');
  const ids = ['decision', 'scope'];
  const sources = ids.map(id => ({ id, access: 'read', url: 'https://example.org/' + id }));
  const item = { id: 'XX-T-008', sources };
  for (const stage of ['baseline', 'candidate']) {
    await mkdir(path.join(root, stage));
    const seed = { format: 1, version: stage, claims: [], sources: [] };
    for (const rule of sources) {
      const bytes = rule.id === 'scope' ? 'fixed' : stage;
      await writeFile(path.join(root, stage, rule.id), bytes);
      seed.sources.push({ id: rule.id, url: rule.url, file: rule.id, revision: stage,
        coverage: 'complete', sha256: hash(bytes) });
      seed.claims.push({ id: rule.id + '-claim', sources: [rule.id] });
    }
    const raw = JSON.stringify(seed);
    await writeFile(path.join(root, stage, 'seed.json'), raw);
    item[stage] = { seed: stage + '/seed.json', seedSha256: hash(raw) };
  }
  async function run() {
    await writeFile(configFile, JSON.stringify({ format: 1, workItems: [item] }));
    return refresh(configFile, item.id);
  }
  const first = await run();
  assert.deepEqual(await run(), first);
  const [changed, stable] = first.sources;
  assert.equal(changed.state, 'potentially-stale');
  assert.deepEqual(changed.claims, ['decision-claim']);
  assert.equal(changed.before.revision, 'baseline');
  assert.equal(changed.after.url, sources[0].url);
  assert.equal(stable.state, 'matching-bytes');
  for (const access of ['conflicting', 'revoked', 'unavailable']) {
    sources[0].access = access;
    assert.deepEqual((await run()).sources[0], { id: 'decision', claims: ['decision-claim'], state: 'unresolved', reason: access });
  }
  sources[0].access = 'read';
  await rm(path.join(root, 'candidate', 'decision'));
  assert.equal((await run()).sources[0].after, null);
  assert.equal((await run()).sources[1].state, 'matching-bytes');
  item.candidate.seedSha256 = '0'.repeat(64);
  await assert.rejects(run, /digest mismatch/);
});
