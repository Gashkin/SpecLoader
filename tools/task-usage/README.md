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
