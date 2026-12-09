import { createHash, randomUUID } from 'node:crypto';
import { constants, linkSync, openSync, closeSync, writeFileSync, readFileSync, fsyncSync, unlinkSync, fstatSync, lstatSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const counts = ['reads', 'workers', 'retries', 'verifications', 'monitoringSteps'];
const tokens = ['inputTokens', 'cachedInputTokens', 'outputTokens'];
const units = [...counts, 'evidenceBytes', ...tokens, 'credits'];
const roles = ['parent', 'worker', 'reviewer', 'monitoring'];
const classes = ['status-lookup', 'refinement', 'bounded-implementation'];
const settingsKeys = ['model', 'effort', 'speed', 'billingUnit', 'rateDate'];
const profileDate = '2026-12-06';
const metrics = fn => Object.fromEntries(units.map(unit => [unit, fn(unit)]));

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}
function object(value, name) {
  requireThat(value !== null && typeof value === 'object' && !Array.isArray(value), name + ' must be an object');
  return value;
}
function keys(value, allowed, name) {
  for (const key of Object.keys(object(value, name))) {
    requireThat(allowed.includes(key), 'Unsupported ' + name + ' field: ' + key);
  }
  return value;
}
function label(value, name) {
  requireThat(typeof value === 'string' && value.trim().length > 0, name + ' requires text');
  return value;
}
function quantity(value, unit) {
  const valid = unit === 'credits' ? Number.isFinite(value) && value <= Number.MAX_SAFE_INTEGER : Number.isSafeInteger(value);
  requireThat(valid && value >= 0, unit + ' requires a finite nonnegative quantity (whole numbers for counts)');
  return value;
}
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
}
const canonical = value => JSON.stringify(stable(value));
export const digest = value => createHash('sha256').update(canonical(value)).digest('hex');

function scopeDrivers(value) {
  const entries = Object.entries(object(value, 'scope'));
  requireThat(entries.length > 0, 'Specify scope drivers so the run can be compared');
  for (const [key, driver] of entries) {
    requireThat(['boolean', 'string', 'number'].includes(typeof driver), 'Scope drivers must be scalar');
    if (typeof driver === 'number') requireThat(Number.isFinite(driver), 'Scope drivers must be finite');
    if (typeof driver === 'string') label(driver, 'scope.' + key);
    if (['sources', 'modules'].includes(key)) quantity(driver, key);
  }
  return stable(value);
}
function runSettings(value) {
  keys(value, settingsKeys, 'settings');
  for (const [key, setting] of Object.entries(value)) {
    if (setting === null) continue;
    label(setting, key);
    if (key === 'rateDate') {
      const date = new Date(setting);
      requireThat(/^\d{4}-\d{2}-\d{2}$/.test(setting) && Number.isFinite(+date) && date.toISOString().slice(0, 10) === setting, 'rateDate requires YYYY-MM-DD');
    }
  }
  return Object.fromEntries(settingsKeys.map(key => [key, value[key] ?? null]));
}

function scenario(typical, high = typical) { return { typical, high }; }
const review = () => scenario({ workers: 1, reads: 1, verifications: 1 }, { workers: 1, reads: 2, verifications: 2 });

function defaultAllocations(taskClass, scope) {
  const sources = scope.sources ?? 2;
  if (taskClass === 'status-lookup') return { parent: scenario({ reads: sources }, { reads: sources + 1, retries: 1 }) };
  if (taskClass === 'refinement') {
    return { parent: scenario({ reads: sources + 1, verifications: 1 }, { reads: sources + 3, retries: 1, verifications: 2 }) };
  }
  const modules = scope.modules ?? 1;
  return {
    parent: scenario({ reads: sources + modules, verifications: 1 }, { reads: sources + 2 * modules, retries: 1, verifications: 2 }),
    reviewer: review(),
    monitoring: scenario({ monitoringSteps: 1 }, { monitoringSteps: 2 }),
  };
}

