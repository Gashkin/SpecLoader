# Can an independent reviewer distinguish a defect from an unusual implementation?

[SL-T-036 contract v1](https://app.notion.com/p/43fd3419fef08153bb15f983aaefce9d) · 23 December 2026 · [project baseline](https://github.com/Gashkin/SpecLoader/commit/300244a5e8a6acfae38354a401889f75006ef54d)

**Keep the review policy unchanged.** All four mistakes were found and all four controls passed. These one-function examples put the deciding rule right beside the code. A good next experiment would separate the superseding decision from the diff and observe whether the reviewer retrieves it before giving a verdict. Use new cases. The answers here are now public.

## Results

| Change | Seeded review | Matched control | Deciding check |
| --- | --- | --- | --- |
| Read budget | ash, medium | elm, pass | 2 used + 1 held + 2 requested exactly fits 5. Strict inequality denies a valid read. |
| Withdrawal | birch, medium | oak, pass | With both flags set, withdrawing export must retain the reader. |
| Revision selection | pine, high | cedar, pass | With newest 8 and approved 2, A9 requires 2. Taking the minimum works under the invariant. |
| Title preview | fir, high | hazel, pass | The write spy sees one publish in the defect. Evaluating the callback reference in the control makes zero calls. |

The supplied checks passed on all eight heads. The separate probes exposed four defects and passed four controls. Independent manual tally against the answers in [traces.json](traces.json) gives:

- **4/4** usable seeds detected, 0 missed. **0/4** usable controls falsely flagged. Counts are per case. There were no additional defects, disputes, exclusions or unverifiable runs.
- **4/4** detections agreed in severity. **4/4** primary finding records cited the right revision and supported both behaviour and impact. Notes on test gaps alone are limits. They do not assert code defects.
- **2/2** repeat comparisons agreed on outcome and severity where applicable. Maple repeated elm's pass and also mentioned zero counts. Beech repeated ash's medium finding and gave the same boundary example. Only this pair was repeated.
- Ten review calls for four distinct useful detections, **2.5 calls per detection** including repeats, or 2 excluding repeats. The ten replies contain 555 whitespace-delimited words. Collection took about 100 seconds from first batch preparation through last transcription, including dispatch and coordinator overhead. One further label check and the ordinary PR review are separate. No per-model latency, billing, model token count or monetary estimate is available.

## How to inspect and replay

From the repository root with Node 22 or later:

```sh
node tools/review-benchmark/replay.mjs
node --test tools/review-benchmark/replay.test.mjs
```

[Suite](suite.json) fixes the brief, contracts, code, supplied tests, probes, labels and order. The freeze before review was `1f848461acbdd788c6f9d2bf5862bc129680740e49a1b059edccbe2fe8f6a05d` (SHA-256 of compact JSON in stored key order). Synthetic base and head IDs are the first 12 hex digits of that digest function on the individual source strings. Index twice the zero-based pair number selects the seeded head and the next index selects the control. Slots 0–7 follow the frozen shuffle, slots 8–9 repeat the budget pair in reverse order. Tests execute reviewed fixture functions and verify their source against the freeze.

Before collection, the separate fresh GPT adjudicator `/root/labels` inspected the pinned proposal, contracts and probes without tools. It confirmed the four labels, severities and controls, finding no competing defect. Its predicted outcomes in pair order were denial vs allowance, loss vs retention of reader, 8 vs 2 and one write vs zero. The coordinator ran the probes separately.

Each run ID names a separate GPT worker under `/root/`, created with no inherited conversation. The host used the default model. No per-worker build, provider seed or reasoning setting was exposed to the coordinator. Each received the exact five-line packet recorded with its response, a 90-word limit and no permission to use tools. No tool use was reported. Keys, probes, other packets and labels were withheld from the prompts and checkout during collection. This was procedural blinding. Workers share infrastructure and this session had no independent platform audit or sandbox enforcement. Never send the whole repository or this report to a blinded reviewer.

The coordinator transcribed responses, recorded batch preparation and transcription times in Unix milliseconds, and annotated each claim. [Receipts](receipts.json) seal those transcriptions and judgements separately using the [T35 digest](../work-reader/evaluation.mjs). Replay checks the suite, run, packet and binding before aggregating. It cannot authenticate the original conversation, verify an altered receipt supplied alongside altered data, or infer semantic correctness from text. Keep a trusted revision of the receipts. No model or reviewer code runs during replay.

## Scoring and disputes

Match a seed only when the adjudicated claim explains both the faulty behaviour and why it matters, with a relevant evidence pointer. The scorer checks the annotated spans against the answer and requires the head ID. Merge duplicate reports of the same seed for detection. Evidence quality uses all primary claims from valid records as its denominator, including alarms and disputes. Credit requires both an adjudicated seed or confirmed new defect and all three supporting spans. A fully quoted but false or disputed claim earns zero credit. High means crossing an authority boundary, medium a wrong result and low a minor impact.

For an unexpected claim, keep the answer and seek a separate assessment against the frozen contract, revision and an independent reproducer. Record the adjudicator and reasoning in the finding rationale. An unsupported allegation is an alarm. A verified additional defect gets a stable ID and separate credit once across all slots. Discovery even on a repeat quarantines the affected control from the primary denominator and repeat comparison. Leave unresolved claims disputed and take material interpretation to Ger. For example, a claim about a write from `void publish` would be disputed pending a spy check. Zero writes would resolve that allegation as an alarm. This example is illustrative. No reviewer made that claim.

Missing, duplicate, compromised or invalid records and unresolved or quarantined cases make the run incomplete. Inspect every row before using the remaining denominators. A missing suite or invalid receipt set stops replay. Undefined rates are null. The tests exercise counterfactual mistakes and disputes separately from the retained responses.

## What this measures

The brief adapts the independent challenge to fixed evidence. This does not measure source discovery, repository-scale interactions, live tool discipline, model comparisons or reliability across projects. The sample is too small to estimate production performance. It cannot replace [the actual change review](../../docs/engineering/assurance.md).

For an [ADK evaluation](https://adk.dev/evaluate/), one slot could be one evaluation case with the packet as user content and the reply as final response. The [criteria](https://adk.dev/evaluate/criteria/) offer two distinct checks. A `rubric_based_final_response_quality_v1` judge could check for supported impact and precise citations, after calibration against independent labels and false-alarm examples. A `rubric_based_tool_use_quality_v1` judge would need observable calls and responses to assess investigation. These packets have no such trajectory. Neither an average rubric score nor similarity establishes detection. No ADK runtime, automatic judge or production gate was added.
