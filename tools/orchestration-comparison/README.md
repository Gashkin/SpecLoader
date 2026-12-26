# SL-T-038 — Interrupted workflow comparison

Baseline main 682b367a demonstrated T37 with manual transfer. Scenario: approval alone dispatches nothing. Current authority permits a write whose acknowledgement is lost. Resume reconciles independent destination evidence. Second resume with revoked access denies operations. Unknown evidence holds. Confirmed absence permits retry only with current authority and duplicate protection.

## Comparison

| Route | Documented role | Limits and cost |
|---|---|---|
| Current coordinator | T37 simulated decisions, manual transfer | Host must implement durable transfer and reconciliation. Lowest incremental infrastructure. |
| Google ADK | Graph functions and agent steps, resumable sessions | Replay can repeat tool execution. Host must enforce authority and effect identity. Check Python/Node feature parity before deployment. |
| OpenAI Agents SDK | RunState and tool approval interruptions | Persist state securely and recheck permissions at dispatch. Agent history alone cannot prove destination effects. |
| LangGraph | Interrupts, thread IDs and persistent checkpoints | Nodes can replay. Durable checkpoint storage adds operational work. Keep external effects idempotent. |
| Temporal | Durable workflow history and retried activities | Activity retries require idempotency. Service operation and deployment add cost. Can complement an agent runtime. |

## Recommendation

Keep authority, effect identity, destination reconciliation and audit in SpecLoader. Compare the current coordinator and LangGraph for T39 because checkpointing directly addresses transfer. Retain proposal-only agent use as an option. Reconsider Temporal if long-lived distributed execution becomes necessary. No provider selected. Exit by retaining the host contract and replacing the adapter.

## Evidence and limits

The adjacent Python probe tests host policy with synthetic destination state. Run python3 probe.py. It does not execute any framework, simulate concurrency or prove exactly-once delivery. A set supplies duplicate protection in this model only. Framework capabilities above are documentation claims. Versions and production deployment costs remain unverified. No production integration or credentials used.

Primary documentation
- https://adk.dev/runtime/resume/
- https://adk.dev/graphs/
- https://openai.github.io/openai-agents-python/human_in_the_loop/
- https://docs.langchain.com/oss/javascript/langgraph/interrupts
- https://docs.temporal.io/activity-definition

## T39 experiment

Run both routes with a persistent destination keyed by operation ID. Kill the worker after destination commit and before acknowledgement. Resume twice, revoke access before the second resume and inspect destination records independently. Repeat with unavailable evidence and confirmed absence. Record framework versions, persistence configuration, audit records, latency and infrastructure costs. Hold on uncertainty. Reject any route that can write after revocation or duplicate an effect.

## Comparison dimensions and deployment assumptions

| Route | Persistence | Permission and audit | Isolation and portability | Operator burden and cost |
|---|---|---|---|---|
| Host | Existing simulated state | Host checks, host logs | Existing Node boundary | Low infrastructure, engineering effort |
| ADK | Session storage and resumability | Host dispatch guard and external audit | Python graph functions or separate service, verify Node parity | Runtime and storage deployment |
| Agents SDK | Serialized run state | Approval interruption plus host guard, export host events | Python or JS adapter, verify parity | State storage and secret handling |
| LangGraph | Persistent checkpointer | Host guard at tool boundary, export events separately | JS graph adapter and storage boundary | Database operations |
| Temporal | Workflow history | Activity guard and destination audit | Worker and service boundary | Service operation and activity deployment |

These are architectural assessments. No production cost measurements or isolation guarantees have been established. Pin package versions and validate documentation against installed releases before the trial. Documentation is unversioned at time of review, so the versioned-source criterion remains open.

ADK mapping uses a deterministic authority function, an agent for diagnosis and a conditional branch for a material scope change. Resume must obtain new authority at the host. Node feature parity with Python remains unverified.

Review disposition: the synthetic probe now discards the acknowledgement and queries a separate destination object. Its uniqueness check is single-process only. It cannot establish atomicity across workers. The T39 trial must test concurrent resumes and persistent uniqueness.
