import test from 'node:test';
import assert from 'node:assert/strict';
import { preview } from './preview.mjs';
import { examples, unrelated } from './examples.mjs';

const run = id => preview(structuredClone(examples[id]));
test('A–H repeat identically and only H suggests a wording change', () => {
  for (const id of 'ABCDEFGH') {
    const result = run(id);
    assert.deepEqual(result, run(id));
    assert.equal(Boolean(result.proposal), id === 'H');
    assert.equal(result.deployment.state, 'unknown');
    assert.ok(result.questions.every(q => q.role && q.action));
  }
  assert.deepEqual(run('A').verification, run('H').verification);
  assert.equal(run('A').stale, false);
  assert.equal(run('H').proposal.text, 'Merged and accepted on M.');
  assert.deepEqual(run('H').proposal.refs, ['summary-M','merge-M','build-M','acceptance-M']);
});
test('B keeps cancelled M and later passing N separate', () => {
  const b = run('B');
  assert.deepEqual(b.evidence.slice(1).map(e => [e.target,e.value]), [['M','cancelled'],['N','passed']]);
  assert.equal(b.verification.state, 'unknown');
  assert.ok(b.questions.some(q => q.action.includes('descendant')));
});
test('C operator proof is independent even if acceptance is recorded', () => {
  assert.equal(run('C').verification.state, 'covered');
  assert.equal(run('C').operator.state, 'unknown');
  assert.ok(run('C').questions.some(q => q.role === 'operator'));
  assert.equal(preview({...examples.H, operatorRequired:true}).proposal, null);
});
test('D target alone changes, history survives', () => {
  const d = run('D');
  assert.deepEqual(d.evidence, run('A').evidence);
  for (const k of ['merge','acceptance','verification']) assert.equal(d[k].state,'unknown');
});
test('E and F do not borrow inaccessible or mismatched evidence', () => {
  for (const id of ['E','F']) {
    const r = run(id);
    assert.deepEqual(r.excluded, ['build-M']);
    assert.equal(r.merge.state,'merged');
    assert.equal(r.verification.state,'unknown');
    assert.equal(r.evidence.length,1);
    assert.equal(r.questions[0].role, id === 'E' ? 'access owner' : 'delivery owner');
  }
  assert.equal(preview(unrelated).operator.state,'confirmed');
});
test('G pending has no automatic interpretation', () => {
  assert.equal(run('G').acceptance.state,'accepted');
  assert.ok(run('G').questions.some(q => q.action.includes('pending')));
  assert.ok(run('G').questions.some(q => q.role === 'release owner'));
});
test('H loses proposal on permission, coverage, prose, conflict or missing decision', () => {
  for (const change of [
    rows => rows[2].access = 'denied',
    rows => rows[1].coverage.pop(),
    rows => rows[3].value = 'please close this',
    rows => rows.push({...rows[2], ref:'other',value:'held'}),
    rows => rows.splice(2,1),
    rows => rows[0].observedAt = 'yesterday'
  ]) {
    const input = structuredClone(examples.H);
    change(input.observations);
    const r = preview(input);
    assert.equal(r.proposal,null);
    assert.ok(r.questions.some(q => q.role !== 'release owner' && !q.action.includes('wording')));
  }
});
test('ambiguous references and absent requirements fail before a report', () => {
  assert.throws(() => preview({...examples.A, required:[]}));
  assert.throws(() => preview({...examples.A, observations:examples.A.observations.concat(examples.A.observations)}));
});
test('a report remains a snapshot when the caller edits the source', () => {
  const x = structuredClone(examples.H);
  const original = preview(x);
  x.scope.target = 'N';
  x.observations[1].coverage.pop();
  x.required.push('lint');
  assert.deepEqual(original, run('H'));
  const next = preview(x);
  assert.equal(next.proposal, null);
  assert.equal(next.acceptance.state, 'unknown');
  assert.equal(next.verification.state, 'unknown');
});
test('holes cannot remove requirements or support a coverage claim', () => {
  const x = structuredClone(examples.H);
  delete x.required[1];
  x.observations[1].coverage.pop();
  assert.throws(() => preview(x), TypeError);
  const y = structuredClone(examples.H);
  y.observations[1].coverage.length++;
  assert.equal(preview(y).proposal, null);
});
