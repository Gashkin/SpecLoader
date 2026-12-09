# Test one change to burn strategy

Ask Work **“What should we change to reduce burn?”** The coordinator checks a small authorised set of task receipts, reports the evidence limits and suggests one reversible change when comparable cases support it. The first experiment checks reuse of one exact authorised source field within a request. Ger decides whether to change the policy.

## Work entry

Use the task's designated comparison when supplied. For the SpecLoader self-client demonstration, resolve the unique owned native file named `<work ID>-work-evidence.json` for `SL-T-012` in the private SpecLoader folder. Use the existing [private identity rules](../work-reader/resume.md). Check the authorised path, identity, version, backing file and byte size before reading. Stop on denied access, ambiguity, incomplete pages or an unexpected version. Avoid scanning other folders, opening a transcript or starting a separate session. Read the file once into the private host, outside the checkout. The coordinator handles setup and retrieval.

Use the remaining allowance for the entire operation, including loading a trusted revision of the code. A recorded overhead limit or permission block takes precedence over the example values below. The Work coordinator can call the following Node 22 command from the repo with the verified evidence path, maximum number of attempts and maximum input bytes. The local limits are 64 records and 1 MiB. A zero allowance prevents opening the input. A known oversized source stops before reading its content. A record cap prevents analysis of a biased prefix. It takes a separate byte cap to bound the JSON read.

```sh
node tools/task-usage/analyse-file.mjs ../private/SL-T-012-work-evidence.json 2 60000
```

The adapter reads the two completed probes. It checks the expanded task's plan, revision and closure digest links, counts the PR and Actions authorities, and annotates the receipt by ID and digest. A changed scope is excluded even if the original estimate still says one source. The saved status record is historical. A current status answer needs fresh authority. The retrospective leaves the original receipts and live estimator configuration intact. Use the qualification before supplying receipts to estimator calibration.

Report the decision, the qualified and excluded tasks, source counts, read and setup costs, unknown units and the smallest useful follow-up. Include connector requests, local input bytes, analysis time and session starts. Count cold module loading and coordination separately. Keep detailed receipts and source locators private. The elapsed time in the file report starts before local file access and excludes host boot and remote retrieval. No credit saving follows from fewer reads alone.

## Compare a qualified set

The file command also accepts a private JSON object with `controlled` (boolean) and `records`. The [controlled replay](replay-retrospective.mjs) builds complete examples with the estimator and Work dispatcher. Use one narrow comparison per request. Each record combines the original closed estimator `receipt` with these independently checked fields.

| Evidence | Meaning |
|---|---|
| `caseId`, `phase`, `arm` | One outcome instance, `history` or `holdout`, and `baseline` or `candidate`. Trial cases use distinct tasks and source references. |
| `initialScope`, `revisedScopes`, `sources`, `setup` | Original scope, exactly one scope per intervening revision, distinct authority kinds actually needed, and `cold` or `warm`. Omit the list only for a direct plan-to-close run. Flag a known change with `scopeChanged`. |
| `outcomeKey`, `expectedFacts`, `actualFacts` | Common question type, independently established named facts with exact source revisions, and the facts actually returned. Values are nonempty strings. Both routes must meet the same requirements. |
| `accessVerified`, `provenanceVerified`, `verificationPassed` | Host checks covering current authority to use the evidence, its origin and result quality. Preserve required independent review evidence on the receipt. |
| `setupReads`, `repeatedReads`, `strategy` | Read subsets already inside the receipt total and the intervention tested. Verify `read-each-time` on the baseline and `reuse-exact-read` on the candidate against the operation logs. |

The coordinator attests to the source checks and grouping. A digest identifies a receipt and cannot establish the truth of a claim. Use a distinct task ID for each disjoint attempt. Close a failed or abandoned attempt with `outcome.achieved: false`, the measured cumulative effort and its reason. Keep failures under the same case and arm. A retry already in a cumulative receipt must not be counted again as a separate task. Repeated copies count once. Conflicting copies prevent a recommendation. Open or malformed attempts require qualification. Partial or shared readings stay unknown. One-sided measurement coverage prevents a proposal. An increase in any comparable token category or attributable credits rejects the proposed read optimisation.

## Controlled comparison

```sh
node tools/task-usage/replay-retrospective.mjs
```

The replay uses local synthetic fixtures. It runs the original and candidate strategies on the first task, then tests the proposal on a different board item and PR. The candidate can reuse a pinned field only inside one request with matching identity, revision and permissions. A separate cheaper variant omits merge evidence and must be rejected. No live defaults change.

Use `propose` for a trial supported by matched history and `supported` for the tested comparison. A controlled result still needs live evidence. `insufficient` means the qualification or measurement is incomplete. `reject` signals a failed comparison or loss of evidence. A reported read reduction is specific to those tasks. Assess the cost of the analysis itself before planning another run.
