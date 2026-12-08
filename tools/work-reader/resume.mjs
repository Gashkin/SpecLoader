const roles = ['question', 'answer', 'open', 'next'];
const claimFields = ['role', 'authority', 'locator', 'field', 'kind', 'revision', 'capturedAt', 'value', 'limitation'];
const boundary = 'Briefing only. Execution needs separate authorisation. Ger decides acceptance and merge.';
// The Work coordinator's V8 runtime has neither Buffer nor TextEncoder.
function bytes(value) {
  let total = 0;
  for (const char of value) {
    const cp = char.codePointAt(0);
    if (cp <= 0x7f) total++;
    else if (cp <= 0x7ff) total += 2;
    else if (cp <= 0xffff) total += 3;
    else total += 4;
  }
  return total;
}
const jsonBytes = value => bytes(JSON.stringify(value));
async function nodeSha256(value) {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function onlyFields(value, fields) {
  return record(value) && Object.keys(value).every(key => fields.includes(key));
}
function label(value, limit) {
  return typeof value === 'string' && value.trim().length > 0 && bytes(value) <= limit;
}
function exactId(value) {
  return typeof value === 'string' && /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/.test(value) && bytes(value) <= 64;
}
function timestamp(value) {
  return label(value, 40) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value));
}
function capturedClaim(claim) {
  if (!onlyFields(claim, claimFields) || !roles.includes(claim.role)
    || !label(claim.authority, 128) || !label(claim.locator, 512) || !label(claim.field, 160)
    || !['mutable', 'pinned'].includes(claim.kind) || !label(claim.revision, 256)
    || !timestamp(claim.capturedAt) || !label(claim.value, 2048)
    || (claim.limitation !== undefined && !label(claim.limitation, 384))) {
    throw new Error('Invalid scoped checkpoint claim.');
  }
  // Serialize just named evidence fields in a stable order.
  return Object.fromEntries(claimFields.filter(key => claim[key] !== undefined).map(key => [key, claim[key]]));
}

/** Build the compact record to persist using the coordinator's verified private destination. */
export function createCheckpoint(input) {
  if (!onlyFields(input, ['workId', 'claims']) || !exactId(input.workId)
    || !Array.isArray(input.claims) || input.claims.length > 24) {
    throw new Error('Invalid exact-ID checkpoint.');
  }
  const claims = Array.from(input.claims, capturedClaim);
  if (!['question', 'answer', 'next'].every(role => claims.some(claim => claim.role === role))) {
    throw new Error('A checkpoint needs a question, supported answer and next action.');
  }
  const checkpoint = { format: 1, workId: input.workId, claims };
  if (jsonBytes(checkpoint) > 16384) throw new Error('Checkpoint exceeds the compact capture limit.');
  return checkpoint;
}

function readPointer(workId, claim) {
  const { authority, locator, field, kind, revision } = claim;
  return { workId, authority, locator, field, kind, ...(kind === 'pinned' && { revision }) };
}

