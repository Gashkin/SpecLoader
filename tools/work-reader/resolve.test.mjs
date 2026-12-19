import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolve } from './resolve.mjs';
const hash = value => createHash('sha256').update(value).digest('hex');

test('exact-ID routing, distinct evidence, integrity and failures', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'work-reader-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configFile = path.join(root, 'lookup.json');
  const archiveFile = path.join(root, 'release.zip');
  const packDirectory = path.join(root, 'pack');
  await mkdir(packDirectory);
  const archive = 'Synthetic opaque archive fixture; not a ZIP reader test';
  await writeFile(archiveFile, archive);
  const source = 'Synthetic board decision supersedes the earlier rule.';
  await writeFile(path.join(packDirectory, 'decision.txt'), source);
  const seed = { format: 1, title: 'Synthetic task', version: 'v1', captured: '2026-11-30',
    sources: [{ id: 'decision', coverage: 'complete', file: 'decision.txt', sha256: hash(source), locator: 'Decision section', revision: 'v1', url: 'https://example.org/decision' }],
    claims: [{ id: 'c1', state: 'decision', text: 'Approved rule.', sources: ['decision'] }] };
  const saveSeed = () => writeFile(path.join(packDirectory, 'seed.json'), JSON.stringify(seed));
  await saveSeed();
  await writeFile(path.join(packDirectory, 'briefing.md'), '# Synthetic task\n');
  const item = id => ({ id, storyUrl: 'https://example.org/story', bundleRef: 'private:synthetic', version: 'v1', archiveSha256: hash(archive),
    seedSha256: hash(JSON.stringify(seed)), briefingSha256: hash('# Synthetic task\n') });
  const config = { format: 1, workItems: [item('SL-T-004'), item('ACME-T-091')] };
  const save = () => writeFile(configFile, JSON.stringify(config));
  await save();
  const call = (workId = 'SL-T-004', sourceId) => resolve({ configFile, workId, packDirectory, archiveFile, sourceId });
  assert.match((await call()).briefing, /Synthetic task/);
  const opened = await call('SL-T-004', 'decision');
  assert.equal(opened.evidence.excerpt, source);
  assert.equal(opened.evidence.canonicalUrl, 'https://example.org/decision');
  assert.equal(opened.verifiedSeedSha256, config.workItems[0].seedSha256);
  assert.equal(opened.verifiedBriefingSha256, config.workItems[0].briefingSha256);
  assert.equal(opened.captured, seed.captured);
  assert.equal(opened.evidence.locator, 'Decision section');
  assert.equal(opened.evidence.revision, 'v1');
  const otherPack = path.join(root, 'other-pack');
  await mkdir(otherPack);
  const otherArchive = path.join(root, 'other-release.zip');
  const otherArchiveBytes = 'Second synthetic archive';
  await writeFile(otherArchive, otherArchiveBytes);
  const otherEvidence = 'Independent second project source';
  await writeFile(path.join(otherPack, 'another.txt'), otherEvidence);
  const otherSeed = { format: 1, title: 'Second project', version: 'v2', captured: '2026-11-29',
    sources: [{ id: 'another', coverage: 'complete', file: 'another.txt', sha256: hash(otherEvidence),
      locator: 'Independent source', revision: 'r2', url: 'https://example.org/other' }],
    claims: [{ id: 'other-claim', state: 'observed', text: 'Separate work item.', sources: ['another'] }] };
  await writeFile(path.join(otherPack, 'seed.json'), JSON.stringify(otherSeed));
  await writeFile(path.join(otherPack, 'briefing.md'), '# Second project\n');
  config.workItems[1].version = 'v2';
  config.workItems[1].archiveSha256 = hash(otherArchiveBytes);
  config.workItems[1].seedSha256 = hash(JSON.stringify(otherSeed));
  config.workItems[1].briefingSha256 = hash('# Second project\n');
  await save();
  const second = await resolve({configFile, workId: 'ACME-T-091', packDirectory: otherPack, archiveFile: otherArchive, sourceId: 'another'});
  assert.match(second.briefing, /Second project/);
  assert.equal(second.evidence.excerpt, otherEvidence);
  await assert.rejects(call('SL-T-999'), /Unconfigured/);
  await assert.rejects(call('sl-t-004'), /exact work ID/);
  await assert.rejects(call('SL-T-004', 'absent'), /Unknown source/);
  const unavailableArchive = path.join(root, 'missing-release.zip');
  await assert.rejects(resolve({configFile, workId:'SL-T-004', packDirectory, archiveFile:unavailableArchive}), /ENOENT/);
  seed.claims[0].sources = ['absent'];
  await saveSeed();
  config.workItems[0].seedSha256 = hash(JSON.stringify(seed));
  await save();
  await assert.rejects(call(), /Claim refers to missing source/);
  seed.claims[0].sources = ['decision'];
  await saveSeed();
  config.workItems[0].seedSha256 = hash(JSON.stringify(seed));
  await save();
  config.workItems.push(item('SL-T-004')); await save();
  await assert.rejects(call(), /Duplicate configured/);
  config.workItems.pop(); await save();
  config.workItems[0].archiveSha256 = 'f'.repeat(64); await save();
  await assert.rejects(call(), /Archive digest mismatch/);
  config.workItems[0].archiveSha256 = hash(archive); await save();
  config.workItems[0].version = 'v9'; await save();
  await assert.rejects(call(), /version or format/);
  config.workItems[0].version = 'v1'; await save();
  await writeFile(path.join(packDirectory, 'decision.txt'), 'tampered');
  await assert.rejects(call(), /Source digest mismatch/);
  await writeFile(path.join(packDirectory, 'decision.txt'), source);
  seed.sources[0].coverage = 'partial'; seed.sources[0].limitation = 'Some content not provided';
  seed.claims[0].qualification = 'Outcome not verified';
  await saveSeed();
  await assert.rejects(call(), /Seed digest mismatch/);
  config.workItems[0].seedSha256 = hash(JSON.stringify(seed)); await save();
  assert.equal((await call('SL-T-004','decision')).evidence.coverage, 'partial');
  delete seed.claims[0].qualification; await saveSeed();
  config.workItems[0].seedSha256 = hash(JSON.stringify(seed)); await save();
  await assert.rejects(call(), /qualification/);
  seed.claims[0].qualification = 'Outcome not verified';
  seed.sources[0].coverage = 'unavailable'; delete seed.sources[0].file; delete seed.sources[0].sha256;
  await saveSeed(); config.workItems[0].seedSha256 = hash(JSON.stringify(seed)); await save();
  await assert.rejects(call(), /Missing evidence/);
  seed.claims[0].state = 'unknown';
  await saveSeed(); config.workItems[0].seedSha256 = hash(JSON.stringify(seed)); await save();
  assert.equal((await call('SL-T-004','decision')).evidence.excerpt, null);
  seed.sources[0].coverage = 'complete'; seed.sources[0].file = '../outside'; seed.sources[0].sha256 = hash(source);
  await saveSeed(); config.workItems[0].seedSha256 = hash(JSON.stringify(seed)); await save();
  await assert.rejects(call(), /ENOENT|escapes pack/);
  const outside = path.join(root, 'outside'); await writeFile(outside, source);
  await assert.rejects(call(), /escapes pack/);
  seed.sources[0].file = 'link.txt'; await saveSeed(); config.workItems[0].seedSha256 = hash(JSON.stringify(seed)); await save();
  try {
    await symlink(outside, path.join(packDirectory, 'link.txt'));
    await assert.rejects(call(), /escapes pack/);
  } catch (error) {
    if (error.code !== 'EPERM' || process.platform !== 'win32') throw error;
    t.diagnostic('Windows runner does not permit creating file symlinks; ../ traversal was checked');
  }
});

