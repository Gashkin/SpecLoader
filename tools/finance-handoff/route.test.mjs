import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, profile, rehearsal } from './route.mjs';
import { fixture, resume } from './fixture.mjs';

const request = 'Execute GBD-99 through SpecLoader';
const page = 'a'.repeat(32);
const head = 'b'.repeat(40);
const ready = {
  ...profile, story: 'GBD-99', matches: 1, page, boundPage: page,
  binding: 'consistent', policy: 'current', current: true, grant: 'inspect',
  scope: 'agreed', dependencies: 'met', design: 'clear', status: 'Ready',
  authorised: true, launch: 'absent', claim: 'none', pr: 'none'
};
const open = {
  ...ready, claim: 'confirmed', pr: 'open', status: 'In Review',
  plan: 'approved-current', review: 'evidenced', findings: 'resolved',
  threads: 'resolved', head, checkedHead: head, ci: 'passed', mergeable: true
};
const merged = {
  ...open, pr: 'merged', status: 'Done', main: head, verifiedMain: head,
  integration: 'verified', receipt: 'recorded-once', device: 'clear',
  release: 'clear', acceptance: 'confirmed'
};

function check(label, base, changes, action = 'stop', owner = 'SpecLoader') {
  test(label, () => {
    const out = decide(request, { ...base, ...changes });
    assert.equal(out.action, action);
    assert.equal(out.owner, owner);
    assert.ok(!('packet' in out));
    if (action !== 'stop') assert.ok(out.evidence.includes('https://app.notion.com/p/' + page));
  });
}
for (const [label, change] of Object.entries({
  unknown: {matches: 0}, duplicate: {matches: 2}, project: {repository: 'other'},
  authority: {authority: undefined}, revoked: {grant: 'revoked'}, id: {story: 'GBD-98'},
  page: {boundPage: 'c'.repeat(32)}, source: {source: ''}, stale: {current: false},
  conflict: {binding: 'conflict'}, intent: {authorised: false}, uncertain: {launch: 'unknown'},
  orphan: {pr: 'open'}, version: {version: 'v0'}, policy: {policy: 'cached'}
})) check(label, ready, change);
check('no live launch', ready, {}, 'hold for T24', 'Ger');
check('scope', ready, {scope: 'changed'}, 'refine scope', 'Finance Tech Lead');
for (const key of ['design', 'dependencies', 'status']) {
  check(key, ready, {[key]: 'held'}, 'resolve prerequisites', 'Finance Tech Lead');
}
check('collision', ready, {claim: 'other'}, 'inspect only', 'Claim owner');
check('partial sync', ready, {claim: 'sync-failed'}, 'recover sync', 'Claim owner');
check('plan', open, {plan: undefined}, 'check plan', 'AI Product Owner');
check('existing review', open, {review: 'running'}, 'await existing review', 'Finance executor');
check('absent proof', open, {review: null}, 'trace opening review', 'Finance executor');
check('existing PR', open, {}, 'present PR evidence', 'Ger');
for (const key of ['checkedHead', 'ci', 'threads', 'findings', 'mergeable']) {
  check(key, open, {[key]: 'failed'}, 'inspect PR holds', 'Finance executor');
}
check('main moved', merged, {main: 'd'.repeat(40)}, 'reconcile integration', 'Finance executor');
check('device', merged, {device: 'held', status: 'Blocked'}, 'retain hold', 'Device owner');
check('unknown decision', merged, {acceptance: undefined}, 'retain hold', 'Ger');
check('release', merged, {release: 'held'}, 'retain hold', 'Ger');
check('duplicate receipt', merged, {receipt: 'duplicate'}, 'reconcile receipt', 'Finance executor');
check('wording', merged, {summary: 'stale'}, 'flag wording only', 'Finance Tech Lead');
check('recorded completion', merged, {}, 'report recorded Done');
check('historical', merged, {receipt: 'historical-no-id'}, 'report recorded Done');
check('missing receipt', merged, {receipt: undefined}, 'reconcile receipt', 'Finance executor');

test('strict request and disable switch', () => {
  for (const bad of [null, 'GBD-99', request + ' ', request.replace('99', '099')]) {
    assert.equal(decide(bad, ready).action, 'stop');
  }
  assert.equal(decide(request, ready, false).action, 'stop');
  const input = {...fixture, launch: 'absent'};
  assert.equal(decide('Rehearse SIM-23', input, false).action, 'stop');
  for (const key of [...Object.keys(rehearsal), 'grant', 'authorised', 'claim', 'pr']) {
    assert.equal(decide('Rehearse SIM-23', {...input, [key]: 'other'}).action, 'stop');
  }
});
test('only fixed fixture packet, interrupt and replay without second reservation', () => {
  const first = decide('Rehearse SIM-23', {...fixture, launch: 'absent', private: 'omit'});
  assert.equal(first.packet, rehearsal);
  assert.ok(!('private' in first.packet));
  assert.equal(first.action, 'reserve rehearsal');
  assert.deepEqual(resume('reserved'), resume('acknowledged'));
  for (const launch of ['reserved', 'acknowledged', 'unknown', undefined, 'returned']) {
    assert.ok(!('packet' in resume(launch)));
  }
  assert.equal(decide('Rehearse SIM-23', {...fixture, launch: 'returned',
    returnVerified: true}).action, 'report rehearsal');
});
for (const [label, changes, action, owner, holds] of [
  ['design after merge', {design:'held'}, 'resolve prerequisites', 'Finance Tech Lead', ['design']],
  ['dependency after merge', {dependencies:'held'}, 'resolve prerequisites', 'Finance Tech Lead', ['dependencies']],
  ['before PR', {pr:'none', status:'In Progress', design:'held'}, 'resolve prerequisites', 'Finance Tech Lead', ['design']],
  ['open PR', {pr:'open', status:'In Review', design:'held'}, 'resolve prerequisites', 'Finance Tech Lead', ['design']],
  ['device plus receipt', {device:'held', receipt:'duplicate'}, 'retain hold', 'Device owner', ['device acceptance', 'duplicate receipt']],
  ['merged sync failure', {claim:'sync-failed', design:'held'}, 'recover sync', 'Claim owner', ['ownership held','design']],
  ['merged competitor', {claim:'other', device:'held'}, 'inspect only', 'Claim owner', ['already owned','device acceptance']],
  ['missing merged review', {review:null}, 'reconcile gates', 'Finance executor', ['plan or review unresolved']],
  ['unknown dependency', {dependencies:undefined}, 'resolve prerequisites', 'Finance Tech Lead', ['dependencies']]
]) {
  test(label, () => {
    const out = decide(request, {...merged, ...changes});
    assert.equal(out.action, action);
    assert.equal(out.owner, owner);
    for (const hold of holds) assert.ok(out.hold.includes(hold));
    assert.ok(!('packet' in out));
  });
}

check('failed CI after merge', merged, {ci:'failed'}, 'reconcile integration', 'Finance executor');
check('stale PR evidence after merge', merged, {checkedHead:undefined}, 'reconcile integration', 'Finance executor');
