import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { containedFile } from './resolve.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function check(condition, message) {
  if (!condition) throw new Error(message);
}
function index(records, label) {
  check(Array.isArray(records), 'Missing ' + label);
  const items = new Map();
  for (const record of records) {
    check(typeof record?.id === 'string' && record.id.trim() && !items.has(record.id), 'Invalid or duplicate ' + label);
    items.set(record.id, record);
  }
  return items;
}

async function capture(parent, pin) {
  check(/^[0-9a-f]{64}$/.test(pin?.seedSha256), 'Expected pinned seed');
  const file = await containedFile(parent, pin.seed);
  const bytes = await readFile(file);
  check(hash(bytes) === pin.seedSha256, 'Seed digest mismatch');
  const seed = JSON.parse(bytes);
  check(seed.format === 1 && typeof seed.version === 'string' && seed.version, 'Invalid capture');
  const sources = index(seed.sources, 'sources');
  const claims = index(seed.claims, 'claims');
  for (const claim of claims.values()) {
    check(Array.isArray(claim.sources) && claim.sources.length && claim.sources.every(id => sources.has(id)), 'Invalid claim evidence');
  }
  return { root: path.dirname(file), version: seed.version, sources, claims };
}

async function evidence(pack, id, url, includeExcerpt = false) {
  const s = pack.sources.get(id);
  if (!s || s.coverage === 'unavailable') return null;
  if (s.url !== url || !['partial', 'complete'].includes(s.coverage) ||
      typeof s.revision !== 'string' || !s.revision || !/^[0-9a-f]{64}$/.test(s.sha256)) return null;
  let bytes;
  try {
    bytes = await readFile(await containedFile(pack.root, s.file));
    if (hash(bytes) !== s.sha256) return null;
  } catch {
    return null;
  }
  return { revision: s.revision, sha256: s.sha256, coverage: s.coverage, url,
    ...(includeExcerpt ? { excerpt: bytes.toString('utf8') } : {}) };
}

export async function refresh(configFile, workId, selection) {
  const config = JSON.parse(await readFile(configFile));
  check(config.format === 1 && /^[A-Z][A-Z0-9]*-[A-Z][A-Z0-9]*-\d{3,}$/.test(workId), 'Expected exact work ID');
  const item = index(config.workItems, 'work items').get(workId);
  check(item, 'Unconfigured work ID');
  const parent = await realpath(path.dirname(configFile));
  const rules = index(item.sources, 'configured sources');
  if (selection) {
    check(['baseline', 'candidate'].includes(selection.capture), 'Unknown capture');
    const rule = rules.get(selection.source);
    check(rule?.access === 'read', 'Evidence unavailable');
    check(new URL(rule.url).protocol === 'https:', 'Expected authorised HTTPS locator');
    check(/^[0-9a-f]{64}$/.test(selection.seedSha256),
      'Expected a pinned reference. Supply the seedSha256 for this capture from the original report, or run a new comparison.');
    const pin = item[selection.capture];
    check(pin?.seedSha256 === selection.seedSha256,
      'Stale reference: the active comparison names a different capture. Request the historical capture under current permissions.');
    const baseline = await capture(parent, item.baseline);
    check(baseline.sources.has(rule.id), 'Evidence unavailable');
    const pack = selection.capture === 'baseline' ? baseline : await capture(parent, pin);
    const source = await evidence(pack, rule.id, rule.url, true);
    check(source, 'Evidence unavailable');
    return { workId, capture: selection.capture, seedSha256: pin.seedSha256, id: rule.id, ...source };
  }
  const baseline = await capture(parent, item.baseline);
  const candidate = await capture(parent, item.candidate);
  const results = [];
  for (const [id, rule] of rules) {
    check(baseline.sources.has(id), 'Undeclared baseline source');
    check(['read', 'revoked', 'unavailable', 'conflicting'].includes(rule.access), 'Invalid access or evidence state');
    const claims = [...new Set([baseline, candidate].flatMap(pack =>
      [...pack.claims.values()].filter(claim => claim.sources.includes(id)).map(claim => claim.id)))];
    if (rule.access !== 'read') {
      results.push({ id, claims, state: 'unresolved', reason: rule.access });
      continue;
    }
    check(new URL(rule.url).protocol === 'https:', 'Expected authorised HTTPS locator');
    const before = await evidence(baseline, id, rule.url);
    const after = await evidence(candidate, id, rule.url);
    if (before) before.reference = { capture: 'baseline', source: id, seedSha256: item.baseline.seedSha256 };
    if (after) after.reference = { capture: 'candidate', source: id, seedSha256: item.candidate.seedSha256 };
    let state = 'unresolved';
    let reason = 'Missing, inaccessible or unverifiable capture';
    if (before && after) {
      if (before.sha256 !== after.sha256) {
        state = 'potentially-stale';
        reason = 'Captured bytes changed. Reassess dependent claims.';
        if (before.coverage === 'partial' || after.coverage === 'partial') reason += ' Coverage is partial.';
      } else if (before.coverage !== 'complete' || after.coverage !== 'complete') {
        reason = 'Partial coverage';
      } else {
        state = 'matching-bytes';
        reason = 'Capture bytes match. This comparison covers only this source.';
      }
    }
    results.push({ id, claims, state, reason, before, after });
  }
  check(results.length, 'Empty comparison scope');
  const dependencies = new Map();
  for (const result of results) {
    for (const id of result.claims) {
      if (!dependencies.has(id)) dependencies.set(id, []);
      dependencies.get(id).push({ source: result.id, state: result.state });
    }
  }
  const compared = new Set(results.map(source => source.id));
  const claims = Array.from(dependencies, ([id, evidence]) => {
    const declared = new Set([baseline, candidate].flatMap(pack => pack.claims.get(id)?.sources ?? []));
    const unchecked = [...declared].filter(source => !compared.has(source));
    const requiresReview = evidence.some(source => source.state !== 'matching-bytes');
    const assessment = requiresReview ? 'review-required' : unchecked.length ? 'incomplete' : 'compared-bytes-match';
    return { id, evidence, unchecked, assessment };
  });
  return { workId, claims, baseline: { version: baseline.version, seedSha256: item.baseline.seedSha256 },
    candidate: { version: candidate.version, seedSha256: item.candidate.seedSha256 }, sources: results,
    notice: 'Capture comparison only. Reassess flagged claims against authoritative evidence before changing any decision.' };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [configFile, workId, captureName, source, seedSha256] = process.argv.slice(2);
    check([4, 6, 7].includes(process.argv.length),
      'Usage: node refresh.mjs <private-comparison.json> <work-id> [baseline|candidate <source-id> <seedSha256>]');
    const selection = captureName === undefined ? undefined : { capture: captureName, source, seedSha256 };
    console.log(JSON.stringify(await refresh(configFile, workId, selection), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
