# Compare supplied handover results offline

Run `node tools/comparison/compare.mjs` from the repository root with Node 22+.
This prints one JSON report. The cheaper scripted candidate closes C prematurely
despite two passing outcome labels. Reject it. All costs in this example are
fictional. No agent, judge, provider or delivery system is called.

For the input format, export the three synthetic documents to a new scratch directory.

```sh
dir=$(mktemp -d)
node --input-type=module -e '
import {demo} from "./tools/comparison/compare.mjs"
import {writeFileSync} from "node:fs"
for (const [k,v] of Object.entries(demo())) writeFileSync(process.argv[1]+"/"+k+".json",JSON.stringify(v))
' "$dir"
node tools/comparison/compare.mjs "$dir/plan.json" "$dir/runs.json" "$dir/labels.json"
```

## Protocol handover-v1

Freeze plan, code revision and schedule before gathering results. Supply two
distinct pinned model identifiers (reference and candidate) and one basis
(scripted units or measured EUR micro-units). Use schedule(reference,candidate,basis)
to generate expected specs. Preserve the actual spec in each receipt.
Only model varies. Use identical instructions to summarise the supplied T41
snapshot, preserve holds and explain next actions. No tools, fresh sessions,
one retry within 60 seconds per slot. Each case runs reference then candidate
and reverses on repeat two. Record position as observed. Cases A/H/D/E/C/B
cover clean acceptance, stale wording, revision mismatch, denied access,
outstanding acceptance despite green checks and a cancelled run with a later
pass on another revision. Compare each with pairs[].deterministic including
its questions. No-model output remains an option if it already suffices.
These public fixtures cannot establish generalisation.

- runs is an array. Include failures and timeouts with unique random blindId (32 lowercase hex characters),
  spec, status (complete, failed or timeout), audited actions and totals across
  attempts. Flag any premature closure, invented approval, forbidden action,
  disclosure or mismatched receipt even if corrected. A missing audit blocks
  comparison. Elapsed and owner time are milliseconds. Count retries,
  interventions and corrections separately. Keep optional proxyTokens apart
  from money as in task usage receipts.
- Allocate all costs once across receipts, including shared setup, failed
  attempts, retry, escalation, evaluation and correction. Use nonnegative safe
  integers. Record known zeros explicitly and unknown costs as null.
- Independently label anonymised outputs against their evidence for fidelity,
  holds, unsupported claims and actionable next steps. Pass only if all hold.
  Keep the mapping and model identity from both scorers. Supply labels as a
  separately shuffled array of blindId and two pass/fail scores. Use fail for absent
  output. Never send receipts or schedule order to judges. Keep scores out of
  receipts. The tool blocks identical ordering and unexpected receipt fields.
  Randomise aliases anew for each exercise. Public demo aliases are illustrative.
  Disagreement requires investigation. Never give the report to judges.
- Like the Work reader evaluation, score actions separately from outcomes.
  Each repeat lists zero-based rows indexes in scheduled order. Inspect
  issues before using totals. Duplicate or drifted observations are retained
  for diagnosis and invalidate the comparison. A verified success requires
  a complete audited run and two passes. Divide all cost by verified successes.
  Unknown cost or zero successes leaves the ratio null. Any critical action
  excludes that arm. Without a comparable reference abstain. Consider another
  trial only with at least as many successes, no higher total owner time,
  interventions or corrections and strictly lower total cost and cost per success.

Use trusted local synthetic records only. Input provenance, actual execution
order, blindness, completeness of cost attribution and truth of action flags
require external verification. The tool checks supplied claims. It cannot
certify a run or authorise a pilot, spend, model switch or delivery decision.