async function supportedRow(claim, pointer, receipt, sha256) {
  if (!record(receipt) || receipt.access !== 'allowed'
    || !Object.entries(pointer).every(([key, value]) => receipt[key] === value)
    || !label(receipt.revision, 256) || !timestamp(receipt.capturedAt)
    || (receipt.limitation !== undefined && !label(receipt.limitation, 384))
    || (receipt.additionalLimitation !== undefined && !label(receipt.additionalLimitation, 384))
    || (receipt.derivedBy !== undefined && !label(receipt.derivedBy, 256))
    || (receipt.permitsNext !== undefined && typeof receipt.permitsNext !== 'boolean')) return null;
  // A verified value alone cannot lift a saved material qualification or authorise its disclosure.
  if (claim.limitation !== undefined && receipt.limitation !== claim.limitation) return null;

  let value = receipt.value;
  let reused = false;
  if (claim.kind === 'pinned') {
    // A current, independently verified field digest permits reusing exactly those bytes.
    // The whole release's identity alone does not establish a field's coverage.
    if (value !== undefined && value !== claim.value) return null;
    if (receipt.valueSha256 !== undefined) {
      if (typeof receipt.valueSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(receipt.valueSha256)) return null;
      try {
        if (await sha256(claim.value) !== receipt.valueSha256) return null;
      } catch {
        return null;
      }
    }
    if (value === undefined) {
      if (receipt.valueSha256 === undefined) return null;
      value = claim.value;
      reused = true;
    }
  }
  if (!label(value, 8192)) return null;
  const row = {
    role: claim.role, value, authority: pointer.authority, locator: pointer.locator, field: pointer.field,
    kind: pointer.kind, revision: receipt.revision, capturedAt: receipt.capturedAt,
    ...(claim.kind === 'mutable' && (value !== claim.value || receipt.revision !== claim.revision) && { changedSinceCheckpoint: true }),
    ...(receipt.limitation !== undefined && { limitation: receipt.limitation }),
    ...(receipt.additionalLimitation !== undefined && { additionalLimitation: receipt.additionalLimitation }),
    ...(receipt.derivedBy !== undefined && { derivedBy: receipt.derivedBy }),
  };
  return { role: claim.role, field: claim.field, line: JSON.stringify(row), reused, permitsNext: receipt.permitsNext !== false };
}

function boundedNotice(message, allowance) {
  // For sub-minimal budgets the caller receives an empty projection and an out-of-band status.
  return [message, 'Partial. Verify one field. No execution authority.', 'Partial. No authority.', ''].find(
    candidate => bytes(candidate) <= allowance);
}
function projection(workId, rows, blocker, allowance) {
  const report = (state, lines, nextRead) =>
    [state + ' ' + workId, boundary, ...lines.map(item => item.line), nextRead].filter(Boolean).join('\n');
  if (!blocker) {
    const complete = report('Complete', rows);
    if (bytes(complete) <= allowance) return { status: 'complete', text: complete };
  }

  // Withhold the proposed action until all its material supporting evidence fits.
  const selected = rows.filter(row => row.role !== 'next');
  const omitted = rows.filter(row => row.role === 'next');
  for (;;) {
    const prerequisites = omitted.filter(row => row.role !== 'next');
    const candidates = prerequisites.length ? prerequisites : omitted;
    const smallest = candidates.reduce((best, row) => !best || bytes(row.line) < bytes(best.line) ? row : best, null);
    const hint = blocker || 'Request only checkpoint claim ' + smallest.number
      + ' (' + JSON.stringify(smallest.field) + ') with enough room for its provenance.';
    const text = report('Partial', selected, hint);
    if (bytes(text) <= allowance) return { status: 'partial', text };
    if (selected.length === 0) {
      const compact = blocker ? 'Partial. ' + blocker
        : 'Partial. Read checkpoint claim ' + smallest.number + '. No execution authority.';
      return { status: 'partial', text: boundedNotice(compact, allowance) };
    }
    // Dropping the largest row first retains the most complete, attributed fields.
    let largest = 0;
    for (let i = 1; i < selected.length; i++) {
      if (bytes(selected[i].line) > bytes(selected[largest].line)) largest = i;
    }
    omitted.push(...selected.splice(largest, 1));
  }
}

/**
 * The trusted host handles private lookup and connector identity/permission checks.
 * findCheckpoints exhausts the exact lookup and returns at most enough matches to establish ambiguity.
 * readClaim checks current disclosure permission and source/task binding independently of the checkpoint.
 * Only text belongs in conversational context. Metrics measure local selections, not wire traffic or billing.
 */
