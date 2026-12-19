# Find the right source and next action

Start with the request and, when available, its exact **Work ID** (for example, `SL-T-005`). When you need the live Story, open the authorised SpecLoader Notion project and select **SpecLoader — Delivery Board — Epics, Stories & Sprints**. Match the Work ID and title. Read the relevant field or decision, including later corrections. If access fails or two records appear current, identify what you cannot verify and pause the affected action.

## Follow the request

| Request | Where to start | When to stop |
| --- | --- | --- |
| Check a fact | Use current evidence or read the specific Story field, PR or run. See [agent routing](../../AGENTS.md). | The evidence answers the question. |
| Find applicable decisions | Give the agent the intended change. Follow the [decision lookup](decision-lookup.md) for existing, new or unknown paths. | Explain what applies, what remains uncertain and which actions depend on it. |
| Brief or refresh | For a released briefing, start with the [Work reader entry point](../../SpecLoader_Work_Reader_Setup.md). Follow its exact lookup and access rules. | Report the capture date, sources opened and gaps. If setup or mapping is unavailable, report that limit. A briefing grants no execution authority. |
| Refine | Pin the [role briefs](../../specs/05-delivery/role-briefs/README.md) to the revision in use. The lead can request a bounded challenge. | Record the proposal and outstanding decision on the Story for Ger. |
| Execute | Check the current contract, scope, acceptance criteria, risk confirmation and Ger’s separate instruction to execute this Story. | If Ger says “execute” while the contract is still proposed, surface the missing approval and stop before editing. A Ready status alone also leaves execution closed. |
| Resume | Follow the [resume guide](../../tools/work-reader/resume.md). | Recheck the claims needed for the next action against their owners. |

## Trace a decision

**Notion** holds product decisions, priorities, Story state and contracts. Ger owns scope, approvals, acceptance and final merge. Follow the Story’s linked decisions into the **Requirements and Architecture Working Register** by ID or topic. Check status and supersession before relying on an older entry.

**GitHub** holds specifications, architecture decision records (ADRs), code, tests and engineering guidance. Follow linked paths at the relevant commit. If no ADR is linked, search the repository by topic and decision ID. Check whether a record is accepted, provisional or superseded and whether it covers this change. Use the [decision lookup](decision-lookup.md) to check that judgement against the task and current evidence. If unclear, take the evidence to the technical lead and refer unresolved product decisions to Ger. A proposal cannot fill a missing approval.

## Contribute and verify

ChatGPT coordinates as technical lead. Codex is the default implementer. Neither role grants permission to act.

For authorised work, start a short-lived branch from current `main`. Keep one Story per PR by default. Link the Story and map its criteria to the diff, checks and demonstration. Keep private captures, setup details and secrets out of public evidence.

Use the [engineering assurance policy](assurance.md) for role boundaries and review, including the SL-D-006 decision that supersedes the older Copilot sequence. The implementer invokes one independent fresh-context GPT reviewer, records the verdict and verifies corrections. See the [worked examples](assurance-examples.md) for evidence and blocking cases.

**GitHub Actions** holds run evidence. From the PR’s Checks tab, open the relevant jobs and logs. Match the tested revision to the PR head and current base. A workflow file describes intent. Only the run shows what executed. Missing or failed required checks block merge. Bring the evidence to Ger for separate acceptance and merge decisions.
