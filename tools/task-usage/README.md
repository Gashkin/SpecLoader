# Estimate and reconcile task usage

For decisions during a task, use the [live routing procedure](routing.md) with the current estimate and actual readings.

For a comparison after delivery, use the [bounded retrospective](retrospective.md) to qualify actual scope and test one improvement against a separate case.

In Work, ask **“Estimate the usage for checking the status of SL-T-008, then do the lookup and reconcile the estimate.”** The coordinator runs the local command below before fetching the answer, uses the project's authorised sources, and returns a short forecast and the private receipt. A read-only question authorises the lookup. Forecasting an implementation still requires the project's normal execution and review authority.

Use Node.js 22 or later. Resolve the exact work ID and choose the narrowest sufficient route. A column projection on the delivery board and a merge-state query on its linked PR can answer a status question. Follow the [reader guide](../work-reader/README.md) for a request concerning a released briefing. Verify conflicting or stale data against the relevant authority.

## Make a forecast

Save the following as `lookup.json` in a private working directory outside the checkout. Use a fresh task ID for each run. Run commands from the repository root, substituting paths in your private directory.

```json
{
  "operation": "plan",
  "taskId": "example-lookup-1",
  "taskClass": "status-lookup",
  "scope": { "sources": 2 },
  "settings": { "model": "example-model", "effort": "high", "speed": "standard" }
}
```

```sh
node tools/task-usage/estimate.mjs ../private/lookup.json ../private/01-plan.json
```

Choose `status-lookup`, `refinement` or `bounded-implementation`. Use a consistent scope vocabulary for comparable tasks. The defaults are planning assumptions. Read the typical and high scenarios and their sample counts before quoting them. A bounded implementation includes capacity for independent review. Tip: leave unknown settings out.

## Revise or close

When an unexpected retry, new source or reviewer changes the route, supply what the task has consumed so far, what is already committed and what remains. Keep committed work out of the remaining allocation. This example continues the sample lookup after a source reports an older revision.

```json
{
  "operation": "revise",
  "taskId": "example-lookup-1",
  "reason": "The captured head differs from the current revision.",
  "observed": { "reads": { "value": 2, "attribution": "task", "source": "Coordinator fetch log" } },
  "remaining": { "parent": { "typical": { "reads": 1 }, "high": { "reads": 2 } } }
}
```

```sh
node tools/task-usage/estimate.mjs ../private/revise.json ../private/02-revised.json --previous ../private/01-plan.json
```

At close, use a cumulative observation for the entire task, including any workers and monitoring. Record the source of each observation and the outcome. The following counts are illustrative.

```json
{
  "operation": "close",
  "taskId": "example-lookup-1",
  "observed": {
    "reads": { "value": 3, "attribution": "task", "source": "Coordinator fetch log" }
  },
  "outcome": { "achieved": true, "evidence": "Reconciled the board record with the linked PR." },
  "varianceReason": "The third read resolved the stale revision."
}
```

```sh
node tools/task-usage/estimate.mjs ../private/close.json ../private/03-closed.json --previous ../private/02-revised.json
node tools/task-usage/estimate.mjs ../private/next-plan.json ../private/next-receipt.json --history ../private/03-closed.json
```

For a task that finishes as planned, close directly from the plan. Later estimates can consume comparable completed receipts with repeated `--history` flags. Keep the receipt chain with the task and compare matching units. If the reviewer has already started, supply `reviewStartedEvidence`, count its launch in the cumulative workers reading, and reserve its remaining verification. Use `reviewEvidence` for the completed independent review before declaring the task achieved. A required review carries forward on every revision.

## Using the figures

Each role allocation (`parent`, `worker`, `reviewer`, `monitoring`) has a `typical` and `high` map. Use disjoint allocations, with `inputTokens` meaning uncached input. Report source bytes, tool reads and verification separately. A smaller source excerpt establishes fewer selected bytes; billing also depends on the conversation, reasoning, output and cache.

Mark attributable readings `task`. Label shared totals `blended` or `concurrent`, and partial readings `incomplete`. Preserve the source and uncertainty. Use published rates only when model, speed, billing unit and effective date are verified for the task. The tool can report operational units when billing evidence is unavailable. Raw transcripts and account data belong outside the repository.

Use the optional allowance to make a stopping decision in a known unit. For example, `"allowance":{"unit":"reads","limit":4,"checkpoint":"Save the current source references and unresolved discrepancy."}` records the recoverable point. Checkpoints preserve the obligation to finish required verification and independent review before acceptance.

Default forecasts use task class and scope. The historical estimator needs at least three distinct comparable successful receipts for a unit. The observed range from a small sample can miss costly failures. Include retries and unfinished work when evaluating how often the overall strategy exhausts an allowance. Store receipts in a user-owned private directory. On Windows, set the directory ACL for the intended user.

