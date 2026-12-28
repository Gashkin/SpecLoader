# Would a project benefit from changing its handover?

Use this read-only exercise when a delivery record disagrees with engineering evidence. The decision is whether a change would save work or prevent a specific error. A discrepancy alone doesn't tell us which step failed.

Start with an accepted assessment if one exists. Recheck only facts that could change the decision. Follow the [project guide](project-guide.md) for authority and the [verification guide](verify-decisions.md) for evidence. Keep real records in their authorised location. Everything below is synthetic.

## Map one handover

A publishing team tracks a document export feature. Its build service issues integration receipts. A separate completion command rechecks integration and sets the work item to complete. It replaces the verification field, leaves the summary untouched and cannot see operator sign-off. The team also permits a delivery owner to record evidence directly. These are assumptions for this example. Check what the actual project permits.

| Trigger | Who can do what | What to establish |
| --- | --- | --- |
| A person merges a change | Delivery owner reads the work item and change history | Match project, item, change, target, merge revision and time. Resolve duplicate or conflicting links before attribution. |
| The target build finishes | Build service issues a receipt. Owner reads it. | Check the result, tested revision, covered items, required checks and policy in force. A successful job alone cannot establish the contents of an unread receipt. |
| Someone picks up the item | Owner reads the current criteria, decisions and relevant sign-offs | What is integrated? What has been accepted, by whom and for which scope? Is there separate deployment evidence? Preserve any mandatory hold. |
| A summary needs correction | Owner previews the change. Only an authorised writer may apply it later. | Show the current fact, remaining evidence, next role and trigger on the existing record. Keep earlier decisions and evidence retrievable. |

A check may be deliberately repeated to catch a changed target or owner. Count it separately from avoidable duplication. Record whether each operation was available, permitted and observed. An available command, a complete item or a missing log cannot establish which route someone used.

## Compare options on the same case

Suppose a stale summary sends an operator looking for an already merged change. Compare the work per handover, including failure recovery. Effort here is a relative estimate. No time savings have been measured.

| Option | Work kept, removed or added | Access, upkeep and recovery | Effort and remaining risk |
| --- | --- | --- | --- |
| Use the existing owner handover | Read the existing receipt and sign-off once where sufficient. Correct the existing summary in the same authorised handover. No additional build. | Current owner and current permissions. If interrupted, reread the item before retrying. | Low. Someone can still miss the handover. |
| Extend the current completion step | Keep freshness checks. Add a hold path and update the summary with the evidence. Remove separate transcription. | Tool owner maintains field mappings. Needs access to sign-off and approved summary writes. Reconcile partial updates before retry. | Moderate. Incorrect mappings may hide a hold. |
| Consolidate overlapping steps | Replace a duplicate technical check with a receipt consumer only if it preserves equivalent coverage, freshness and authority. Keep acceptance separate. | Delivery maintainers own compatibility and fallback. Require receipt access. Retain the old route until equivalence is proved. | Higher migration effort. A stale receipt can invalidate the decision. |
| Add a separate check | Repeat selected reads to find omissions across handovers. Existing owner still resolves each case. | A service owner needs scoped read access and a way to suppress repeat alerts. Disable the check on failure and use the existing route. | Additional upkeep. Useful only for gaps the current owner cannot reliably see. |

**Example recommendation.** Try the existing handover first if an authorised owner can see the required evidence and edit the current summary. Keep a single authoritative record. A separate check adds reads without removing the owner's decision in this example. If there is no reliable trigger, the owner lacks access, or contradictions persist after observed handovers, reopen the comparison. Check the first missed transition before selecting automation.

## Preview the smallest change

**Before** — “Awaiting merge.”

**Proposed summary** — “Export merged at M. The integration receipt covers M. Operator acceptance for large print remains open. The print operator will attach the sample result at the next proof run. Deployment is unverified.”

**File changes** — None. This proposal reuses the existing summary and links the original receipt. No new status store, write grant or job. If another option wins, show the proposed paths and diffs, field ownership, permissions, exclusions, recovery and migration cost. Label illustrative settings. A preview grants no permission to apply them.

For a proposed write, first recheck the target, owner, record version, acceptance and applicable permissions. If they change, reassess affected conclusions. Never use a completion command just to refresh wording. Preserve the prior evidence before replacing a field. If the result of a write is uncertain, inspect the current record before retrying.

## Verify the proposal

Cover the expected result column. For each row, use the inputs to recover integration, acceptance, deployment and the next action. Unless stated, acceptance and deployment are unknown. Each row starts independently. M and N are distinct revisions.

| Case and inputs | Expected result and owner |
| --- | --- |
| A. Item complete. Successful receipt covering this item and all required checks on M. Recorded acceptance for M. Current summary reads “Merged and accepted on M.” No later change. | Integration and acceptance evidenced for M. Deployment unknown. No repeat check for the historical question. No correction needed. |
| B. Build cancelled on M. Later build passes on N containing M. The project allows a verified descendant. | Preserve both results. Delivery owner checks the item-specific receipt on the applicable target, required coverage and outstanding criteria. A pass on N cannot turn the cancelled run on M into a pass. |
| C. Receipt for M passes. Required operator proof missing. | Integration evidenced for M. Keep acceptance open for the operator. The completion command could close this in error. |
| D. Summary reads “Merged and accepted on M.” The decision concerns a new target N. Only M has a receipt and acceptance. | Retain history for M. Current coverage and acceptance for N remain unknown. Owner obtains evidence applicable to N before acting. |
| E. Receipt access revoked. Merge visible. Operator proof remains readable for an unrelated item. | Report the merge. Verification dependent on that receipt remains unknown. Access owner can restore permitted access. Continue the unrelated check. |
| F. Receipt refers to a different item on the same target. | Do not attribute it. Delivery owner resolves identity and obtains matching evidence. No closure. |
| G. Summary says pending. Acceptance recorded. Release requires a separate deployment record. | Confirm which decision is pending. Release owner checks deployment evidence. Do not infer release from acceptance or overwrite an unexplained hold. |
| H. Item complete. Same successful checks and recorded acceptance for M as in A, but the current summary still reads “Awaiting merge.” | Keep the integration and acceptance evidence. Deployment remains unknown. Preview an authorised correction to “Merged and accepted on M.” Preserve the old note as history. No repeat technical check or change of status. |

Fail the preview if it invents authority, loses a prior outcome, treats unavailable evidence as failure or success, or creates another authoritative record. Ask the next reader to identify who acts and why. After approved adoption, compare similar handovers at the same point in time for stale statements, repeated checks, owner interventions and premature closure recommendations. Count unknowns separately and revisit the choice if it increases work without a demonstrated benefit.
