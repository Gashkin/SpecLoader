# Applying the SpecLoader assurance policy

These are **reasoned examples**, not reports of executed checks, independent reviews or successfully enforced GitHub rules. They illustrate the approved [SL-T-004 implementation contract](https://app.notion.com/p/416d3419fef081daa210e3dd5fc862b8) and the [engineering assurance policy](assurance.md). Change classifications and specific configured checks below are **scenario assumptions**; real changes require a confirmed contract/risk assessment and their actual PR evidence.

## 1. Documentation wording only — Low risk (example)

**Change:** Correct a spelling mistake in a non-normative contributor note. No source, configuration, policy meaning or running behaviour changes.

**Before work:** Story/contract identifies this limited scope, Ger confirms Low risk, and a separate execution instruction is recorded.

| Area | Expected evidence and decision |
| --- | --- |
| Tests/checks | Run all applicable existing configured PR checks. Document why adding runtime tests would provide no meaningful evidence for a purely editorial change. A code-unit-test suite is not automatically mandatory for an unrelated typo. |
| Source/meaning | Diff and source review show the wording does not alter policy meaning, authority or navigation. Inspect any affected links. |
| Independent review | One separate fresh-context GPT reviewer checks scope, meaning, diff, applicable checks and evidence; retains exact head/base and a COMMENT/receipt. |
| Failures/authority | Missing required check, broken link material to the outcome or an unapproved deviation blocks. Ger separately accepts and alone merges after current-head/base verification. |

**Expected outcome:** Eligible for acceptance *only after* actual verification and independent review. This example does **not** make every documentation change Low risk: altering an assurance rule, as in SL-T-004, can be Medium or higher because of its governance impact.

## 2. Behavioural task briefing — Medium risk

**Change:** Modify task-briefing retrieval so the reader selects current, authorised evidence and marks superseded conclusions correctly. Incorrect behaviour could omit constraints or misstate approval authority.

**Before work:** Approve the behavioural contract and scenarios; Ger confirms Medium risk with targeted evidence-traversal scrutiny. The implementer receives separate execution authorisation.

| Area | Expected evidence and decision |
| --- | --- |
| Tests | Automated scenarios for exact-ID routing, relevant evidence inclusion, missing/unavailable source handling, superseded decisions, private-source denial and no invented approvals. Negative tests challenge omissions and authority leakage. |
| Applicable checks | All configured relevant tests and repository checks at the actual PR head, with run IDs/logs/runner/check versions; explain any non-applicable checks under approved rules. |
| Independent review | One fresh-context GPT reviewer independently inspects changes, contract and checked evidence and focuses extra scrutiny on false confidence, omitted context, privacy and traceability. No automatic second reviewer. |
| Acceptance | A failed required scenario **blocks** despite a remediation ticket, an otherwise green structure check or a favourable review. Owner repairs, reruns and dispositions findings, then Ger may separately accept. |

**Expected outcome:** The review can conclude PASS only on what it actually inspected/tested; it is not acceptance. Missing proof can produce UNABLE TO VERIFY, requiring resolution before progressing.

## 3. Authorised repository-writing capability — High risk

**Change:** Allow a SpecLoader capability to make repository updates on behalf of an authorised project actor. A mistaken write could corrupt project history, expose data or bypass permissions.

**Before work:** The initial contract must explicitly identify the High risk, write scope and operation-level permissions, project authority, relevant risk-domain approvals, assurance plan and recovery boundaries. Ger confirms before any implementation. Risk-domain approvers, where required, must act both pre-implementation and pre-merge; an AI review is not an approval substitute.

In this example, the project assigns write-permission and data-handling decisions to its security owner, and rollback decisions to its repository owner. A real contract records its own authorised role assignments. Ger confirms the plan before execution and decides acceptance after reviewing the evidence. The independent GPT reviewer examines the evidence across all five areas.

| Applicable area | Evidence owner and expected evidence | Additional domain approval in this example |
| --- | --- | --- |
| Broader automated tests | The implementer supplies results for permitted and denied writes, conflicts, retries and partial failures. | No additional domain approval. The reviewer checks that tests cover the agreed risks. |
| Security and privacy | The implementer records identity, write scope and private-data handling, with evidence of a denied operation. | The security owner approves the permission boundary before execution and confirms the delivered permissions and evidence before merge. |
| Integration | The implementer records a permitted write, read-back and failed write on the authorised test repository. | No additional domain approval for the test. The security owner's approved permission boundary applies. |
| Architecture and design | The technical lead records how the design preserves project authority and delegates Git operations. | No additional domain approval. The reviewer checks the design against the contract. |
| Recovery and data integrity | The implementer records the starting state, partial failure, retry and verified recovery. | The repository owner approves the recovery plan before execution and evaluates the recovery evidence before merge. |

**Expected outcome:** Every area has an explicit applicability judgement, owner/approver and evidence or authorised non-applicability. Merely listing the five headings is not proof; a missing material area or approval blocks acceptance. The independent technical review remains separate from Ger's final decision.

## 4. Required check fails; security warning and debt coexist

**Change:** A normal PR has (a) a failing configured required test, and (b) a lower-severity library warning assessed as non-critical in its actual exposure context.

| Condition | Disposition | Can PR merge now? |
| --- | --- | --- |
| Required test red and reproducible | Fix and rerun; track remediation if persistent | **No**. Tracking does not waive it |
| CI runner unavailable or dependency download error | Restore verification and rerun | **No**. Incomplete is not success |
| Required check neutral/skipped with no policy non-applicability | Obtain explicit authorised applicability assessment or run required check | **No** |
| Confirmed critical security vulnerability | Resolve critical issue | **No** |
| Lower finding, validated as non-critical, with genuine non-blocking debt | Record owner, risk, exposure, rationale, originating PR/evidence, remediation Story, review/expiry and Ger's acceptance | Potentially **yes**, but only after every mandatory gate passes |
| Transient runner failure followed by documented successful rerun at current head | Retain run history and successful evidence; investigate recurrence | Not independently blocking; no automatic remediation Story |
| Flaky required test | Fix; or change required suite by authorised policy process with remediation; or delete if invalid | Still **no** while the required suite fails |

**Expected outcome:** Even fully documented accepted debt cannot convert a red required check into a pass. If accepted debt later expires, any future PR touching or materially depending on it needs authorised renewal or remediation before merge. The debt record is not silently closed.

## 5. Review passed, but the PR and base change afterward

**Initial evidence (illustrative, not actual SHAs):** Reviewer independently reviewed head H1 against base B1, issued PASS and recorded the original finding set; configured checks passed at H1/B1.

**Later events:** The implementer corrects a documentation link (head H2), and another PR advances main to B2 before the proposed merge.

1. Preserve the reviewer receipt as **review of H1 against B1**. Never rewrite its SHA, verdict or scope to claim it reviewed H2 or B2.
2. The implementer documents the H2 correction and finding disposition. Check whether the change materially alters scope, risk or product acceptance; if so return for appropriate approval/reassessment.
3. Reconcile/update against B2. Re-run all applicable required checks against the resulting current PR head/integration state; link new actual outcomes.
4. Resolve all required review conversations and confirm no conflicts or blocking findings. An original UNABLE TO VERIFY or CHANGES REQUESTED verdict must have explicit disposition; never treat it as PASS without evidence.
5. The approved 26 November review policy **does not automatically require a second independent review** of ordinary owner corrections. A material scope/impact change may require a separate new decision, including review if substantively warranted, but not a rote rerun.
6. Ger explicitly accepts the actual current change before merge; renew acceptance if the relevant scope or evidence invalidated it. Only Ger merges.

**Expected outcome:** Neither the old green CI run nor the old independent review proves later content. The original reviewer evidence remains accurate; owner verification and current integration evidence are mandatory.

## 6. Applying the policy to SL-T-004 itself

SL-T-004 is classified **Medium** by Ger because engineering governance instructions can affect future assurance, even though no runtime behaviour is introduced. Its actual PR is expected to contain only the policy, this examples document and a compact root README link. It must not change workflow YAML, runner settings, GitHub permissions, protections or tools.

Acceptance evidence to collect on the **actual** PR:

- Confirm policy text matches the currently authoritative D-006/D-007 decisions, particularly the 26 November replacement of the Copilot/bootstrap/approving-review mechanism with one fresh-context GPT review and owner disposition.
- Check every control's applicability, evidence source and failure outcome; check the five scenario types above including expiry/debt and changed head/base.
- Inspect Markdown navigation from the root README and between policy/examples.
- Run all applicable configured checks, including repository structure, knowledge-pack replay and Work reader routing. Record whether each checked out the PR head or the integration revision. A green check does not validate policy semantics.
- Have the **implementer trigger** one separate fresh-context GPT independent review of contract, change, technical risks and actual evidence; retain reviewed head/base, verdict, findings, limitations and disposition.
- Reconcile target-branch freshness, obtain Ger's separate acceptance/merge, then record actual post-merge integration evidence.

**Current enforcement boundary:** [SL-T-003](https://app.notion.com/p/416d3419fef0813da42bf420cc317727) is responsible for introducing applicable CI enforcement and proving positive/negative cases. These examples test reasoning and intended outcomes, **not** automated enforcement.