import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolve } from './resolve.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const primaryId = 'SL-T-004';
const decisionText = 'Synthetic board decision supersedes the earlier rule.';
const observationText = 'A separate source records the session date.';

function source(id, bytes) {
  return {
    id, file: id + '.txt', sha256: hash(bytes), coverage: 'complete',
    locator: id + ' section', revision: 'r1', url: 'https://example.org/' + id,
  };
}

function primarySeed() {
  return {
    format: 1, title: 'Synthetic task', version: 'v1', captured: '2026-11-30',
    reviewedBy: 'Synthetic curator', reviewedOn: '2026-11-30',
    sources: [source('decision', decisionText), source('observation', observationText)],
    claims: [
      { id: 'rule', state: 'decision', text: 'Approved rule.', sources: ['decision'] },
      { id: 'date', state: 'observed', text: 'Date recorded.', sources: ['observation'] },
    ],
  };
}

async function makeRelease(root, id, seed, excerpts) {
  const packDirectory = path.join(root, id);
  const archiveFile = path.join(root, id + '.zip');
  await mkdir(packDirectory);
  const archive = 'Synthetic opaque archive fixture for ' + id;
  const seedBytes = JSON.stringify(seed);
  const briefing = '# ' + seed.title + '\n';
  await writeFile(archiveFile, archive);
  await writeFile(path.join(packDirectory, 'seed.json'), seedBytes);
  await writeFile(path.join(packDirectory, 'briefing.md'), briefing);
  for (const [file, bytes] of Object.entries(excerpts)) {
    await writeFile(path.join(packDirectory, file), bytes);
  }
  const item = {
    id, storyUrl: 'https://example.org/story/' + id, bundleRef: 'private:' + id,
    version: seed.version, archiveSha256: hash(archive), seedSha256: hash(seedBytes),
    briefingSha256: hash(briefing),
  };
  return { packDirectory, archiveFile, item, seed, briefing };
}

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'work-reader-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configFile = path.join(root, 'lookup.json');
  const release = await makeRelease(root, primaryId, primarySeed(), {
    'decision.txt': decisionText, 'observation.txt': observationText,
  });
  const config = { format: 1, workItems: [release.item] };
  const saveConfig = () => writeFile(configFile, JSON.stringify(config));
  const read = (sourceId, overrides = {}) => resolve({
    configFile, workId: primaryId, packDirectory: release.packDirectory,
    archiveFile: release.archiveFile, sourceId, ...overrides,
  });
  // An authorised curator can pin a semantically invalid seed. A matching digest
  // therefore must not skip the same checks that apply when producing the pack.
  async function repinSeed() {
    const bytes = JSON.stringify(release.seed);
    release.item.seedSha256 = hash(bytes);
    await writeFile(path.join(release.packDirectory, 'seed.json'), bytes);
    await saveConfig();
  }
  await saveConfig();
  return { ...release, root, config, read, saveConfig, repinSeed };
}

test('routes exact IDs to independent releases and opens declared evidence', async t => {
  const f = await fixture(t);
  const secondId = 'ACME-T-091';
  const separate = 'A different project release.';
  const secondSeed = {
    ...primarySeed(), title: 'Second project', version: 'v2',
    sources: [source('another', separate)],
    claims: [{ id: 'other', state: 'observed', text: separate, sources: ['another'] }],
  };
  const second = await makeRelease(f.root, secondId, secondSeed, { 'another.txt': separate });
  f.config.workItems.push(second.item);
  await f.saveConfig();

  const first = await f.read('decision');
  assert.equal(first.briefing, f.briefing);
  assert.equal(first.evidence.excerpt, decisionText);
  assert.equal(first.evidence.canonicalUrl, 'https://example.org/decision');
  assert.equal(first.evidence.locator, 'decision section');
  assert.equal(first.evidence.revision, 'r1');
  const other = await f.read('another', {
    workId: secondId, packDirectory: second.packDirectory, archiveFile: second.archiveFile,
  });
  assert.equal(other.briefing, second.briefing);
  assert.equal(other.evidence.excerpt, separate);
  await assert.rejects(f.read(undefined, { workId: 'SL-T-999' }), /unconfigured/i);
  await assert.rejects(f.read(undefined, { workId: 'sl-t-004' }), /exact work ID/i);
  await assert.rejects(f.read('absent'), /unknown source/i);
  f.config.workItems.push(f.item);
  await f.saveConfig();
  await assert.rejects(f.read(), /duplicate configured/i);
});

test('requires a valid pin for each independently supplied release component', async t => {
  for (const key of ['archiveSha256', 'seedSha256', 'briefingSha256']) {
    await t.test(key, async t => {
      const f = await fixture(t);
      delete f.item[key];
      await f.saveConfig();
      await assert.rejects(f.read(), /digest|sha256|pin/i);
      f.item[key] = 'wrong';
      await f.saveConfig();
      await assert.rejects(f.read(), /digest|sha256|pin/i);
    });
  }
});

