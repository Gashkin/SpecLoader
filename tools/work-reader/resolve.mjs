import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSeed } from '../knowledge-pack/validate-seed.mjs';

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
async function containedFile(root, relative) {
  required(relative, 'relative source path');
  if (path.isAbsolute(relative)) fail('Absolute source path');
  const candidate = path.resolve(root, relative);
  confined(root, candidate);
  const actual = await realpath(candidate);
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
  if (!item.seedSha256 || !item.briefingSha256) {
    fail('Incomplete release pins: the curator must pin seed.json and briefing.md from the verified release archive');
  }
  sha(item.seedSha256, 'seed digest');
  sha(item.briefingSha256, 'briefing digest');
  if (!archiveFile || !packDirectory) fail('Verified archive and extracted pack are required');
  if (digest(await readFile(archiveFile)) !== item.archiveSha256) fail('Archive digest mismatch');
  const root = await realpath(packDirectory);
  if (!(await stat(root)).isDirectory()) fail('Pack is not a directory');
  const seedBytes = await readFile(await containedFile(root, 'seed.json'));
  if (digest(seedBytes) !== item.seedSha256) fail('Seed digest mismatch');
  const seed = parse(seedBytes);
  if (seed.format !== 1 || seed.version !== item.version) fail('Pack version or format mismatch');
  const { sources } = validateSeed(seed);
  const briefing = await readFile(await containedFile(root, 'briefing.md'));
  if (digest(briefing) !== item.briefingSha256) fail('Briefing digest mismatch');
  if (sourceId && !sources.has(sourceId)) fail('Unknown source ID: ' + sourceId);
  const selected = sources.get(sourceId);
  let excerpt = null;
  for (const source of sources.values()) {
    if (source.coverage === 'unavailable') continue;
    let bytes;
    try {
      bytes = await readFile(await containedFile(root, source.file));
    } catch (error) {
      if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) {
        fail('Declared excerpt missing or unreadable: ' + source.id + '. Check current access and extract the verified release again.');
      }
      throw error;
    }
    if (digest(bytes) !== source.sha256) fail('Source digest mismatch: ' + source.id);
    if (source === selected) excerpt = bytes.toString('utf8');
  }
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