export async function resumeWork({ workId, allowanceBytes, claimNumber, findCheckpoints, readClaim, sha256 = nodeSha256 }) {
  if (!Number.isSafeInteger(allowanceBytes) || allowanceBytes < 0) throw new Error('Invalid UTF-8 output allowance.');
  const metrics = {
    checkpointReads: 0, checkpointBytes: 0, sourceReads: 0, sourceBytes: 0,
    duplicatesAvoided: 0, repeatReads: 0, pinnedReuses: 0, selectedBytes: 0, outputBytes: 0,
  };
  function finish(status, text) {
    metrics.selectedBytes = metrics.checkpointBytes + metrics.sourceBytes;
    metrics.outputBytes = bytes(text);
    return { status, text, metrics };
  }
  function stop(message) {
    return finish('blocked', boundedNotice(message + ' ' + boundary, allowanceBytes));
  }
  if (!exactId(workId)) return stop('Supply one exact work ID.');
  if (claimNumber !== undefined && (!Number.isSafeInteger(claimNumber) || claimNumber < 1 || claimNumber > 24)) {
    return stop('Supply a valid checkpoint claim number.');
  }
  // Even the shortest valid evidence row plus its required authority boundary exceeds this floor.
  const minimum = 'Partial. Allow room for one verified field. No execution authority.';
  if (allowanceBytes < bytes(boundary) + bytes('Partial ' + workId) + 2) {
    return finish('partial', boundedNotice(minimum, allowanceBytes));
  }
  let checkpoint;
  try {
    metrics.checkpointReads++;
    const matches = await findCheckpoints(workId);
    if (!Array.isArray(matches) || matches.length !== 1 || matches[0]?.private !== true) {
      return stop('A unique private checkpoint is unavailable. Recheck the exact-ID setup.');
    }
    const candidate = matches[0].checkpoint;
    if (!onlyFields(candidate, ['format', 'workId', 'claims']) || candidate.format !== 1 || candidate.workId !== workId) {
      return stop('Checkpoint identity is unverified. Recheck the exact-ID setup.');
    }
    checkpoint = createCheckpoint({ workId, claims: candidate.claims });
    metrics.checkpointBytes = jsonBytes(checkpoint);
  } catch {
    return stop('The private checkpoint could not be verified. Recheck the exact-ID setup.');
  }
  if (claimNumber && !checkpoint.claims[claimNumber - 1]) return stop('The checkpoint does not contain that claim number.');
  if (claimNumber && checkpoint.claims[claimNumber - 1].role === 'next') {
    return stop('A proposed action requires the full evidence check. Resume the entire checkpoint.');
  }

  const reads = new Map();
  const rows = [];
  let blocker;
  for (const [index, claim] of checkpoint.claims.entries()) {
    if (claimNumber && index + 1 !== claimNumber) continue;
    const pointer = readPointer(workId, claim);
    const key = JSON.stringify(pointer);
    if (!reads.has(key)) {
      metrics.sourceReads++;
      let receipt = null;
      try {
        receipt = await readClaim({ ...pointer });
        // Count only the explicit response fields selected by the adapter. Free-form provider errors stay private.
        const fields = ['access', ...Object.keys(pointer), 'revision', 'capturedAt', 'value', 'valueSha256', 'limitation', 'additionalLimitation', 'derivedBy', 'permitsNext'];
        if (record(receipt) && receipt.access === 'allowed') {
          receipt = Object.fromEntries([...new Set(fields)].filter(name => Object.hasOwn(receipt, name))
            .map(name => [name, receipt[name]]));
          metrics.sourceBytes += jsonBytes(receipt);
        } else {
          receipt = null;
        }
      } catch {
        receipt = null;
      }
      reads.set(key, receipt);
    } else metrics.duplicatesAvoided++;

    const row = await supportedRow(claim, pointer, reads.get(key), sha256);
    if (!row) {
      blocker ??= 'Recheck permission, source identity and coverage for checkpoint claim ' + (index + 1) + '.';
    } else {
      if (row.reused) metrics.pinnedReuses++;
      rows.push({ ...row, number: index + 1 });
      if (!row.permitsNext) blocker ??= 'Check the outcome of checkpoint claim ' + (index + 1) + ' before proceeding.';
    }
  }
  if (claimNumber && !blocker) {
    const report = 'Partial ' + workId + ' claim ' + claimNumber + '\n' + boundary + '\n' + rows[0].line;
    return finish('partial', bytes(report) <= allowanceBytes ? report
      : boundedNotice('Partial. Allow more room for checkpoint claim ' + claimNumber + '.', allowanceBytes));
  }
  const result = projection(workId, rows, blocker, allowanceBytes);
  return finish(result.status, result.text);
}