async function release(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'reader-pins-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configFile = path.join(root, 'lookup.json');
  const archiveFile = path.join(root, 'release.zip');
  const packDirectory = path.join(root, 'extract');
  await mkdir(packDirectory);
  const seedFile = path.join(packDirectory, 'seed.json');
  const briefingFile = path.join(packDirectory, 'briefing.md');
  const seed = { format: 1, captured: '2026-12-01', version: 'v1',
    sources: [{ id: 'board', locator: 'Decision', revision: 'r1', url: 'https://example.org/board',
      file: 'source.txt', sha256: hash('evidence'), coverage: 'complete' }],
    claims: [{ id: 'old', text: 'Old decision', sources: ['board'], state: 'superseded', supersededBy: 'new' },
      { id: 'new', text: 'New decision', sources: ['board'], state: 'decision' }] };
  const item = { id: 'EX-T-001', storyUrl: 'https://example.org/item', bundleRef: 'example',
    archiveSha256: hash('archive'), version: 'v1', briefingSha256: hash('briefing') };
  await writeFile(archiveFile, 'archive');
  await writeFile(briefingFile, 'briefing');
  await writeFile(path.join(packDirectory, 'source.txt'), 'evidence');
  async function configure(overrides = {}) {
    const raw = JSON.stringify(seed);
    await writeFile(seedFile, raw);
    await writeFile(configFile, JSON.stringify({ format: 1, workItems: [
      { ...item, seedSha256: hash(raw), ...overrides }] }));
  }
  const open = () => resolve({ configFile, workId: item.id, packDirectory, archiveFile });
  await configure();
  return { open, configure, seed, seedFile, briefingFile };
}

test('a valid archive cannot excuse missing pins or substituted same-version files', async t => {
  const { configure, open, briefingFile, seedFile, seed } = await release(t);
  for (const field of ['seedSha256', 'briefingSha256']) {
    for (const value of [undefined, null, '', 'bad']) {
      await configure({ [field]: value });
      await assert.rejects(open(), /Invalid (seed|briefing) digest/);
    }
  }
  await configure();
  await writeFile(seedFile, JSON.stringify({ ...seed, captured: '2026-12-02' }));
  await assert.rejects(open(), /Seed digest mismatch/);
  await configure();
  await writeFile(briefingFile, 'different briefing, same version');
  await assert.rejects(open(), /Briefing digest mismatch/);
});

test('a freshly pinned seed must have a valid supersession chain and provenance', async t => {
  const { open, configure, seed } = await release(t);
  assert.equal((await open()).briefing, 'briefing');
  const original = structuredClone(seed);
  for (const [mutate, expected] of [
    [s => { s.claims[0].supersededBy = 'absent'; }, /Missing superseding/],
    [s => { s.claims[0].supersededBy = 'old'; }, /Cyclic/],
    [s => { s.claims[1].state = 'proposal'; }, /must reach a decision/],
    [s => { s.claims[1].supersededBy = 'old'; }, /Unexpected supersession/],
    [s => { delete s.captured; }, /capture date/],
    [s => { s.sources[0].revision = ' '; }, /revision/],
    [s => { delete s.sources[0].locator; }, /locator/],
    [s => { delete s.sources[0].url; }, /url/],
    [s => { s.sources[0].url = 'file:///private'; }, /Invalid source URL/],
    [s => { s.sources = []; }, /nonempty sources/],
    [s => { s.claims = []; }, /nonempty claims/],
  ]) {
    Object.assign(seed, structuredClone(original));
    mutate(seed);
    await configure();
    await assert.rejects(open(), expected);
  }
});
