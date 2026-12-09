# Choose the next operation in Work

The coordinator makes the decision in the current session. A routine question about a known field can use the short rule in [AGENTS.md](../../AGENTS.md). Use current, authorised evidence when it already answers the question. Otherwise read the exact field and stop once the answer is supported. That path needs no new worker, estimator file, checkpoint or routing-module fetch. A constrained task, required review, source failure, change of scope or proposed escalation uses the decision module below. Check an applicable allowance before spending it on setup.

## What goes into a decision

Start with the open plan or revision from the [task usage estimator](README.md). The host supplies an exact goal, a recovery point, current grants for specific operation targets, and the evidence it has. A target can identify a particular Story field, private checkpoint, job at a commit, or an explicitly authorised specialist assignment. Bind only the operations this user and project have authorised. A new task, role name, URL returned by a source or routing decision cannot grant permission.

| Need | What the coordinator provides |
|---|---|
| Current evidence answers the question | The verified answer and its source in `evidence` |
| Direct read | The exact authority target in `authority` |
| Resume saved work | The exact private task target in `savedState`, bound to the [bounded resume reader](../work-reader/resume.md) |
| Specialist | The concrete independent question and its permitted assignment in `specialist`. Reuse the same target for the same assignment across revisions and collect the first worker's result before proposing more work |
| Required review ready to start | The exact candidate/review assignment in `reviewTarget` and the estimator's required-review reservation |
| Changed task | Revise the same estimator receipt with actuals, reason, commitments and remaining work. Pass the new receipt, the previous routing decision and the reason in `change` |
| Failed source | Keep the prior decision and exact target. Pass the observed failure before considering another operation. Offer a transient retry only after recording what changed. A denied grant or quota needs evidence of restoration |

Use the existing receipt's observation format for cumulative actuals in `facts.observed`. Increment `monitoringSteps` for the decision being taken. Include connector bootstrap reads already incurred. Under a hard cap, checkpoint loads, workers, reviews and retries need a conservative `nextCost` in the constrained unit covering any nested reads or setup. Keep the high estimate for outstanding committed work and review. Allocate other mandatory verification in `verificationReserve` without counting committed work or the reviewer twice. For unmeasured resource units leave the cost unknown. A reviewer's independent evidence and the Product Owner's decision have distinct authorities.

## Route and run one operation

The entry points are `decideRoute(receipt, facts, previous)` in [route.mjs](route.mjs) and `performWorkStep` in [work-step.mjs](work-step.mjs). Both are host-neutral. Use the same functions on Node 22 or in the authenticated Work runtime. Keep private facts, bindings and decisions inside the host; return the selected source fields or a bounded recovery message. For example, with `receipt` from the estimator and a verified `storyTarget`:

```js
const facts = {
  goal: 'Read this Story’s current delivery status',
  checkpoint: 'Retain the Story ID and the unresolved status field.',
  permissions: [storyTarget],
  authority: storyTarget,
  observed: {
    reads: { value: readsSoFar, attribution: 'task', source: 'Connector invocation log' },
    monitoringSteps: { value: decisionsSoFar + 1, attribution: 'task', source: 'Coordinator log' }
  },
  nextCost: { reads: 1 }
};
const step = await performWorkStep({
  decideRoute, receipt, facts, previous,
  bindings: [{ action: 'direct-read', target: storyTarget, run: readExactStoryStatus }],
  classifyFailure: classifyProviderFailure
});
```

`readExactStoryStatus` is the project's authenticated field reader. It checks project, Story identity, current access and uniqueness before returning a projection. Throw failed connector responses before projecting them or return the raw error envelope to the wrapper. The optional trusted classifier maps provider errors to `denied`, `quota` or `transient`. Ambiguous failures remain unknown. For the next step set `previous = step.decision`, carry `step.failure` in the next facts if present, and update the cumulative readings. A retry uses the original exact read binding. A missing or ambiguous binding cannot run. Count an invoked read even if it failed.

Count a worker when the host confirms its launch. If the provider confirms that a launch request failed before a worker started, a trusted classifier can return `{ kind: 'quota', launchState: 'not-started' }`. Record restoration separately. A timeout alone leaves delivery ambiguous. Inspect the host's session list or launch receipt before authorising another worker. Where the host proves the earlier attempt never started, pass `reviewLaunch: { target, state: 'not-started', evidence }` or the equivalent `specialistLaunch` for that same failed assignment. Where a worker already exists, record its start in the estimator revision and await its result. After a read has exhausted its one retry, recovery can use independently verified evidence once access is restored.

With a checkout, use ESM imports. For Work code mode without module imports, resolve the project's trusted immutable GitHub revision once. Load only these two named files from that revision and cache their source privately for the session. The following loader matches their public function declarations. Private checkpoints and connector responses are never executable module sources.

```js
async function loadRouting(revision) {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw Error('A trusted immutable revision is required');
  const loadOne = async (file, name) => {
    const reply = await tools.mcp__codex_apps__github_fetch_file({
      repository_full_name: 'Gashkin/SpecLoader', ref: revision, path: 'tools/task-usage/' + file
    });
    const blob = reply.structuredContent ?? JSON.parse(reply.content[0].text);
    if (reply.isError || !blob.sha || typeof blob.content !== 'string') throw Error('Routing module unavailable');
    const source = blob.content.replace(/^export (?=(?:async )?function )/gm, '');
    return new Function(source + '\nreturn ' + name)();
  };
  const [decideRoute, performWorkStep] = await Promise.all([
    loadOne('route.mjs', 'decideRoute'), loadOne('work-step.mjs', 'performWorkStep')
  ]);
  return { decideRoute, performWorkStep };
}
```

In Work, the coordinator runs the estimator on its Node host using the project's trusted checkout or the verified estimator file from the same revision. Keep inputs and receipts in the task's private working directory. Hand the resulting JSON to the wrapper in code mode. No user attachment is required. Count module, guide, receipt and source reads in the relevant ledger and distinguish connector calls, local reads and bytes brought into conversational context. Reuse an existing plan and cached modules. A stop records the unresolved target and recovery point; act only after the blocking condition changes.

## Close and compare

Close the existing estimator receipt with cumulative attributed readings. Record connector calls, selected evidence bytes, worker starts, retry attempts, verification and decision overhead. Include counts of module/bootstrap reads, their byte size and any sessions started to make the decisions. Compare with a competent direct path to the same current facts and approval boundary. Record unavailable billing telemetry explicitly. The wrapper restricts its own callback dispatch. Platform-wide admission, model settings, billing caps and activity outside the wrapper depend on the host. A completed estimate or routing receipt cannot grant acceptance or merge.
