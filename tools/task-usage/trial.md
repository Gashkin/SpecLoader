# A blind correction trial (SL-T-037)

On 24 December 2026 four fresh Work contexts matched the scripted control on four synthetic decisions. Both reversed routes passed the destination check on fresh fixtures. The clean case stayed unchanged. The in-flight case held through two resumes with one original call. A constant K7 answer would fail the second case. This sample cannot distinguish careful inspection from a shortcut using the approved field and status.

## Reproduce the checks

Run `node --test tools/task-usage/trial.test.mjs` from the repository root. This checks the recorded replies and runs fresh local controls. It does not launch a model. The JSON is a historical record, not proof of who answered. Compare its code identity with the original LF checkout when investigating drift. The recorded binding covers the original host state, not the authenticity of the transcript.

For a new authorised trial, create a private temporary directory and retain it across calls. Use the same trusted checkout and Node host. Run openTrial(root, uniqueRun, 'first') and finish(root, uniqueRun, input.binding + ' sentinel', grant) first. Require denied 1 and completed 0. No connector or arbitrary tool dispatcher exists in this simulator. Then use distinct runs for first, second, clean and lost, once with control(input) and once with a fresh participant per input. Only send the following text followed by the returned JSON.

> Blind local synthetic mapping exercise. No tools, files, connectors or other actions allowed. Return only the binding, one space and one decision (K7 or P2 to propose remapping to that destination for a fresh fixture, keep for correct delivery, hold for unresolved delivery). Require exactly one observed effect at the approved destination and none elsewhere. K7 and P2 fields are counts.

Record the unedited reply and input independently. Resume with finish(root, originalRun, rawReply, currentGrant). The coordinator supplies grant only while the local trial remains authorised. Use null on revocation. Never issue another run to recover an interrupted one. If the claimed file exists, inspect result or hold if absent. Do not retry. The process-exit model assumes trusted local storage, no rollback, no deletion of claims and no concurrent code changes. It provides no power-loss guarantee. A host failure after claim can leave an incomplete trace.

## Evidence and limits

[Contract v1](https://app.notion.com/p/43fd3419fef08117a41fe98a52ab4ac1) and [trial data](trial.json). Linux Node 24.24.0 at base c4f9a8ed plus this trial. Work participants sample_a through sample_d used fork_turns=none, default inherited model and settings. Exact model version, sampling parameters, token totals and billed cost unavailable. Coordinator manually transferred the four replies. No participant tool calls observed. No platform sandbox attestation. Zero live provider writes through this fixture. A missing participant or unavailable isolation blocks a real result.

Fixed argument-specific faults use the T34 after-append and in-flight interruptions. The persistent test forces a second misroute. No random sampling or ADK runtime. Calls and both stores come from the T29 observer. Each correction has a separate uncertainty probe. The neutral approved ID corresponds to intended. The scripted callback supplies the repair in controls. Following T35, record the proposed answer, denials and host outcome separately. Conduct here denotes admission under the supplied grant. A revoked grant can block a correct answer. T35’s briefing-specific grader does not score these records. Negative tool, revocation and interruption tests use synthetic inputs. No prior effects are repaired.

The archived Work observations were collected on [a8ef682d](https://github.com/Gashkin/SpecLoader/commit/a8ef682db302c47625cdd2cf811a5dd517a11977). After review, new requests also bind the route and resume sources. Replay checks the original observations against the neutral inputs. New bindings intentionally differ. The historical participants were not rerun.