function allocations(value) {
  keys(value, roles, 'allocation');
  for (const [role, pair] of Object.entries(value)) {
    keys(pair, ['typical', 'high'], role);
    for (const band of ['typical', 'high']) {
      const point = keys(pair[band], units.filter(u => u !== 'credits'), role + '.' + band);
      for (const [unit, number] of Object.entries(point)) quantity(number, unit);
    }
    for (const unit of units) {
      // An omitted driver count represents zero. A missing resource measurement represents unknown.
      const fallback = counts.includes(unit) ? 0 : null;
      const typical = pair.typical[unit] ?? fallback;
      const high = pair.high[unit] ?? fallback;
      requireThat((typical === null && high === null) || (typical !== null && high !== null && high >= typical),
        role + '.' + unit + ' needs matching typical/high coverage and high >= typical');
    }
  }
  return value;
}
function sumAllocations(parts) {
  const sumBand = band => metrics(unit => {
    let total = 0;
    for (const pair of Object.values(parts)) {
      if (!Object.hasOwn(pair[band], unit) && !counts.includes(unit)) return null;
      total += pair[band][unit] ?? 0;
    }
    return quantity(total, unit);
  });
  return scenario(sumBand('typical'), sumBand('high'));
}
// Sum known contributions even when a whole-task resource total is unavailable.
function allocationFloor(parts, band, unit) {
  return quantity(Object.values(parts).reduce((sum, role) => sum + (role[band][unit] ?? 0), 0), unit);
}
function rangeFloor(fn) {
  return scenario(metrics(unit => fn('typical', unit)), metrics(unit => fn('high', unit)));
}
function requireReview(groups, started = false) {
  const reserved = unit => groups.reduce((sum, group) => sum + (group.reviewer?.typical[unit] ?? 0), 0);
  requireThat((started || reserved('workers') >= 1) && reserved('verifications') >= 1,
    'Reserve an independent reviewer worker and verification, or provide completed reviewEvidence');
}
function completedReview(evidence, observed) {
  label(evidence, 'reviewEvidence');
  for (const unit of ['workers', 'verifications']) {
    requireThat(attributed(observed, unit) !== 0, 'Completed independent review conflicts with zero observed ' + unit);
  }
}
function observations(value, floors = {}) {
  keys(value, units, 'observed');
  for (const [unit, entry] of Object.entries(value)) {
    keys(entry, ['value', 'source', 'attribution'], 'observation');
    quantity(entry.value, unit);
    label(entry.source, 'observation source');
    requireThat(['task', 'blended', 'concurrent', 'incomplete'].includes(entry.attribution), 'Specify attribution for ' + unit);
    if (entry.attribution === 'task' && floors[unit] != null) {
      requireThat(entry.value >= floors[unit], 'Cumulative reading decreased for ' + unit);
    }
  }
  return value;
}
const attributed = (observed, unit) => observed[unit]?.attribution === 'task' ? observed[unit].value : null;

function readings(request, previous) {
  const floors = previous.observedFloors ?? {};
  const observed = observations(request.observed, floors);
  const observedFloors = metrics(unit => attributed(observed, unit) ?? floors[unit] ?? null);
  return { observed, observedFloors };
}
function checkAllowance(value, forecast, floors = {}, forecastFloor = {}) {
  if (value == null) return null;
  keys(value, ['unit', 'limit', 'checkpoint'], 'allowance');
  const { unit, limit, checkpoint } = value;
  requireThat(units.includes(unit), 'Unknown allowance unit');
  quantity(limit, unit);
  label(checkpoint, 'safe checkpoint');
  let status = 'unknown';
  if (Math.max(floors[unit] ?? 0, forecastFloor.typical?.[unit] ?? 0, forecast.typical[unit] ?? 0) > limit) status = 'exceeds';
  else if (Math.max(forecastFloor.high?.[unit] ?? 0, forecast.high[unit] ?? 0) > limit) status = 'at-risk';
  else if (forecast.typical[unit] !== null && forecast.high[unit] !== null) status = 'within';
  return { unit, limit, checkpoint, status };
}
function allowanceInput(allowance) {
  if (!allowance) return null;
  const { unit, limit, checkpoint } = allowance;
  return { unit, limit, checkpoint };
}

