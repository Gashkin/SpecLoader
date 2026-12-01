export function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

function requiredText(value, label) {
  requireThat(typeof value === 'string' && value.trim().length > 0, 'Missing ' + label);
}

function records(items, label) {
  requireThat(Array.isArray(items) && items.length, 'Expected nonempty ' + label);
  const result = new Map();
  for (const item of items) {
    requireThat(item && typeof item.id === 'string' && /^[a-z][a-z0-9-]*$/.test(item.id),
      'Invalid ID in ' + label);
    requireThat(!result.has(item.id), 'Duplicate ID ' + item.id);
    result.set(item.id, item);
  }
  return result;
}

function checkSuccessors(claim, claims) {
  const seen = new Set();
  let current = claim;
  while (current.state === 'superseded') {
    requireThat(!seen.has(current.id), 'Cyclic supersession at ' + current.id);
    seen.add(current.id);
    current = claims.get(current.supersededBy);
    requireThat(current, 'Missing superseding claim');
  }
  requireThat(current.state === 'decision', 'Supersession must reach a decision');
}

// Validate the declared release independently of the files currently available to a reader.
export function validateSeed(seed) {
  requireThat(seed.format === 1, 'Unsupported seed format');
  for (const key of ['title', 'version', 'captured', 'reviewedBy', 'reviewedOn']) {
    requiredText(seed[key], key);
  }
  const sources = records(seed.sources, 'sources');
  const claims = records(seed.claims, 'claims');
  for (const source of sources.values()) {
    for (const key of ['locator', 'revision', 'url']) requiredText(source[key], key);
    requireThat(['complete', 'partial', 'unavailable'].includes(source.coverage), 'Invalid coverage');
    requireThat(/^https?:$/.test(new URL(source.url).protocol), 'Invalid source URL');
    if (source.coverage === 'unavailable') {
      requireThat(source.file === undefined && source.sha256 === undefined, 'Unavailable capture declares bytes');
    } else {
      requiredText(source.file, 'capture file');
      requireThat(typeof source.sha256 === 'string' && /^[a-f0-9]{64}$/.test(source.sha256),
        'Invalid capture digest for ' + source.id);
    }
    if (source.coverage !== 'complete') requiredText(source.limitation, 'coverage limitation');
  }
  for (const claim of claims.values()) {
    requiredText(claim.text, 'claim text');
    requireThat(['decision', 'proposal', 'observed', 'unknown', 'superseded', 'inference'].includes(claim.state),
      'Invalid claim state');
    requireThat(Array.isArray(claim.sources) && claim.sources.length, 'Claim lacks evidence');
    const refs = claim.sources.map(id => {
      requireThat(sources.has(id), 'Unknown source ' + id);
      return sources.get(id);
    });
    if (refs.some(ref => ref.coverage !== 'complete')) requiredText(claim.qualification, 'claim qualification');
    if (refs.every(ref => ref.coverage === 'unavailable')) requireThat(claim.state === 'unknown', 'Missing evidence');
    if (claim.state === 'superseded') {
      checkSuccessors(claim, claims);
    } else {
      requireThat(claim.supersededBy === undefined, 'Unexpected supersession');
    }
  }
  return { sources, claims };
}
