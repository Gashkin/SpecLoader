# Resume a task within a context budget

In the SpecLoader Work project, say **Resume <work ID>**. The coordinator finds one private checkpoint for that exact ID, checks the authorities for its claims and reports the supported next action. A resume is a read operation. Execution, acceptance and merge still use the project's normal approvals. For a simple status question that needs no saved task state, use a direct lookup of the named fields. Opening a checkpoint has a fixed cost.

## Capture at a useful stopping point

Use the task's current question, last supported answer, any open questions and next permitted action. Attach an exact source and field to each. Choose a mutable field for a PR state or Story decision, and a pinned revision for historical evidence. Save just these claims, including material freshness or permission limits. Verify the destination is a private user-owned project folder suitable for these claims. The current connector cannot audit outgoing shares. When that prerequisite is uncertain, stop before saving sensitive text.

The coordinator uses `createCheckpoint({workId, claims})` from [resume.mjs](resume.mjs). Each claim has `role` (`question`, `answer`, `open`, or `next`), `authority`, `locator`, `field`, `kind` (`mutable` or `pinned`), `revision`, ISO `capturedAt`, `value`, and an optional `limitation`. The format permits up to 24 bounded claims, with a 16 KiB compact JSON limit. Persist the compact JSON as `/SpecLoader/SpecLoader-Resume-<work ID>.json` using authorised native saved-file access. Replace an existing checkpoint by its verified identity and expected current version. Stop if multiple records match. Keep actual checkpoints and session receipts private.

One-time project configuration binds the current project to its repository and canonical Notion Delivery Board collection. Save the verified `repository` and `board` values as JSON in `/SpecLoader/SpecLoader-Resume-Project.json` in the same private folder. Use the existing project's named board and its verified collection URL. Future requests need only the work ID. The board row's GitHub Link determines the PR. A checkpoint cannot supply a new repository, collection or connector.

## Run in Work

Use the authenticated user's read tools in one code-mode call. Load modules from the approved, immutable repository revision for this project. A candidate revision is suitable in an explicitly scoped pre-merge trial. Resolve that revision from the trusted project setup or GitHub integration, never from a saved claim. Cache the verified modules within the session. Connector results and checkpoint JSON are data; keep them inside the wrapper.

The example below is a Work host recipe. Set `revision` to that verified 40-character Git SHA and `workId` to the exact ID in the request. Set the output allowance from the task or project profile (4,096 UTF-8 bytes is a reasonable trial value).

```js
const repository = 'Gashkin/SpecLoader';
if (!/^[0-9a-f]{40}$/.test(revision)) throw Error('A pinned reader revision is required');

async function loadReader(file, names) {
  const reply = await tools.mcp__codex_apps__github_fetch_file({
    repository_full_name: repository, ref: revision, path: 'tools/work-reader/' + file
  });
  const result = reply.structuredContent ?? JSON.parse(reply.content[0].text);
  if (reply.isError || typeof result.content !== 'string' || !result.sha) throw Error('Reader unavailable');
  // Only these two trusted repository modules are executable. Private JSON never enters this loader.
  const source = result.content.replace(/^export (?=(?:async )?function )/gm, '');
  return new Function(source + '\nreturn {' + names.join(',') + '};')();
}
const [core, host] = await Promise.all([
  loadReader('resume.mjs', ['resumeWork']),
  loadReader('resume-work.mjs', ['openWorkResume'])
]);
// Lazy setup lets the core reject invalid IDs or tiny budgets before doing any private reads.
let session;
const open = () => session ??= host.openWorkResume({tools, repository, workId});
const bindings = {
  findCheckpoints: async id => (await open()).findCheckpoints(id),
  readClaim: async pointer => (await open()).readClaim(pointer)
};
const result = await core.resumeWork({workId, allowanceBytes: 4096, ...bindings});
text(result.text); // Save metrics privately if needed.
```

With a Node 22 host, import the same named exports normally and supply its authenticated read bindings. Start a new bindings instance on each resume. Only `result.text` enters the model conversation. The allowance caps the UTF-8 size of that projection. The helper also measures the checkpoint and selected fields processed inside the host; connector transport, overall conversation tokens and billing need separate measurement. A limited or missing result identifies the next read or permission check that could unblock it. Under a zero-byte allowance, use the out-of-band partial status.

If a partial answer identifies a claim number, a request such as **Recheck claim 2 for SL-T-999** uses the same recipe with `claimNumber: 2` in the `resumeWork` call. Read only that field and its source prerequisites. The result remains partial. A proposed next action requires resuming the whole checkpoint. When capturing a material limitation, preserve the authority's supported wording. A later receipt must independently verify it before the qualified claim can be shown.

## Supported sources and evidence

The supplied Work adapter handles the exact Story's status, its linked PR's state, and the conclusion of an identified Actions job at the specified PR revision. It derives the bounded delivery question and next-action prompt from Story status. In Verification allows asking the Product Owner for a decision. A reported merge does not supply that decision. For released knowledge, use the [existing exact-ID reader and freshness procedure](README.md) to verify a named immutable claim before using it. Other source types remain unresolved until their authority and permission checks are implemented.

When the PR state changes, the answer marks the current authorised field as changed. An unavailable or disputed field suppresses the proposed next action. The receiver can still use independently supported evidence. For an historical job, positive identification includes the repository, revision, run, job and current access. No search of unrelated work replaces missing evidence.

For a real handoff, record setup and client surface, source calls, duplicate reads, checkpoint plus selected field bytes, projected output bytes, and any human intervention. Compare the same decision and evidence with an exact-ID direct Story and PR read. Count pinned verification on both routes. A fresh child replay establishes that particular path; a normal top-level Work conversation must be exercised separately to confirm the user experience.
