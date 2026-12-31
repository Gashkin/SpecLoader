const scope = {project: 'Publishing', item: 'Export', pr: '7', target: 'M'};
const required = ['unit', 'integration'];
const fact = (kind, value, extra = {}) => ({...scope, ref: kind + '-M', kind, value,
  access: 'allowed', observedAt: '2026-01-01T10:00:00.000Z', ...extra});
const merge = fact('merge', 'merged');
const build = fact('build', 'passed', {coverage: [...required]});
const accepted = fact('acceptance', 'accepted');
const summary = text => fact('summary', text);
const sample = (...observations) => ({scope, required, operatorRequired: false, observations});
const clear = sample(merge, build, accepted, summary('merged and accepted'));
export const examples = {
  A: clear,
  B: sample(merge, fact('build', 'cancelled'), fact('build', 'passed', {
    ref: 'build-N', target: 'N', observedAt: '2026-01-02T10:00:00.000Z'})),
  C: {...sample(merge, build), operatorRequired: true},
  D: {...clear, scope: {...scope, target: 'N'}},
  E: sample(merge, {...build, access: 'denied'}),
  F: sample(merge, {...build, item: 'Import'}),
  G: sample(merge, build, accepted, summary('pending')),
  H: sample(merge, build, accepted, summary('awaiting merge'))
};

// E's unrelated operator check is a separate authorised scope.
export const unrelated = {...sample(fact('operator', 'confirmed', {item: 'Import', ref: 'import-proof'})),
  scope: {...scope, item: 'Import'}, operatorRequired: true};
