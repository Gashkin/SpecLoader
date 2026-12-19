import { createHash, randomUUID } from 'node:crypto';
import { readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { requireThat, requiredText, validateEvidence } from './evidence.mjs';

function inside(root, filename) {
  const relative = path.relative(root, filename);
  return relative !== '' && !path.isAbsolute(relative) && relative !== '..' &&
    !relative.startsWith('..' + path.sep);
}

function encodeParentheses(value) {
  return value.replace(/[()]/g, char => '%' + char.charCodeAt(0).toString(16));
}

async function render(seedFile, outputFile) {
  const seedPath = await realpath(seedFile);
  const root = path.dirname(seedPath);
  const output = path.join(await realpath(path.dirname(outputFile)), path.basename(outputFile));
  const inputs = new Set([seedPath]);
  const seed = JSON.parse(await readFile(seedPath, 'utf8'));
  requireThat(seed.format === 1, 'Unsupported seed format');
  for (const key of ['title', 'version', 'reviewedBy', 'reviewedOn']) {
    requiredText(seed[key], key);
  }
  const { sources, claims } = validateEvidence(seed);
  const evidence = [];
  for (const source of sources.values()) {
    let link = '';
    if (source.coverage !== 'unavailable') {
      requiredText(source.file, 'capture file');
      requireThat(!path.isAbsolute(source.file), 'Expected relative capture path');
      const location = await realpath(path.resolve(root, source.file));
      requireThat(inside(root, location), 'Capture outside pack');
      const bytes = await readFile(location);
      requireThat(createHash('sha256').update(bytes).digest('hex') === source.sha256,
        'Capture digest mismatch for ' + source.id);
      inputs.add(location);
      const relative = path.relative(path.dirname(output), location).split(path.sep);
      link = ' · [captured excerpt](' + relative.map(part => encodeParentheses(encodeURIComponent(part))).join('/') + ')';
    }
    const label = source.locator.replace(/[\\\[\]]/g, '\\$&');
    const destination = encodeParentheses(new URL(source.url).href);
    evidence.push('- **' + source.id + '** · [' + label + '](' + destination + ')' + link +
      ' · ' + source.revision + ' · ' + source.coverage + (source.limitation ? ' · ' + source.limitation : ''));
  }

  const lines = ['# ' + seed.title, '', 'Derived briefing · ' + seed.version + ' · captured ' +
    seed.captured, '', 'Seed reviewed by ' + seed.reviewedBy + ' on ' + seed.reviewedOn + '.', ''];
  for (const claim of claims.values()) {
    lines.push('- **' + claim.id + ' (' + claim.state + ')** ' + claim.text +
      (claim.qualification ? ' ' + claim.qualification : '') +
      (claim.supersededBy ? ' Superseded by ' + claim.supersededBy + '.' : '') +
      ' [' + claim.sources.join(', ') + ']');
  }
  lines.push('', '## Evidence', '', ...evidence, '');
  requireThat(inside(root, output) && !inputs.has(output), 'Output must be separate from inputs inside pack');
  // Rename replaces a destination symlink itself. Reject aliases to protected inputs too.
  let existing;
  try { existing = await realpath(output); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  requireThat(!inputs.has(existing), 'Output aliases an input');
  const temp = output + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, lines.join('\n'), { flag: 'wx', mode: 0o600 });
    await rename(temp, output);
  } finally {
    await rm(temp, { force: true });
  }
}

try {
  const [seedFlag, seed, outFlag, out, ...rest] = process.argv.slice(2);
  requireThat(seedFlag === '--seed' && seed && outFlag === '--out' && out && !rest.length,
    'Usage: node replay.mjs --seed <seed.json> --out <briefing.md>');
  await render(seed, out);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
