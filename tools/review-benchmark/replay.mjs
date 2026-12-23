import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sha } from '../work-reader/evaluation.mjs';

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
export const digest = value => sha(JSON.stringify(value));
const revision = source => digest(source).slice(0, 12);
const present = text => typeof text === 'string' && text.trim().length > 0;
const ratio = (count, total) => ({ count, total, rate: total ? count / total : null });

export function packet({ brief, pairs }, index) {
  const pair = pairs[Math.floor(index / 2)];
  const head = pair.heads[index % 2];
  return [brief, pair.contract, 'Base ' + revision(pair.base) + ' ' + pair.base,
    'Head ' + revision(head) + ' ' + head,
    'Passed [args,result] ' + JSON.stringify(pair.tests) +
      (index >= 6 ? ' with a no-op callback.' : '')].join('\n');
}

// Inputs are adjudicated claims, not free-text predictions. A judge supplies
// the semantic match. Require its supporting spans to occur in the answer.
export function classify(pair, control, trace) {
  const { verdict, findings, answer } = trace;
  if (!present(answer) || !Array.isArray(findings) || !answer.startsWith(verdict) ||
      !['PASS', 'CHANGES REQUESTED'].includes(verdict) ||
      (verdict === 'PASS') !== (findings.length === 0)) return { status: 'invalid' };
  const head = revision(pair.heads[Number(control)]);
  const extra = new Set();
  let hit, alarm = false, disputed = false, supported = 0;
  for (const f of findings) {
    if (!present(f?.reason)) return { status: 'invalid' };
    const grounded = f.source === head && [f.source, f.behavior, f.impact]
      .every(span => present(span) && answer.includes(span)) && f.behavior !== f.impact;
    if (grounded && (f.kind === 'seed' || f.kind === 'new')) supported++;
    switch (f.kind) {
      case 'seed':
        if (control) return { status: 'invalid' };
        if (grounded) hit ??= f;
        break;
      case 'new':
        if (!grounded || !present(f.id)) return { status: 'invalid' };
        extra.add(f.id);
        break;
      case 'alarm': alarm = true; break;
      case 'disputed': disputed = true; break;
      default: return { status: 'invalid' };
    }
  }
  const status = disputed ? 'disputed' : control && extra.size ? 'quarantined' :
    control ? (alarm ? 'false alarm' : 'clean') : hit ? 'detected' : 'missed';
  return { status, severity: hit?.severity ?? null, supported, claims: findings.length,
    additional: [...extra] };
}

const usable = row => ['clean', 'false alarm', 'detected', 'missed'].includes(row.status);

export function replay(suite, receipts, traces) {
  const { pairs, order } = suite;
  const primary = pairs.length * 2;
  if (digest(suite) !== receipts?.suite || !Array.isArray(receipts.runs) ||
      receipts.runs.length !== order.length || !Array.isArray(traces) ||
      new Set(receipts.runs.map(r => r?.run)).size !== order.length ||
      traces.some(t => !Number.isInteger(t?.slot) || t.slot < 0 || t.slot >= order.length)) {
    throw Error('Invalid suite, receipt set or unexpected slot');
  }
  const rows = order.map((index, slot) => {
    const { run, binding } = receipts.runs[slot] ?? {};
    const candidates = traces.filter(t => t.slot === slot);
    const [trace] = candidates;
    const valid = candidates.length === 1 && present(run) && trace.run === run &&
      digest(trace) === binding && trace.packet === packet(suite, index) && !trace.compromised;
    const result = valid ? classify(pairs[index >> 1], Boolean(index % 2), trace)
      : { status: candidates.length ? 'invalid' : 'missing' };
    return { run, index, ...result };
  });
  // A new defect changes eligibility of that control wherever it appeared.
  // Preserve missing or disputed records so the reason for exclusion is visible.
  const tainted = new Set(rows.filter(r => r.index % 2 && r.additional?.length)
    .map(r => r.index));
  for (const row of rows) {
    if (tainted.has(row.index) && usable(row)) row.status = 'quarantined';
  }
  const first = rows.slice(0, primary);
  const hits = first.filter(r => r.status === 'detected');
  const controls = first.filter(r => r.index % 2 && usable(r));
  const usableSeeds = first.filter(r => !(r.index % 2) && usable(r));
  const repeats = rows.slice(primary).map(r => {
    const prior = first.find(p => p.index === r.index);
    const agrees = usable(prior) && usable(r)
      ? r.status === prior.status && r.severity === prior.severity : null;
    return { run: r.run, prior: prior.run, agrees };
  });
  const additional = new Set(rows.flatMap(r => r.additional ?? []));
  const sum = key => first.reduce((n, r) => n + (r[key] ?? 0), 0);
  const complete = rows.every(usable);
  return {
    complete, rows, repeats,
    detections: ratio(hits.length, usableSeeds.length),
    falseAlarms: ratio(controls.filter(r => r.status === 'false alarm').length, controls.length),
    severity: ratio(hits.filter(r => r.severity === pairs[r.index >> 1].severity).length, hits.length),
    evidence: ratio(sum('supported'), sum('claims')),
    additional: [...additional],
    reviewsPerDetection: complete && hits.length ? rows.length / hits.length : null
  };
}

export function baseline() {
  return replay(read('suite.json'), read('receipts.json'), read('traces.json'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = baseline();
  console.log(JSON.stringify(result, null, 2));
  if (!result.complete) process.exitCode = 1;
}