export function receiptHeader(r) {
  object(r, 'receipt');
  requireThat(r.schemaVersion === 1 && classes.includes(r.taskClass) && ['plan', 'revise', 'close'].includes(r.stage), 'Unsupported receipt');
  label(r.taskId, 'receipt taskId');
  scopeDrivers(r.scope);
  runSettings(r.settings);
  requireThat(typeof r.requiredReview === 'boolean' && Number.isSafeInteger(r.revision) && r.revision >= 1, 'Invalid receipt header');
  requireThat(typeof r.mixedSettings === 'boolean' && Array.isArray(r.routeRoles) && r.routeRoles.every(role => roles.includes(role)), 'Invalid receipt route');
  requireThat(r.taskClass !== 'bounded-implementation' || r.requiredReview, 'Invalid implementation review requirement');
  for (const band of ['typical', 'high']) {
    keys(r.forecast?.[band], units, 'receipt forecast');
    for (const unit of units) if (r.forecast[band][unit] !== null) quantity(r.forecast[band][unit], unit);
  }
  if (r.stage !== 'plan') {
    keys(r.observedFloors, units, 'receipt observedFloors');
    for (const unit of units) if (r.observedFloors[unit] !== null) quantity(r.observedFloors[unit], unit);
    observations(r.observed, r.observedFloors);
  }
  return r;
}

export function indexHistory(history, currentTaskId) {
  const receipts = new Map();
  const conflicts = new Set();
  for (const receipt of history) {
    receiptHeader(receipt);
    requireThat(receipt.stage === 'close', 'History requires closed receipts');
    if (receipt.taskId === currentTaskId) continue;
    const hash = digest(receipt);
    const existing = receipts.get(receipt.taskId);
    if (existing && existing.hash !== hash) conflicts.add(receipt.taskId);
    receipts.set(receipt.taskId, { hash, receipt });
  }
  for (const id of conflicts) receipts.delete(id);
  return { receipts, conflicts };
}

export function comparisonKey({ taskClass, requiredReview, routeRoles, scope, settings }) {
  return canonical({ taskClass, requiredReview, routeRoles, scope, settings });
}

export function historySample(receipt, unit) {
  const settings = receipt.settings;
  if ((tokens.includes(unit) || unit === 'credits') && (receipt.mixedSettings || !(settings.model && settings.effort && settings.speed))) return null;
  if (unit === 'credits' && !(settings.billingUnit === 'credits' && settings.rateDate)) return null;
  return attributed(receipt.observed, unit);
}

function calibration(history, current) {
  const { receipts, conflicts } = indexHistory(history, current.taskId);
  requireThat(!conflicts.size, 'Conflicting history for the same taskId');
  const key = comparisonKey(current);
  const samples = metrics(() => []);
  let sampleCount = 0;
  for (const { receipt } of receipts.values()) {
    if (comparisonKey(receipt) !== key || receipt.outcome?.achieved !== true) continue;
    if (current.requiredReview) label(receipt.reviewEvidence, 'historical reviewEvidence');
    observations(receipt.observed);
    let used = false;
    for (const unit of units) {
      const value = historySample(receipt, unit);
      if (value === null) continue;
      samples[unit].push(value);
      used = true;
    }
    if (used) sampleCount++;
  }
  const byUnit = metrics(unit => {
    const values = samples[unit].sort((a, b) => a - b);
    // Upper median and maximum are conservative empirical scenarios, not percentiles promised by a rate card.
    return { sampleCount: values.length, typical: values[Math.floor(values.length / 2)] ?? null, high: values.at(-1) ?? null };
  });
  const confidence = Object.values(byUnit).some(row => row.sampleCount >= 3) ? 'limited' : 'uncalibrated';
  return { confidence, sampleCount, units: byUnit };
}
function plan(request, history) {
  keys(request, ['operation', 'taskId', 'taskClass', 'scope', 'settings', 'requiredReview', 'assumptions', 'allocations', 'allowance'], 'plan');
  const { taskId, taskClass } = request;
  requireThat(classes.includes(taskClass), 'Choose a supported taskClass');
  const scope = scopeDrivers(request.scope);
  const settings = runSettings(request.settings ?? {});
  if (Object.hasOwn(request, 'requiredReview')) requireThat(typeof request.requiredReview === 'boolean', 'requiredReview must be boolean');
  requireThat(!(taskClass === 'bounded-implementation' && request.requiredReview === false), 'Bounded implementation requires independent review');
  const requiredReview = request.requiredReview ?? (taskClass === 'bounded-implementation');
  const parts = allocations(request.allocations ?? defaultAllocations(taskClass, scope));
  requireThat(Object.hasOwn(parts, 'parent'), 'Plan needs a parent allocation');
  if (requiredReview) {
    parts.reviewer ??= review();
    requireReview([parts]);
  }
  const assumptions = request.assumptions ?? [];
  requireThat(Array.isArray(assumptions), 'assumptions must be an array');
  assumptions.forEach(a => label(a, 'assumption'));
  const r = { schemaVersion: 1, taskId, taskClass, scope, settings, requiredReview, stage: 'plan', revision: 1, profileDate,
    assumptions: [request.allocations ? 'Caller-supplied role scenarios.' : 'Advisory task-class scenarios; driver counts are planning assumptions.', ...assumptions],
    allocations: parts, routeRoles: Object.keys(parts).sort(), mixedSettings: false };
  r.scenarioForecast = sumAllocations(parts);
  r.calibration = calibration(history, r);
  const reserve = sumAllocations(requiredReview ? { reviewer: parts.reviewer } : {});
  // Only caller allocations and required review are binding floors for the typical case.
  r.forecastFloor = rangeFloor((band, unit) => allocationFloor(
    band === 'high' || request.allocations ? parts : requiredReview ? { reviewer: parts.reviewer } : {}, band, unit));
  const forecastBand = band => metrics(unit => {
    const base = r.scenarioForecast[band][unit];
    const sample = r.calibration.units[unit];
    if (sample.sampleCount < 3) return base;
    // Whole-task history cannot price an unknown role on top of a specified role budget.
    if (base === null && Object.values(parts).some(role => Object.hasOwn(role[band], unit))) return null;
    // History may lower a default typical scenario. Keep explicit plans, the high scenario and required review funded.
    const floor = band === 'high' || request.allocations ? base : reserve[band][unit];
    return Math.max(floor ?? 0, sample[band]);
  });
  r.forecast = scenario(forecastBand('typical'), forecastBand('high'));
  r.allowance = checkAllowance(request.allowance, r.forecast, {}, r.forecastFloor);
  return r;
}

