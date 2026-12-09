// Only the coordinator supplies bindings. Source content and checkpoints cannot register operations.
// The decision is cooperative outside this function. Here, at most one exact binding can run.
export async function performWorkStep({ decideRoute, receipt, facts, previous, bindings = [], classifyFailure }) {
  const matching = (action, target) => bindings.filter(binding => binding.action === action && binding.target === target);
  const available = (action, target, operation = action) => {
    const matches = matching(operation, target);
    return matches.length === 1 && typeof matches[0].run === 'function';
  };
  const decision = decideRoute(receipt, facts, previous, available);
  if (decision.action === 'stop' || decision.action === 'use-evidence') {
    return { decision, invoked: false, ...(decision.bindingUnavailable && { issue: decision.reason }) };
  }
  const matches = matching(decision.operation ?? decision.action, decision.target);
  if (matches.length !== 1 || typeof matches[0].run !== 'function') {
    return { decision, invoked: false, issue: 'The admitted operation needs one exact authorised host binding.' };
  }
  // Keep the decision even on failure. The caller must classify a failure before considering a retry.
  try {
    const value = await matches[0].run();
    if (value?.isError === true) throw value;
    return { decision, invoked: true, value };
  } catch (error) {
    let kind = 'unknown';
    let launchState;
    try {
      const classified = classifyFailure?.(error);
      const category = typeof classified === 'string' ? classified : classified?.kind;
      if (['denied', 'quota', 'transient'].includes(category)) kind = category;
      if (['independent-review', 'specialist'].includes(decision.action) && classified?.launchState === 'not-started') {
        launchState = 'not-started';
      }
    } catch { /* Preserve unknown if the trusted host classifier cannot interpret this response. */ }
    return { decision, invoked: true, failure: { kind, target: decision.target, ...(launchState && { launchState }) } };
  }
}
