import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const digest = value => createHash('sha256').update(value).digest('hex');
const fail = message => { throw new Error(message); };
const required = (value, label) => {
  if (typeof value !== 'string' || !value.trim()) fail('Invalid ' + label);
  return value;
};
const sha = (value, label) => {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) fail('Invalid ' + label);
  return value;
};
const confined = (root, candidate) => {
  const relative = path.relative(root, candidate);
  if (relative === '' || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) fail('Path escapes pack');
};
export async function containedFile(root, relative) {
  required(relative, 'relative source path');
  if (path.isAbsolute(relative)) fail('Absolute source path');
  const actual = await realpath(path.resolve(root, relative));
  confined(root, actual);
  if (!(await stat(actual)).isFile()) fail('Not a regular source file');
  return actual;
}
const parse = bytes => JSON.parse(bytes.toString('utf8'));
const exactId = value => typeof value === 'string' && /^[A-Z][A-Z0-9]*-[A-Z][A-Z0-9]*-\d{3,}$/.test(value);

export async function resolve({ configFile, workId, packDirectory, archiveFile, sourceId }) {
  if (!exactId(workId)) fail('Expected exact work ID, e.g. SL-T-004');
  const config = parse(await readFile(configFile));
  if (config.format !== 1 || !Array.isArray(config.workItems)) fail('Invalid lookup configuration');
  const ids = new Set();
  for (const item of config.workItems) {
    if (!item || !exactId(item.id)) fail('Invalid configured work ID');
    if (ids.has(item.id)) fail('Duplicate configured work ID: ' + item.id);
    ids.add(item.id);
  }
  const item = config.workItems.find(entry => entry.id === workId);
  if (!item) fail('Unconfigured work ID: ' + workId);
  required(item.storyUrl, 'canonical story URL');
  if (new URL(item.storyUrl).protocol !== 'https:') fail('Story URL must be HTTPS');
  required(item.bundleRef, 'authorised bundle reference');
  required(item.version, 'pack version');
  sha(item.archiveSha256, 'archive digest');
  if (!archiveFile || !packDirectory) fail('Verified archive and extracted pack are required');
  if (digest(await readFile(archiveFile)) !== item.archiveSha256) fail('Archive digest mismatch');
  const root = await realpath(packDirectory);
  if (!(await stat(root)).isDirectory()) fail('Pack is not a directory');
  const seedBytes = await readFile(await containedFile(root, 'seed.json'));
  if (item.seedSha256 && digest(seedBytes) !== sha(item.seedSha256, 'seed digest')) fail('Seed digest mismatch');
  const seed = parse(seedBytes);
  if (seed.format !== 1 || seed.version !== item.version) fail('Pack version or format mismatch');
  if (!Array.isArray(seed.sources) || !Array.isArray(seed.claims)) fail('Invalid pack contents');
  const briefing = await readFile(await containedFile(root, 'briefing.md'));
  if (item.briefingSha256 && digest(briefing) !== sha(item.briefingSha256, 'briefing digest')) fail('Briefing digest mismatch');
  const sources = new Map();
  for (const s of seed.sources) {
    if (!s || typeof s.id !== 'string' || sources.has(s.id)) fail('Invalid or duplicate source ID');
    if (!['complete', 'partial', 'unavailable'].includes(s.coverage)) fail('Invalid coverage: ' + s.id);
    if (s.coverage !== 'unavailable') {
      sha(s.sha256, 'digest for ' + s.id);
      const bytes = await readFile(await containedFile(root, s.file));
      if (digest(bytes) !== s.sha256) fail('Source digest mismatch: ' + s.id);
    } else if (s.file !== undefined || s.sha256 !== undefined) fail('Unavailable source has bytes: ' + s.id);
    if (s.coverage !== 'complete') required(s.limitation, 'limitation for ' + s.id);
    sources.set(s.id, s);
  }
  const claims = new Map();
  for (const c of seed.claims) {
    if (!c || typeof c.id !== 'string' || claims.has(c.id)) fail('Invalid or duplicate claim ID');
    if (!Array.isArray(c.sources) || !c.sources.length) fail('Claim has no sources: ' + c.id);
    for (const sid of c.sources) if (!sources.has(sid)) fail('Claim refers to missing source: ' + sid);
    if (c.sources.some(sid => sources.get(sid).coverage !== 'complete')) required(c.qualification, 'qualification for ' + c.id);
    claims.set(c.id, c);
  }
  if (sourceId && !sources.has(sourceId)) fail('Unknown source ID: ' + sourceId);
  const selected = sourceId ? sources.get(sourceId) : undefined;
  const excerpt = selected?.coverage === 'unavailable' ? null : selected ?
    (await readFile(await containedFile(root, selected.file), 'utf8')) : undefined;
  return {
    workId, storyUrl: item.storyUrl, version: seed.version, captured: seed.captured,
    bundleRef: item.bundleRef, verifiedArchiveSha256: item.archiveSha256,
    briefing: briefing.toString('utf8'),
    ...(selected ? { evidence: { id: selected.id, locator: selected.locator, revision: selected.revision,
      coverage: selected.coverage, limitation: selected.limitation ?? null, canonicalUrl: selected.url,
      excerpt } } : {}),
    notice: 'Derived, capture-dated evidence. Not an approval, current-source verification, or authority to execute.'
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length % 2 !== 0) fail('Expected flag/value pairs');
    const options = {};
    for (let i = 0; i < args.length; i += 2) {
      if (!['--config', '--id', '--pack', '--archive', '--source'].includes(args[i]) || options[args[i]]) fail('Unknown or repeated flag');
      options[args[i]] = args[i + 1];
    }
    if (!options['--config'] || !options['--id'] || !options['--pack'] || !options['--archive']) fail('Usage: node resolve.mjs --config lookup.json --id SL-T-004 --pack <extracted-dir> --archive <release.zip> [--source source-id]');
    console.log(JSON.stringify(await resolve({ configFile: options['--config'], workId: options['--id'], packDirectory: options['--pack'], archiveFile: options['--archive'], sourceId: options['--source'] }), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