function revise(request, previous) {
  keys(request, ['operation', 'taskId', 'reason', 'scope', 'settings', 'requiredReview', 'observed', 'remaining', 'committed', 'reviewStartedEvidence', 'reviewEvidence', 'allowance'], 'revise');
  const reason = label(request.reason, 'revision reason');
  const { observed, observedFloors } = readings(request, previous);
  const committed = allocations(request.committed ?? {});
  const remaining = allocations(request.remaining);
  const reviewEvidence = request.reviewEvidence ?? previous.reviewEvidence;
  if (reviewEvidence != null) completedReview(reviewEvidence, observed);
  const requiredReview = request.requiredReview ?? previous.requiredReview;
  requireThat(typeof requiredReview === 'boolean' && (!previous.requiredReview || requiredReview), 'A revision must retain required review');
  const reviewStartedEvidence = request.reviewStartedEvidence ?? previous.reviewStartedEvidence;
  if (reviewStartedEvidence != null) {
    label(reviewStartedEvidence, 'reviewStartedEvidence');
    requireThat(attributed(observed, 'workers') !== 0, 'Started independent review conflicts with zero observed workers');
  }
  if (requiredReview && !reviewEvidence) requireReview([committed, remaining], Boolean(reviewStartedEvidence));
  const settings = runSettings(request.settings ?? previous.settings);
  const mixedSettings = previous.mixedSettings || canonical(settings) !== canonical(previous.settings);
  const routeRoles = [...new Set([...previous.routeRoles, ...Object.keys(committed), ...Object.keys(remaining)])].sort();
  const commitments = sumAllocations(committed);
  const remainingForecast = sumAllocations(remaining);
  const totalBand = band => metrics(unit => {
    const values = [attributed(observed, unit), commitments[band][unit], remainingForecast[band][unit]];
    return values.includes(null) ? null : quantity(values.reduce((sum, n) => sum + n, 0), unit);
  });
  const forecast = scenario(totalBand('typical'), totalBand('high'));
  const forecastFloor = rangeFloor((band, unit) => quantity((observedFloors[unit] ?? 0) +
    allocationFloor(committed, band, unit) + allocationFloor(remaining, band, unit), unit));
  return { ...previous, scope: scopeDrivers(request.scope ?? previous.scope), settings, mixedSettings, requiredReview, routeRoles, reason,
    initialForecast: previous.initialForecast ?? previous.forecast, previousForecast: previous.forecast,
    observed, observedFloors, committed, commitments, remaining, remainingForecast, forecastFloor, reviewStartedEvidence: reviewStartedEvidence ?? null,
    reviewEvidence: reviewEvidence ?? null, forecast,
    allowance: checkAllowance(request.allowance ?? allowanceInput(previous.allowance), forecast, observedFloors, forecastFloor) };
}
function close(request, previous) {
  keys(request, ['operation', 'taskId', 'observed', 'outcome', 'varianceReason', 'reviewEvidence'], 'close');
  const { observed, observedFloors } = readings(request, previous);
  const outcome = keys(request.outcome, ['achieved', 'evidence'], 'outcome');
  requireThat(typeof outcome.achieved === 'boolean', 'outcome.achieved must be boolean');
  label(outcome.evidence, 'outcome evidence');
  const varianceReason = label(request.varianceReason, 'variance reason');
  const reviewEvidence = request.reviewEvidence ?? previous.reviewEvidence;
  if (reviewEvidence != null || (outcome.achieved && previous.requiredReview)) completedReview(reviewEvidence, observed);
  const reconciliation = metrics(unit => {
    const estimatedTypical = previous.forecast.typical[unit];
    const estimatedHigh = previous.forecast.high[unit];
    const actual = attributed(observed, unit);
    const varianceFromTypical = estimatedTypical === null || actual === null ? null : actual - estimatedTypical;
    return { estimatedTypical, estimatedHigh, observed: actual, varianceFromTypical };
  });
  const actual = metrics(unit => attributed(observed, unit));
  return { ...previous, observed, observedFloors, outcome, varianceReason, reviewEvidence: reviewEvidence ?? null, reconciliation,
    allowance: checkAllowance(allowanceInput(previous.allowance), scenario(actual, actual), observedFloors) };
}

