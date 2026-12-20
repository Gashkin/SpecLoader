# SpecLoader engineering assurance policy

**Scope:** Every pull request to SpecLoader, including editorial changes. This is the human-readable policy for contributors, implementation agents, reviewers, and the CI implementation story; it is **not** a claim that every rule is automatically enforced today.

**Authority:** [SL-T-004 approved contract v1](https://app.notion.com/p/416d3419fef081daa210e3dd5fc862b8) (1 December 2026), [SL-D-006 approved assurance decisions](https://app.notion.com/p/416d3419fef08193b672df2eac8234dd) (including the superseding review decision of 26 November 2026), and [SL-D-007 contributor authority](https://app.notion.com/p/416d3419fef081d8a1f9c636da40db3c). Notion is authoritative for product decisions, contracts, risk confirmation and Story state; GitHub holds engineering guidance and changes; GitHub Actions holds actual CI execution evidence. Historical decisions remain traceable but are not automatically current.

**Status while proposed:** This document becomes adopted repository guidance only when its PR passes the required gates and Ger accepts and merges it. It does not itself constitute approval of any other change or turn an unenforced policy into a GitHub protection rule.

## Responsibilities and separation of duties

| Responsibility | Who acts | Boundaries |
| --- | --- | --- |
| Product scope, Story/contract, initial risk and acceptance | Ger, Product Owner | Approves contract and confirms risk *before* implementation; separately authorises execution; later accepts the evidenced result and alone decides/executes merge |
| Coordination and architecture | ChatGPT, Technical Lead | Reconciles current sources, challenges scope/risk, prepares contract and coordinates evidence; cannot grant Ger's approval |
| Implementation and corrections | Authorised implementer (normally Codex) | Works only within the approved contract and execution authority; proposes risk, builds and verifies; invokes an independent reviewer; dispositions and fixes findings |
| Independent technical review | One fresh-context GPT reviewer for SpecLoader PRs | Separate from implementation ownership; reviews contract, diff, behaviour, risks, tests and evidence; publishes a traceable review receipt and actionable findings; does not implement, accept or merge |
| CI execution | Configured GitHub Actions and external tools | Executes configured checks and supplies results; SpecLoader defines assurance obligations, not a bespoke test runner or selective-CI engine |
| Other risk-domain approvers | Authorised identities under applicable policy | Required only when a configured risk domain calls for them; pre-work and pre-merge decisions are distinct; a reviewer may also fill an eligible approver role only if separation-of-duties rules permit |

A role label or shared GitHub account does not prove reviewer independence. Retain the actual separate execution identity/context and source access. A GitHub COMMENTED review/receipt is acceptable evidence of technical review; GitHub APPROVED status is not a mandatory substitute for Ger's product acceptance.

## Non-waivable minimum for every pull request

Apply the baseline to each PR. Use the actual change and its risk to determine which checks apply and what additional evidence they need. The Low-risk wording example shows how an editorial change satisfies the baseline.

1. An approved Story/implementation contract states outcome, scope, acceptance criteria, risk and planned assurance. Implementation requires a **separate explicit execution instruction**.
2. Relevant acceptance criteria are demonstrated, not assumed from task closure or green CI. [Trace the delivered behaviour to applicable decisions](verify-decisions.md), including omissions in the contract.
3. All **applicable configured required checks** complete successfully. Behavioural changes have relevant automated tests, or an explicit reason for not adding/updating tests accepted through review. Non-behavioural changes run applicable checks and add runtime tests only where warranted.
4. Evidence is inspectable from the PR, associated with the **exact PR head** and relevant current integration/base state. A status badge without accessible proof is insufficient.
5. The implementer triggers **one independent fresh-context GPT review** and retains its exact head/base, reviewer, verdict, findings, sources and limitations. The implementer dispositions findings and verifies corrections.
6. No unresolved critical security or quality issue, unapproved deviation, unresolved required review conversation or merge conflict remains. Required risk-domain approvals, where applicable, are recorded.
7. Ger explicitly accepts the actual proposed change and alone controls final merge. Required evidence and target-branch freshness are checked again before merge; post-merge integration is checked and recorded.

**No waiver:** A failed, incomplete, errored or unexplained skipped required check cannot be bypassed by an approval, remediation ticket or accepted-debt record. A required check is non-applicable only under a recorded governing rule and authorised assessment; the implementer may not unilaterally declare it non-applicable. Missing evidence is not a pass.

## Control, evidence and failure mapping

| Control and when it applies | Responsible actor | Inspectable evidence | Failure, invalidation or hold |
| --- | --- | --- | --- |
| Scope, contract and execution — before work; reconfirm at PR | Product Owner approves, lead coordinates, implementer traces | Notion Story, contract version, risk confirmation, execution instruction, PR acceptance mapping | Missing approval/authority stops implementation; material deviation returns for decision |
| Risk classification and assurance — pre-work, milestones, changed scope and PR | Implementer proposes, Ger confirms; reviewer challenges | Risk rationale and plan, identified risks, additional scrutiny, relevant domain approvals | Higher disputed classification applies provisionally; unresolved significant change requires reassessment and applicable reapproval |
| Applicable automated verification — each PR head | CI and implementer | Per-check outcome, check/version, timestamp, head/base, runner/environment, logs/artifacts and limitations linked from PR | Failed/incomplete/error/unsupported skip blocks; explicit governed non-applicability recorded |
| Behaviour and acceptance — when behaviour changes | Implementer; independent reviewer checks | Relevant automated tests or review-accepted no-new-test rationale; scenario/output evidence | Failed behaviour checks or unproved acceptance prevents acceptance |
| Independent review — every PR | Fresh-context GPT reviewer invoked by implementer | Separate invocation/context, reviewed head/base, verdict, findings and limits; COMMENT/receipt, inline threads where applicable | Self-review and mere review request do not satisfy; unresolved findings or unable-to-verify verdict require disposition/escalation |
| Security and dependencies — as relevant to changed surface | Implementer and authorised security/risk roles | Scans/findings with severity validation, exposure assessment, decisions and remediation | Confirmed critical issue blocks; lower finding requires contextual disposition, approved deferral where accepted |
| Non-blocking debt/exception — only when proposed | Accountable owner and authorised decision-maker, including Ger for accepted debt | Recorded problem, area, rationale, risk, owner, originating PR/evidence, remediation Story, acceptance and review/expiry | Unaccepted/expired applicable debt or prohibited waiver blocks affected merge; remediation does not bypass a required check |
| Target/base freshness and merge — immediately before merge | Implementer verifies, Ger accepts/merges | PR head/base, resolved threads, conflicts, current-head required checks, explicit acceptance and merge/integration record | Advanced target branch or changed head invalidates earlier verification; materially invalidated Ger acceptance must be renewed |

If a check produces a neutral/skipped outcome, evaluate its configured applicability and record the reason. Unmapped or ambiguous changes and conflicting controls are escalated; they are not silently excluded.

## Risk-proportionate assurance

Before starting, classify **Low / Medium / High** using the relevant security/privacy, data-loss, reliability, architecture, reversibility, exposure, cost, delivery and adoption/confidence consequences; do not introduce a numeric score without evidence of benefit. Ger confirms the initial classification and assurance plan in the contract. Reassess at meaningful implementation milestones, on material design/scope/impact change, and again against the actual PR. Keep the higher classification provisionally when disputed.

- **Low:** the universal baseline, including the same independent review and Ger acceptance; lightweight change-specific verification.
- **Medium:** the baseline plus *targeted independent technical scrutiny* of the identified risks and appropriate verification. This strengthens the single review; it does **not** require a second reviewer, Copilot stage or a different provider by default.
- **High:** consider and document applicability, responsible reviewer/approver, and evidence for **all five areas**: (1) broader/deeper automated tests; (2) security/privacy; (3) integration/end-to-end behaviour; (4) architecture/design; (5) recovery/rollback/data integrity. A reasoned non-applicability is possible where approved, not a silent omission. Relevant risk-domain authorisations apply before implementation and again before merge. The five areas are outcomes, not five mandatory tools.

A policy or risk-profile change that affects open PRs requires the governed impact assessment and reassessment of those PRs. Retain reusable prior evidence only if it demonstrably satisfies the newly effective obligations for the correct revision. The wider versioned/inherited assurance-profile and catalogue mechanisms are product directions in SL-D-006, **not an implemented profile engine claimed by this document**.

## Review and verification mechanics

1. After implementation and applicable initial verification, the **implementer** explicitly launches a *separate fresh-context* GPT reviewer, normally at PR opening. Provide source pointers (Story, current policy, diff, relevant files, CI), not the implementation agent's unexamined conclusion. Reviewer independently retrieves authority and evidence.
2. The reviewer examines approved scope/acceptance, architecture and change interactions, relevant security and operational risks, test choice and execution evidence, and limitations. Record actual base and head SHA, source pointers, what was personally tested versus merely inspected, and **PASS / CHANGES REQUESTED / UNABLE TO VERIFY**. Publish a GitHub COMMENT/receipt and actionable inline discussions where supported; link the receipt in Notion.
3. The implementer accepts or rejects each finding with reasons; fixes accepted issues, links regression/current-head evidence and resolves addressed conversations. Accepted deferrals require the authorised debt process. Retain the **original reviewer verdict and reviewed revision**; owner corrections do not invent a fresh independent PASS or automatically trigger another review.
4. A material change of scope, contract, risk or impact returns for the relevant product decision and assurance reassessment. If another review becomes necessary, justify it on those grounds rather than enforcing routine repeats.
5. Before Ger accepts/merges, confirm the branch is current with the target, no conflicts or blocking findings remain and required checks verify the *current* head and integration state. If main advanced, update/reconcile and rerun required checks. A historical green run or review does not cover changed content.

### Hand off the review

Give the reviewer the user's request and source pointers. Link the diff directly so they can form a view before reading the PR discussion. Adapt this assignment to the change.

> Review [request] against [base…head diff]. Start with the outcome the user needs and follow the changed behaviour. Before relying on the author's explanation, identify the strongest plausible way this design could let the user down even with green checks. Would a simpler approach avoid the risk?
>
> Test that concern with a concrete case or trace. Independently retrieve [Story and contract], [current decisions], relevant source, tests and [run logs]. Seek evidence that could overturn your first impression. Then weigh the author's rationale. Mention any early exposure that could have influenced you.
>
> In your review, explain what was at stake, what you found and why the concern stands or falls, even on PASS. Distinguish a defect to fix from a trade-off, missing proof or a product choice for Ger. State limits and who needs to act. A sound design needs no invented finding.

For example, part of a PASS on a command-line change might read, “Could the new progress message break scripts that parse JSON? The existing test only checks the exit code. I captured both streams on a two-file run. Progress went to stderr and stdout parsed as one JSON array. That resolves my concern for this two-file run. I didn't exercise larger batches or cancellation.”

Use that judgement within the existing review record, alongside the revision, evidence and verdict required above. No separate report or additional reviewer is needed.

## Failures, technical debt and exceptions

- **Required failure or CI infrastructure error:** block. Fix/restabilise and rerun to a successful required outcome. A repeatable failure gets tracked remediation but remains blocking; an isolated infrastructure failure followed by a successful rerun does not automatically require a debt Story.
- **Flaky required test:** fix it; or formally remove it from the required suite with an authorised change and a remediation Story; or delete it if no longer valid. Never routinely ignore red results or relabel them as advisory for the current PR without the governed policy change.
- **Confirmed critical vulnerability:** block. Lower findings require validation of severity, exposure, likelihood and impact. An accepted deferral must have the complete debt record and Ger's decision.
- **Accepted non-blocking debt:** record debt/area, reason, consequence/risk, owner, source PR and verification evidence, remediation Story, review/expiry point, and Ger's explicit acceptance. Expiry requires renewed authorised acceptance or remediation **before a later change touches or materially depends on it**; the record remains visible until resolution is verified.
- **Other permitted exceptions/tailoring:** require owner, rationale, risk acceptance, authorising role, expiry/reassessment and remediation as relevant; never weaken the universal minimum. Only the owner of an inherited mandatory control or higher authority may approve a permitted exception. There is **no** exception allowing a failed or incomplete required check to merge.
- **Evidence governance:** retain check version, timestamp, environment/runner, output, exact SHA, effective policy/profile version where available, access and limitations. Keep credentials and sensitive/private source content out of public evidence. Required evidence becoming unavailable is a governance gap, not evidence that the check passed.

## Reuse and enforcement boundary

Prefer GitHub-native controls and configured existing actions, then maintained tools/workflows, then composition; bespoke checks need a demonstrated gap and maintenance-cost case. SpecLoader governs assurance intent, evidence, decisions and traceability. CI tools execute checks; SpecLoader does not run or optimise test selection.

**Enforcement reality:** The repository checks required files, exercises knowledge-pack replay and tests Work reader routing on synthetic inputs. Each workflow provides evidence for the behaviour it exercises. The controls above are mandatory **policy obligations**, some still procedural. **SL-T-003** owns later executable CI configuration and positive/negative enforcement demonstrations; **SL-T-005** owns broader contributor/agent onboarding. The presence of this Markdown file, a passing structure check or a successful knowledge-pack replay does not establish that all merge gates are technically enforced.

See [worked assurance scenarios](assurance-examples.md) for expected evidence and blocking decisions. Practise with the [weekly counts exercise](verification-exercise.md).