test('a valid archive alone cannot authenticate substituted release files', async t => {
  const f = await fixture(t);
  const seedPath = path.join(f.packDirectory, 'seed.json');
  await writeFile(seedPath, JSON.stringify({ ...f.seed, title: 'Another same-version pack' }));
  await assert.rejects(f.read(), /seed digest mismatch/i);
  await writeFile(seedPath, JSON.stringify(f.seed));
  await writeFile(path.join(f.packDirectory, 'briefing.md'), '# Substituted briefing\n');
  await assert.rejects(f.read(), /briefing digest mismatch/i);
  await writeFile(path.join(f.packDirectory, 'briefing.md'), f.briefing);
  await writeFile(path.join(f.packDirectory, 'decision.txt'), 'Altered excerpt');
  await assert.rejects(f.read('observation'), /digest mismatch/i);
});

test('wrong release version, wrong archive and unavailable archive fail closed', async t => {
  const f = await fixture(t);
  await assert.rejects(f.read(undefined, { archiveFile: path.join(f.root, 'missing.zip') }), /ENOENT/);
  f.item.version = 'v9';
  await f.saveConfig();
  await assert.rejects(f.read(), /version/i);
  f.item.version = 'v1';
  f.item.archiveSha256 = 'f'.repeat(64);
  await f.saveConfig();
  await assert.rejects(f.read(), /archive digest mismatch/i);
});

test('refuses pinned seeds with invalid metadata or claims', async t => {
  const cases = [
    ['capture date', s => { delete s.captured; }, /captured/i],
    ['reviewer', s => { delete s.reviewedBy; }, /reviewedBy/i],
    ['review date', s => { delete s.reviewedOn; }, /reviewedOn/i],
    ['provenance locator', s => { delete s.sources[0].locator; }, /locator/i],
    ['provenance revision', s => { delete s.sources[0].revision; }, /revision/i],
    ['canonical URL', s => { s.sources[0].url = 'file:///local'; }, /url/i],
    ['undeclared evidence', s => { s.claims[0].sources = ['absent']; }, /unknown source|missing source/i],
    ['unknown claim state', s => { s.claims[0].state = 'authorised'; }, /state/i],
    ['missing claim text', s => { s.claims[0].text = ''; }, /text/i],
    ['missing successor', s => { s.claims[0].state = 'superseded'; s.claims[0].supersededBy = 'absent'; }, /supersed/i],
    ['supersession cycle', s => { s.claims[0].state = 'superseded'; s.claims[0].supersededBy = 'rule'; }, /cycl/i],
    ['non-decision successor', s => { s.claims[0].state = 'superseded'; s.claims[0].supersededBy = 'date'; }, /supersession|decision/i],
  ];
  for (const [label, change, reason] of cases) {
    await t.test(label, async t => {
      const f = await fixture(t);
      change(f.seed);
      await f.repinSeed();
      await assert.rejects(f.read(), reason);
    });
  }
});

test('partially captured evidence requires a qualification; wholly unavailable support cannot settle a decision', async t => {
  const f = await fixture(t);
  const source = f.seed.sources[0];
  const claim = f.seed.claims[0];
  source.coverage = 'partial';
  source.limitation = 'Some content not provided';
  await f.repinSeed();
  await assert.rejects(f.read(), /qualification/i);
  claim.qualification = 'Outcome not verified.';
  await f.repinSeed();
  assert.equal((await f.read('decision')).evidence.coverage, 'partial');

  source.coverage = 'unavailable';
  delete source.file;
  delete source.sha256;
  await f.repinSeed();
  await assert.rejects(f.read(), /evidence|unknown/i);
  claim.state = 'unknown';
  await f.repinSeed();
  const unavailable = await f.read('decision');
  assert.equal(unavailable.evidence.coverage, 'unavailable');
  assert.equal(unavailable.evidence.excerpt, null);
  assert.equal(unavailable.evidence.limitation, source.limitation);
  assert.equal((await f.read('observation')).evidence.excerpt, observationText);
});

test('missing declared-present bytes invalidate the release even when opening unrelated evidence', async t => {
  const f = await fixture(t);
  await rm(path.join(f.packDirectory, 'decision.txt'));
  for (const id of [undefined, 'decision', 'observation']) {
    await assert.rejects(f.read(id), /missing|unreadable/i);
  }
});

test('supplied paths outside a release are rejected', async t => {
  const f = await fixture(t);
  const outside = path.join(f.root, 'outside.txt');
  const src = f.seed.sources[0];
  src.file = '../outside.txt';
  await f.repinSeed();
  await assert.rejects(f.read(), /outside|escapes|relative path/i);
  await writeFile(outside, decisionText);
  await assert.rejects(f.read(), /outside|escapes/i);
  try {
    await symlink(outside, path.join(f.packDirectory, 'link.txt'));
  } catch (error) {
    if (error.code !== 'EPERM' || process.platform !== 'win32') throw error;
    t.diagnostic('Windows runner does not permit creating file symlinks; ../ traversal was checked');
    return;
  }
  src.file = 'link.txt';
  await f.repinSeed();
  await assert.rejects(f.read(), /outside|escapes/i);
});
