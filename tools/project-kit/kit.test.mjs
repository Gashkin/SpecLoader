import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const kit = join(here, 'kit.mjs');
const config = join(here, 'specloader.json');
const read = path => JSON.parse(readFileSync(path));
const save = (path, data) => writeFileSync(path, JSON.stringify(data));
const digest = data => createHash('sha256').update(data).digest('hex');
const catalogue = read(join(here, 'releases.json'));

test('SpecLoader installs, upgrades and recovers outside the checkout', t => {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'kit trial ')));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const root = join(work, 'kit');
  mkdirSync(root);
  const local = join(work, 'settings.json');
  const settings = Buffer.from(' { "custom" : true }  \r\n');
  writeFileSync(local, settings);
  const result = (...args) => spawnSync(process.execPath, args, { encoding: 'utf8' });
  function ok(command, ...args) {
    const run = result(kit, command, ...args);
    assert.equal(run.status, 0, run.stderr);
    return run.stdout && JSON.parse(run.stdout);
  }
  function fails(pattern, ...args) {
    const run = result(kit, ...args);
    assert.equal(run.status, 1);
    assert.match(run.stderr, pattern);
  }
  const one = join(work, '1.json');
  const two = join(work, '2.json');
  for (const [v, out] of [['1', one], ['2', two]]) {
    if (process.env.KIT_BUNDLES) cpSync(join(process.env.KIT_BUNDLES, v + '.json'), out);
    else ok('export', v, out);
  }
  const first = join(work, 'first.json');
  save(first, { version: '1', revision: catalogue['1'].revision, profile: 'replay' });
  const preview = (req, src) => ok('preview', root, req, src);
  const apply = (req, src, token = preview(req, src).token) => ok('apply', root, req, src, token);
  const status = () => ok('status', root);
  const pointer = join(root, 'active.json');
  const snapshot = () => readdirSync(root, { recursive: true, withFileTypes: true })
    .map(f => [f.parentPath, f.name, f.isFile() && digest(readFileSync(join(f.parentPath, f.name)))]).sort();

  // A real SpecLoader briefing. Keep the pack and its output outside the managed tree.
  const source = readFileSync(join(here, '../../README.md'), 'utf8');
  const excerpt = source.replaceAll('\r\n', '\n').split('## Governance')[1].split('##')[0].trim();
  assert.equal(digest(excerpt), 'adc453c6573b09a779fbc297d2aa2ea7fbe47de08d252da2b6a27da1339f3f39', 'Review changed governance source');
  assert.match(excerpt, /Ger retains product ownership and final merge authority/);
  writeFileSync(join(work, 'governance.txt'), excerpt);
  const seed = join(work, 'seed.json');
  save(seed, {
    format: 1, title: 'Who can merge SpecLoader changes?', version: '1',
    captured: '2026-12-30', reviewedBy: 'T21 implementer', reviewedOn: '2026-12-30',
    sources: [{ id: 'policy', coverage: 'complete', locator: 'README Governance',
      revision: read(config).revision, url: 'https://github.com/Gashkin/SpecLoader/blob/' +
        read(config).revision + '/README.md#governance', file: 'governance.txt', sha256: digest(excerpt) }],
    claims: [{ id: 'owner', state: 'observed', text: 'Ger retains final merge authority.', sources: ['policy'] }]
  });
  const out = join(work, 'briefing.md');
  function replay() {
    const { entry, revision, files } = status();
    // Windows CI runs on a separate machine with only the controller and JSON bundles.
    const windows = process.platform === 'win32';
    if (windows) {
      assert.ok(process.env.KIT_BUNDLES, 'Use the standalone Windows consumer directory');
      for (const name of ['../../.git', '../knowledge-pack']) {
        assert.equal(existsSync(join(here, name)), false, 'Producer tree present');
      }
    }
    const grants = windows ? [] : ['--permission', '--allow-fs-read=' + work, '--allow-fs-write=' + work];
    const run = spawnSync(process.execPath, [...grants, entry, '--seed', seed, '--out', out], { cwd: work, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const text = readFileSync(out, 'utf8');
    assert.match(text, /Ger retains final merge authority\. \[policy\]/);
    assert.ok(text.includes(read(config).revision));
    console.log(JSON.stringify({ entry, revision, files, output: digest(text) }));
    return digest(text);
  }
  assert.equal(apply(first, one), 'installed');
  assert.deepEqual(readdirSync(dirname(status().entry)), ['replay.mjs']);
  const original = replay();
  const before = snapshot();
  const plan = preview(config, two);
  assert.deepEqual(plan.compatibility, { seedFormat: 1, runtime: 'unchanged', profileChanged: false });
  assert.deepEqual(plan.changes, { 'replay.mjs': 'replace', 'evidence.mjs': 'add' });
  assert.deepEqual(snapshot(), before);
  const bad = join(work, 'bad.json');
  const bundle = read(two);
  save(bad, { ...bundle, revision: catalogue['1'].revision });
  fails(/Wrong source/, 'apply', root, config, bad, plan.token);
  save(bad, { ...bundle, files: { ...bundle.files, '../outside': '' } });
  fails(/Unexpected bundle/, 'preview', root, config, bad);
  bundle.files['replay.mjs'] += ' ';
  save(bad, bundle);
  fails(/Bad digest/, 'apply', root, config, bad, plan.token);
  save(bad, { ...read(config), profile: '../other' });
  fails(/Unsupported profile/, 'preview', root, bad, two);
  const denied = result('--permission', '--allow-fs-read=*', kit, 'apply', root, config, two, plan.token);
  assert.equal(denied.status, 1);
  assert.match(denied.stderr, /permission|Access to this API|FileSystemWrite/i);
  assert.deepEqual(snapshot(), before);
  // Stop the real installer between directory promotion and pointer replacement.
  const hook = join(work, 'interrupt.cjs');
  writeFileSync(hook, `
    const fs = require('node:fs');
    const rename = fs.renameSync;
    fs.renameSync = (src, dest) => {
      if (require('node:path').basename(dest) === 'active.json') process.exit(77);
      return rename(src, dest);
    };
    require('node:module').syncBuiltinESMExports();
  `);
  const interrupted = result('--require', hook, kit, 'apply', root, config, two, plan.token);
  assert.equal(interrupted.status, 77, interrupted.stderr);
  assert.equal(read(pointer).active.version, '1');
  assert.deepEqual(readdirSync(join(root, '2-replay')).sort(), ['evidence.mjs', 'replay.mjs']);
  assert.deepEqual(readFileSync(local), settings);
  assert.equal(replay(), original);
  assert.equal(apply(config, two, plan.token), 'installed');
  const latest = status();
  assert.deepEqual(readdirSync(dirname(latest.entry)).sort(), ['evidence.mjs', 'replay.mjs']);
  const upgraded = replay();
  const after = snapshot();
  assert.equal(apply(config, two), 'unchanged');
  assert.deepEqual(snapshot(), after);
  fails(/Preview expired/, 'apply', root, config, two, plan.token);
  const previous = join(root, '1-replay/replay.mjs');
  const bytes = readFileSync(previous);
  writeFileSync(previous, 'local edit');
  fails(/modified/, 'rollback', root);
  assert.equal(readFileSync(previous, 'utf8'), 'local edit');
  assert.equal(status().revision, latest.revision);
  writeFileSync(previous, bytes);
  ok('rollback', root);
  assert.equal(replay(), original);
  assert.equal(read(pointer).active.version, '1');
  ok('rollback', root);
  assert.equal(replay(), upgraded);
  const workshop = join(work, 'workshop.json');
  save(workshop, { ...read(config), profile: 'workshop' });
  const link = join(root, '2-workshop');
  symlinkSync(work, link, 'junction');
  fails(/linked directory/, 'preview', root, workshop, two);
  rmSync(link);
  apply(workshop, two);
  const installed = dirname(status().entry);
  assert.match(readFileSync(join(installed, 'README.md'), 'utf8'), /Prepare a pack/);
  const demo = result('--test', join(installed, 'replay.test.mjs'));
  assert.equal(demo.status, 0, demo.stdout + demo.stderr);
  assert.deepEqual(readFileSync(local), settings);
  assert.equal(digest(readFileSync(out)), upgraded);
  renameSync(pointer, pointer + '.saved');
  symlinkSync(work, pointer, 'junction');
  fails(/Invalid pointer/, 'status', root);
});
