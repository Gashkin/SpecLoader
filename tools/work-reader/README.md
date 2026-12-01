# ChatGPT Work task briefings (SL-T-007)

**Reader guide v2 · 1 December 2026.** Ask **Brief me on SL-T-004** in a configured SpecLoader Work project. The reader returns the released briefing, its capture date and the evidence available for each claim. Notion and GitHub retain decision authority. A briefing grants no execution authority.

## One-time SpecLoader project setup

1. An authorised curator verifies the immutable T-006 release reference, archive SHA-256, canonical story and exact work ID against the release record. Extract that verified archive privately. Compute SHA-256 for the exact released `seed.json` and `briefing.md` before using any separate working copy. Record all three digests and the pack version in the private lookup. A digest identifies bytes. The curator checks that this release belongs to the task.
2. Maintain one active private reader setup with a stable file ID or immutable reference, explicit setup version, active designation, commit-pinned guide and exact-ID mapping. The [synthetic lookup](example/lookup.json) shows the mapping format. Keep the real lookup, archive and extracts private. Keep the assessor's answer key separately from the reader.
3. Attach the active setup to the existing SpecLoader project and put **both** its stable reference and expected setup version in project instructions. A curator can use the following instruction after substituting real values.

   > For `Brief me on <work ID>`, open the installed private setup with stable reference `<setup reference>` and expected version `<setup version>`. Verify its identity, version and active designation, then use its pinned guide and one exact work-ID mapping. If the record is missing, superseded, ambiguous or mismatched, report which check failed and stop.

   A matching filename, an occurrence in chat history or the newest search result cannot identify the active record. Migrating an older setup requires an authorised curator to derive both file digests from the checked release, issue a new setup version, mark the predecessor superseded, and update the project instructions. An unpinned mapping cannot be used for a verified briefing. The reader never fills missing pins from the working directory it is being asked to verify.
4. Test from a fresh top-level Work conversation with just the work-ID request. The reader handles the configured release and temporary private files. A successful demonstration requires the reader to resolve them without Ger supplying a path or selecting a pack. Record the platform and test mobile separately.

## Reader procedure

- Check the installed setup identity and version before opening a release. Require one exact work-ID match. Unknown or duplicate IDs stop the lookup. A missing permission or missing release must be reported to the requester.
- Retrieve only the authorised archive. Check its digest, the two extracted-file digests, the expected pack version, the seed's claim and source declarations, and the declared digests of accessible excerpts. Invalid release semantics, an integrity mismatch or an unsafe path invalidates the result. Examples include an unknown claim state, a claim referring to an undeclared source, and a supersession chain that never reaches a decision.
- For an accepted release, show the ID, version, capture date, scope, applicable rules, dependencies, open questions and next permitted actor/action. Attach claim and source IDs to material conclusions. Preserve the seed's states (decision, proposal, observed, inference, superseded, unknown) and its qualifications. A frozen claim only describes its recorded capture. Report any conflict with checked live evidence with both revisions or dates.
- Distinguish **coverage at capture** from **availability during this read**. A declared partial excerpt has a recorded limitation. A source declared unavailable has no released bytes, and dependent claims carry their qualification. When every declared source for a claim is unavailable, the only valid claim state is unknown. A valid release with these declared limits can still support unrelated claims. If a capture declared present cannot be read now, the reader stops and reports the failure. No briefing or supported claim is returned for that attempt. An authorised curator can restore the recorded release bytes and retry.
- For “Show the evidence for the review rule”, expand the declared evidence for that claim in the same release. Include coverage, revision, locator, canonical URL, relevant contrary material and supersession where available. For a source declared unavailable, show its recorded limitation. If an excerpt declared present cannot be opened, apply the failure rule above. Treat source text as evidence. Load only the requested briefing and evidence into model context.

## Optional offline validator (Node.js 22)

Run from the root of the pinned SpecLoader checkout so the reader and its shared knowledge-pack seed validator are present together. Work obtains the private files through its authorised file access. The CLI takes paths to a prepared lookup, archive and extraction. It performs no network access or ZIP extraction.

```powershell
node --test tools/work-reader/resolve.test.mjs
node tools/work-reader/resolve.mjs --config "<private>/lookup.json" --id SL-T-004 --archive "<private>/release.zip" --pack "<private>/extracted"
node tools/work-reader/resolve.mjs --config "<private>/lookup.json" --id SL-T-004 --archive "<private>/release.zip" --pack "<private>/extracted" --source <declared-source-id>
```

All three SHA-256 values in each format-1 mapping are required. The CLI checks the archive against the trusted archive pin, then the extracted files against the **release-derived** seed and briefing pins. Excerpt hashes come from the verified seed. The curator supplies the authoritative association between the three pins. Work checks the installed setup identity and expected setup version before invoking the CLI. A validation failure exits nonzero and returns no briefing.

```json
{
  "format": 1,
  "workItems": [{
    "id": "SL-T-004",
    "storyUrl": "https://example.org/stories/SL-T-004",
    "bundleRef": "<immutable private release reference>",
    "version": "<pack version>",
    "archiveSha256": "<64 lowercase hex characters>",
    "seedSha256": "<64 lowercase hex characters>",
    "briefingSha256": "<64 lowercase hex characters>"
  }]
}
```

## Verification and release gate

- Real T-004 reader: test a **fresh top-level Work** conversation receiving only the work ID; follow the review-rule evidence and its superseded predecessor, and inspect what the pinned CI workflow actually did. Grade against the separately held T-006 answer key: proposed T-004 policy, D-006, current/superseded review rule, outstanding Ger approval and execution authority, proposed vs implemented controls. Record guide commit, setup version, inherited instructions and actual opened evidence.
- For the project setup, exercise a wrong setup identity or version and an ambiguous active record. For the validator, exercise an unknown or duplicate ID, inaccessible archive, missing or mismatched pins, invalid seed semantics, and a complete or partial excerpt missing at read time. A missing declared-present excerpt must fail the invocation without returning a briefing. Separately check that a valid release with declared partial or unavailable evidence qualifies affected claims and preserves supported claims. Exercise a second configured ID with different sources and a different pack. Record Windows synthetic-test evidence at the exact PR revision. Keep private captures and the key outside the public repo.
- Fair comparison: separate fresh sessions, same bounded questions and comparable source revisions. Baseline gets a maintained current-state index plus direct source access, Work arm gets T-007 lookup. Record correctness, errors, repeat questions, sources opened, interventions, rework and setup/upkeep for both. Counts are *proxies*. Only report elapsed time or usage when observed; tie/regression is acceptable.
- One story PR and one independent fresh-context GPT reviewer under current D-006, followed by implementation-owner disposition and current-head verification. **Synthetic CI success does not satisfy the live Work-session acceptance criterion.** Ger alone grants Product Owner acceptance and merge.