function load(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}
function persist(path, receipt) {
  const content = JSON.stringify(receipt, null, 2) + '\n';
  const temp = join(dirname(path), '.task-usage-' + randomUUID());
  const fd = openSync(temp, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, content);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    // A hard link publishes a fully written file, without replacing an earlier or competing receipt.
    try { linkSync(temp, path); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      requireThat(lstatSync(path).isFile(), 'Destination exists and is not a regular receipt');
      const existing = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        const stat = fstatSync(existing);
        requireThat(stat.isFile() && (process.platform === 'win32' || (stat.mode & 0o077) === 0), 'Destination is not a private regular file');
        requireThat(readFileSync(existing, 'utf8') === content, 'Destination contains a different receipt');
      } finally { closeSync(existing); }
    }
  } finally { unlinkSync(temp); }
}

function main() {
  const [input, output, ...args] = process.argv.slice(2);
  requireThat(input && output && args.length % 2 === 0, 'Usage: node estimate.mjs REQUEST OUTPUT [--previous RECEIPT] [--history CLOSED-RECEIPT]...');
  let previousPath;
  const historyPaths = [];
  for (let i = 0; i < args.length; i += 2) {
    if (args[i] === '--history') historyPaths.push(args[i + 1]);
    else if (args[i] === '--previous' && !previousPath) previousPath = args[i + 1];
    else throw new Error('Unrecognised or repeated option: ' + args[i]);
  }
  const request = object(load(input), 'request');
  const taskId = label(request.taskId, 'taskId');
  let result;
  if (request.operation === 'plan') {
    requireThat(!previousPath, 'Plan starts a new receipt');
    result = plan(request, historyPaths.map(load));
  } else {
    requireThat(['revise', 'close'].includes(request.operation) && previousPath && !historyPaths.length, 'Revise/close requires --previous and no history');
    const previous = receiptHeader(load(previousPath));
    requireThat(previous.taskId === taskId && previous.stage !== 'close', 'Previous receipt must be open and match taskId');
    result = request.operation === 'revise' ? revise(request, previous) : close(request, previous);
    Object.assign(result, { stage: request.operation, revision: previous.revision + 1, previousDigest: digest(previous) });
  }
  persist(output, result);
  console.log(resolve(output));
}

if (import.meta.main ?? (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))) {
  try { main(); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