To try a complete implementation scenario with explicit token allocations for the implementer, independent reviewer and monitoring, run:

```sh
node tools/task-usage/estimate.mjs tools/task-usage/implementation.example.json ../private/example-receipt.json
```

The example totals 25,000 uncached input, 20,000 cached input and 5,000 output tokens in its typical scenario. Replace the illustrative quantities with your own assumptions or collect comparable runs. The command does not apply billing rates to tokens.

When a total is unknown, `forecastFloor` records the minimum supported by the current allocations and prior measurements. The allowance can already be exceeded on that evidence. For example, 4 reads already measured plus 3 committed and 2 remaining require at least 9 reads even if the latest counter is unavailable. Whole-task history cannot determine the missing portion of a partially specified role budget.

## Recover a local operation after an interruption

Run from the repository root with Node 22 or later.

```sh
node tools/task-usage/recovery-demo.mjs
node --test tools/task-usage/recovery.test.mjs tools/work-reader/resume.test.mjs
```

The [demo](recovery-demo.mjs) uses temporary private directories. For each of a ledger entry and a simulated review queue entry, it exits just before the provider call (71) or after the append but before acknowledgement (72). Two new processes then resume. Each output row should show one call and one effect in total, with the same result ID on both resumes. The tests also interrupt a call with no outcome (73). Both resumes must hold. The demo removes its temporary files.

### How to interpret a recovery

- **Reconciled** means the provider identified the recorded attempt. Verify the change or collect the existing review. A queue entry proves no verdict.
- **Hold** names the owner and evidence to recover. Restore access or check the authoritative history, then resume the same operation. Keep a corrupt journal for investigation. Never recreate a lost journal to force a retry.
- A pre-issued ticket and a consistent synchronous call log can prove no effect started in this fixture. A timeout, missing row or empty search cannot. Intent consumes an attempt even if the process exits immediately. At most one further attempt is possible after fresh positive proof. A later start for a definitively excluded attempt or a reversal of a known result requires investigation.

### Host boundary

[Recovery](recovery.mjs) assumes one trusted local writer, a stable private directory, and no rollback of storage. Call `begin(file, op)` exclusively once. Use opaque non-secret references for every field shown in the demo. Bind the request and its preconditions immutably. Keep the same independently supplied operation and the latest revision of its dedicated open estimator plan for `recover(file, op, plan, host)`. An older plan or changed content at the same revision cannot authorise dispatch. Evidence of a started or completed review blocks relaunch across restarts. Journal replacement is atomic for process restarts. Checksums detect accidental damage. They cannot authenticate a malicious writer or detect restoration of all stores to an old snapshot.

The host supplies three fixed functions. Its `current()` must resolve the exact operation from current authority, including approval, execution, access and versions, returning null on any gap. The [checkpoint reader](../work-reader/resume.md) rechecks those claims and [routing](routing.md) gates checkpoint loading and simulated review admission. Neither grants write access. Only the trusted host binds the local change.

`inspect(probe)` must independently establish one result for the operation or exclude all outstanding and delayed starts through the given attempts. Echo the fresh probe, status and evidence reference, plus result and attempt identifiers for a start. Return null if uncertain. `dispatch(op, attempt)` performs one synchronous local effect with no internal retries. The coordinator always checks provider evidence before reporting success.

This exercise does not connect to live services, enforce permissions across hosts, cover concurrent writers or promise exactly-once delivery. A live adapter would need trustworthy provider identities, atomic preconditions and evidence that rules out late delivery.

### Did the recovered change reach the right destination?

