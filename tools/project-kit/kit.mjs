import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const releases = JSON.parse(readFileSync(new URL('./releases.json', import.meta.url)));
const hash = data => createHash('sha256').update(data).digest('hex');
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const stat = file => lstatSync(file, { throwIfNoEntry: false });
function check(ok, message) {
  if (!ok) throw new Error(message);
}

// Only the reviewed catalogue supplies filenames. Requests select a closed profile.
function select(request) {
  const { version, revision, profile } = request;
  check(typeof version === 'string' && Object.hasOwn(releases, version), 'Unknown version');
  const release = releases[version];
  check(revision === release.revision, 'Revision mismatch');
  check(profile === 'replay' || (version === '2' && profile === 'workshop'), 'Unsupported profile');
  const files = Object.fromEntries(Object.entries(release.files).filter(([name]) =>
    profile === 'workshop' || ['replay.mjs', 'evidence.mjs'].includes(name)));
  return { version, revision, profile, files };
}

function exportRelease(version, output) {
  check(Object.hasOwn(releases, version), 'Unknown version');
  const { revision, files } = releases[version];
  const bundle = { version, revision, files: {} };
  for (const [name, digest] of Object.entries(files)) {
    const data = execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob',
      revision + ':tools/knowledge-pack/' + name]);
    check(hash(data) === digest, 'Git content mismatch ' + name);
    bundle.files[name] = data.toString('utf8');
  }
  writeFileSync(output, JSON.stringify(bundle), { flag: 'wx' });
}

const folder = (root, pin) => join(root, pin.version + '-' + pin.profile);
function verify(dir, pin) {
  const expected = new Set(Object.keys(pin.files));
  function visit(base, prefix) {
    check(stat(base)?.isDirectory(), 'Missing or linked directory ' + base);
    for (const name of readdirSync(base)) {
      const file = join(base, name);
      const key = prefix + name;
      if (stat(file).isDirectory() && key === 'example' && pin.profile === 'workshop') {
        visit(file, key + '/');
      } else {
        check(expected.delete(key) && stat(file).isFile() &&
          hash(readFileSync(file)) === pin.files[key], 'Unexpected or modified file ' + key);
      }
    }
  }
  visit(dir, '');
  check(!expected.size, 'Missing installed files');
}

function state(root) {
  const file = join(root, 'active.json');
  if (!stat(file)) return { active: null, previous: null };
  check(stat(file).isFile(), 'Invalid pointer');
  const value = read(file);
  const active = select(value.active);
  const previous = value.previous === null ? null : select(value.previous);
  check(JSON.stringify({ active, previous }) === JSON.stringify(value), 'Changed pin');
  verify(folder(root, active), active);
  return { active, previous };
}

function plan(root, request, source) {
  const current = state(root);
  const target = select(read(request));
  const bundle = read(source);
  check(bundle.version === target.version && bundle.revision === target.revision, 'Wrong source');
  const all = releases[target.version].files;
  check(Object.keys(bundle.files).length === Object.keys(all).length, 'Unexpected bundle contents');
  for (const [name, digest] of Object.entries(all)) {
    check(typeof bundle.files[name] === 'string' && hash(bundle.files[name]) === digest,
      'Bad digest ' + name);
  }
  if (stat(folder(root, target))) verify(folder(root, target), target);
  const before = current.active?.files ?? {};
  const changes = {};
  for (const name of new Set([...Object.keys(before), ...Object.keys(target.files)])) {
    if (before[name] !== target.files[name]) {
      changes[name] = !before[name] ? 'add' : !target.files[name] ? 'remove from active' : 'replace';
    }
  }
  const compatibility = {
    seedFormat: 1, runtime: current.active ? 'unchanged' : 'Node 22 or 24, Linux or Windows',
    profileChanged: Boolean(current.active && current.active.profile !== target.profile)
  };
  const preview = { root, ...current, target, changes, compatibility, node: process.version, platform: process.platform };
  return { preview, token: hash(JSON.stringify(preview)), bundle };
}

function activate(root, current, target) {
  verify(folder(root, target), target);
  check(JSON.stringify(state(root)) === JSON.stringify(current), 'State changed');
  const temp = join(root, '.pin-' + randomUUID());
  writeFileSync(temp, JSON.stringify({ active: target, previous: current.active }), { flag: 'wx' });
  renameSync(temp, join(root, 'active.json'));
}

function run([command, directory, request, source, token, ...extra]) {
  check(['22', '24'].includes(process.versions.node.split('.')[0]) &&
    ['linux', 'win32'].includes(process.platform), 'Unsupported runtime');
  if (command === 'export' && request && !source) return exportRelease(directory, request);
  check(stat(directory)?.isDirectory() && realpathSync(directory) === resolve(directory),
    'Use an existing canonical directory');
  const root = resolve(directory);
  if (['status', 'rollback'].includes(command) && !request) {
    const current = state(root);
    if (command === 'rollback') {
      check(current.previous, 'No previous pin');
      activate(root, current, current.previous);
    }
    const { active } = state(root);
    check(active, 'No installation');
    return { ...active, entry: join(folder(root, active), 'replay.mjs') };
  }
  check(!extra.length && source && ((command === 'preview' && !token) ||
    (command === 'apply' && token)), 'Expected preview or apply with preview token');
  const { preview, token: expected, bundle } = plan(root, request, source);
  if (command === 'preview') return { ...preview, token: expected };
  check(token === expected, 'Preview expired');
  const { active, previous, target } = preview;
  if (JSON.stringify(active) === JSON.stringify(target)) return 'unchanged';
  const dest = folder(root, target);
  if (!stat(dest)) {
    const stage = mkdtempSync(join(root, '.stage-'));
    if (target.profile === 'workshop') mkdirSync(join(stage, 'example'));
    for (const name of Object.keys(target.files)) {
      writeFileSync(join(stage, name), bundle.files[name], { flag: 'wx' });
    }
    verify(stage, target);
    renameSync(stage, dest);
  }
  activate(root, { active, previous }, target);
  return 'installed';
}

try {
  const result = run(process.argv.slice(2));
  if (result) console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
