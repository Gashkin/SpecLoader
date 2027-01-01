import { decide, rehearsal } from './route.mjs';

export const fixture = Object.freeze({
  ...rehearsal, current: true, status: 'Ready', claim: 'none', pr: 'none',
  grant: 'observe-fixture', authorised: true, dependencies: 'met', design: 'clear'
});

export function resume(launch) {
  return decide('Rehearse SIM-23', { ...fixture, launch });
}