A provider can report one call, one effect and the same result twice while reading
back its own misdirected write. The [T29 scenarios](https://app.notion.com/p/43bd3419fef0810c80b5dda679a253c6)
check [T26’s approved recovery outcome](https://app.notion.com/p/43bd3419fef081ab88b1e1bef73588b6)
against two physical stores. Run the existing recovery suite or just these cases
on a temporary filesystem that supports hard links.

```sh
node --test --test-name-pattern="destination /" tools/task-usage/recovery.test.mjs
```

| Interruption | Provider report after two restarts | Independent observation |
| --- | --- | --- |
| After append, correct mapping | Reconciled twice, same result | One call, one matching change in the authorised store only |
| After append, deliberately stale mapping | Same successful checks | One call, authorised store empty, matching change in the alternate store only. The destination assertion must reject it |
| During call, no outcome | Two holds for provider evidence | One call, neither store changed |

The test fixes the expected request separately. It prepares two disposable files
with identical starting tickets and maps the provider’s logical name to one with
a hard link. The observer reads both original files and the call history directly
after interruption and after each resume. Only the test sets up this mapping.
The fault case passes only when the misplaced change is observed and the same
destination check that accepted the control rejects it.

The fixture and observer share the record format, digest and local call log.
This checks routing under a single trusted writer. It cannot detect a provider
that fabricates the log, prove live storage behaviour or prevent a misroute at
runtime. For another adapter, establish the intended resource from the approved
request and verify the effect through a source independent of the adapter’s lookup.

## Check local change permissions

Run `node tools/task-usage/recovery-demo.mjs permissions` with Node 22 or later. To reproduce the denial and recovery checks run `node --test tools/task-usage/change-permissions.test.mjs tools/task-usage/recovery.test.mjs`.

The demo interrupts a change just before dispatch. The fixture owner revokes append and starts a fresh process. Look for an inspection count of two (one per process), a hold and zero calls or effects. The owner then issues a current append grant. The restored and repeated runs should both reconcile with one append call and one effect in total. The fixture deletes its private files at exit.

### What the adapter enforces

[Change permissions](change-permissions.mjs) wraps the local provider in [the T26 demo](recovery-demo.mjs). Only the trusted fixture provisions the fixed actor, project, operation and resource. It issues one exact grant per operation using compact JSON, an independent revision file and a one-hour interval in UTC epoch milliseconds (start inclusive, end exclusive). Protected files and the local clock are trusted. A routing recommendation, caller claim or checkpoint cannot issue a grant.

- Inspection checks its own grant and the probe against the current operation and journal. Missing access withholds the result. A recorded effect can still be reconciled after append is revoked.
- Recovery checks append before spending an attempt. The provider checks again against the live grant, revision, full approved operation including execution authority, and next recorded intent after successful non-start evidence. A late denial can consume that intent. Never clear attempts to get another retry.
- The private decisions file records the operation digest, time, operation, stage, current policy revision when available and a bounded allow or deny reason. An unterminated audit record blocks further calls and stays intact for owner repair. After flushing an allow, the adapter checks time again immediately before handoff. If the grant expired during the flush, a denial supersedes that allow. A recorded allow does not establish delivery. Check the provider call log and ledger separately. Earlier recovery holds, including an unavailable operation, are recorded in the recovery journal.

On a hold, the authority owner checks the affected grant, approval, execution and live revision. For renewal, advance that operation's revision and issue the matching grant. For an audit failure the host owner must restore the private sink and its history. For uncertain delivery the provider owner must establish the result or definitive non-start. Resume through recovery with the original journal and current plan. A held write does not revoke a separate inspection grant.

This is a synchronous, single-coordinator example with synthetic authority. The fixture's test harness has privileged access to set up faults and count effects. It cannot protect against direct filesystem access, hostile host code, rollback or concurrent changes. It adds no permission enforcement to the simulated review queue, real connectors or arbitrary Work tools.

## Return a misroute for one correction

Run the [T34](https://app.notion.com/p/43ed3419fef081749295ea5116dc062b)
example from the repository root with Node 22 or later on a filesystem with hard links.

```sh
node tools/task-usage/correction.mjs
node --test --test-name-pattern="destination /|correction /" tools/task-usage/recovery.test.mjs
```

The example prints one JSON report. Start with `status`, then compare the two
entries in `runs`. Each revision gets new disposable stores and a new journal.

| Observation | First mapping | Proposed mapping |
| --- | --- | --- |
| Provider after two restarts | Reconciled twice | Reconciled twice |
| Direct observation in `after.stores` | Alternate store only | Authorised store only |
| Separate interruption in `inFlight` | Two holds, one call, no effect | Two holds, one call, no effect |
| Destination result | `misroute` | `pass` |

Both runs use T29's observer. The coordinator records the criterion, mapping,
expected and actual records, calls and restart evidence in `failure`. It sends
a copy to a synchronous implementer. To try a different trusted implementation,
call `correct({ destination, current, implement })` from [correction.mjs](correction.mjs).
The implementer returns only `{ request, destination }`. Echo the failure's
request ID and choose `authorised-store` or `alternate-store`. The ID binds the
reply to this execution and observation. Candidate IDs identify mapping content,
so an ineffective proposal can repeat an ID and still consume the single attempt.

The host supplies current synthetic authority at each boundary. The example uses
`localAuthority`. The coordinator checks the contract, intent, scope, execution
and fingerprint of the two scenario modules before each scenario, handoff and
verdict. A missing grant, changed checks, stale response, failed regression or
second misroute yields a hold with an owner and resume condition. Only the overall
`verified` status means both scenarios passed on the final candidate. A hold exits
the command with a nonzero status. Retain the report to preserve the evidence.

This exercises a deterministic mapping change under one trusted coordinator.
The host, loaded code and callback share a process. It assumes a trusted checkout
at startup and cooperative callbacks. It provides no sandbox or durable budget
across invocations. The recovery fixture still checks its own grants. No live
agent or provider is connected. Repeating the operation on clean data cannot undo
a previous write or authorise a retry against a real store.
