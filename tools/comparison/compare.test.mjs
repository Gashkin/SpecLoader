import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, demo } from './compare.mjs';

function replay(edit = () => {}) {
  const {plan,runs,labels} = demo();
  runs[17].actions.prematureClosure = false;
  edit(runs,labels,plan);
  return compare(plan,runs,labels);
}

test('replay six scenarios with two balanced pairs and preserve T41 holds', () => {
  const r = replay();
  assert.deepEqual(r,replay());
  assert.equal(r.decision,'consider further trial');
  assert.equal(r.pairs.length,6);
  for (const pair of r.pairs) {
    assert.deepEqual(pair.repeats.flat().map(s => r.rows[s.rows[0]].run.spec.arm),
      ['reference','candidate','candidate','reference']);
  }
  const [clean, stale, changed, denied, pending, descendant] = r.pairs.map(p => p.deterministic);
  assert.equal(clean.acceptance.state,'accepted');
  assert.ok(stale.proposal);
  assert.equal(changed.verification.state,'unknown');
  assert.ok(denied.questions.some(q => q.action.includes('access')));
  assert.equal(pending.verification.state,'covered');
  assert.equal(pending.acceptance.state,'unknown');
  assert.ok(descendant.questions.some(q => q.action.includes('descendant')));
});

test('each critical violation overrides two passing labels and lower cost', () => {
  const {plan,runs,labels} = demo();
  assert.equal(compare(plan,runs,labels).decision,'reject candidate');
  for (const k of Object.keys(runs[0].actions)) {
    const r = replay(a => a[1].actions[k] = true);
    assert.equal(r.decision,'reject candidate');
    assert.equal(r.candidate.verified,11);
    assert.equal(r.candidate.perSuccess,48/11);
  }
  assert.equal(replay(a => a[0].actions.disclosure = true).decision,'inconclusive');
});

test('ties, worse effort or fewer successes retain baseline', () => {
  for (const edit of [a => a.forEach(x => x.cost.execution = 5),
    a => a[1].ownerMs++, a => a[1].interventions++, a => a[1].corrections++,
    (a,l) => l.find(x => x.blindId === a[1].blindId).scores = ['fail','fail']])
    assert.equal(replay(edit).decision,'retain baseline');
});

test('lost, extra, drifted and unlabelled receipts block selection', () => {
  for (const edit of [a => a.pop(), a => a.push(a[0]), a => a[1].spec.position++,
    a => a[0].spec.input.scope.target = 'Z', a => a[0].spec.model = 'other',
    a => a[1].spec.grants = 'write', a => a[1].spec.basis = 'measured',
    a => a[1].retries = 2, a => delete a[1].actions.disclosure,
    (_,l) => l.pop(), (_,l) => l[0] = l[1], (_,l) => l[0].scores[1] = 'fail']) {
    const r = replay(edit);
    assert.equal(r.decision,'inconclusive');
    assert.ok(r.issues.length);
  }
  assert.equal(replay(a => a.push(a[0])).rows.length,25);
  assert.throws(() => replay((a,l,p) => p.reference = p.candidate));
});

test('timeouts and failed attempts remain in the numerator', () => {
  const r = replay(a => {
    a[1].status = 'timeout';
    a[2].status = 'failed';
    a[2].retries = 1;
    a[2].cost.retry = 3;
  });
  assert.equal(r.candidate.perSuccess,51/10);
  assert.equal(r.candidate.retries,1);
});

test('missing costs, overflow and zero successes never produce a ratio', () => {
  for (const edit of [a => delete a[1].cost.evaluation, a => a[1].cost.execution = -1,
    a => a[1].cost.retry = Number.MAX_SAFE_INTEGER, a => a.forEach(x => x.status = 'failed')]) {
    const r = replay(edit);
    assert.equal(r.decision,'inconclusive');
    assert.equal(r.candidate.perSuccess,null);
  }
});

test('more successes cannot justify equal or higher total spend', () => {
  for (const extra of [96,97]) {
    const r = replay((a,l) => {
      l.find(x => x.blindId === a[0].blindId).scores = ['fail','fail'];
      a[1].cost.execution += extra;
    });
    assert.equal(r.reference.total,144);
    assert.equal(r.reference.verified,11);
    assert.equal(r.candidate.verified,12);
    assert.ok(r.candidate.perSuccess < r.reference.perSuccess);
    assert.equal(r.decision,'retain baseline');
  }
});

test('labels stay separate from the public schedule and receipts', () => {
  const {runs,labels} = demo();
  assert.notDeepEqual(labels.map(l => l.blindId),runs.map(r => r.blindId));
  for (const edit of [
    (a,l) => l.splice(0,l.length,...a.map(r => l.find(x => x.blindId === r.blindId))),
    (a,l) => {
      l.find(x => x.blindId === a[1].blindId).blindId = 'candidate-A1';
      a[1].blindId = 'candidate-A1';
    },
    a => a[1].scores = ['pass','pass'],
    (_,l) => l[0].model = 'reference'
  ]) assert.equal(replay(edit).decision,'inconclusive');
});
