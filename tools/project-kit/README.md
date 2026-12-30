# Install SpecLoader replay locally

Internal T21 trial for one trusted operator on a private local filesystem. Use current Node 22 (22.13+ for permission tests) on Windows or Linux and a full Git checkout. Node 24 is also enabled for development checks. Obtain owner approval for the specific internal release before operational use. The catalogue pins source bytes. It cannot grant approval.

The checked-in [consumer request](specloader.json) selects replay only. Git exports a local JSON bundle containing all candidate files. The installer copies only the selected files. No registry, install scripts, account or global state are involved.

## Try it in a disposable directory

Run from the repository root. Start with a new, empty, dedicated directory outside the checkout. Use its canonical path, with no symlinks or junctions. Keep settings, private packs and outputs outside this directory. Use one writer at a time and stop consumers before switching. Never use an untrusted, shared or synced destination.

```sh
mkdir ../kit-home
node tools/project-kit/kit.mjs export 2 ../candidate.json
node tools/project-kit/kit.mjs preview ../kit-home tools/project-kit/specloader.json ../candidate.json
```

Check the directory, runtime, old and new revisions, profile and file changes. Confirm authority is still current. Substitute the printed token for TOKEN. Apply recomputes the plan, verifies the full bundle against the trusted catalogue, stages a new directory and replaces the active pointer last. A token detects a stale plan and carries no permissions.

```sh
node tools/project-kit/kit.mjs apply ../kit-home tools/project-kit/specloader.json ../candidate.json TOKEN
node tools/project-kit/kit.mjs status ../kit-home
```

Use the absolute entry printed by status. Copy the example directory into a separate private location first, or supply an authorised seed. Output goes inside your pack. For example, after copying tools/knowledge-pack/example to ../trial-pack, run this from outside the checkout.

```sh
node kit-home/2-replay/replay.mjs --seed trial-pack/seed.json --out trial-pack/briefing.md
```

Keep kit.mjs and releases.json together for maintenance. Replay itself needs only the installed files and Node. Recheck status before each use. A previously captured path keeps running its original version.

## Upgrade and recover

For a baseline, copy the consumer request outside the checkout, set version to "1", use the exact revision in [releases.json](releases.json) for 1 and retain profile "replay". Export 1 to a fresh filename and preview and apply with that request first. Upgrade with the version 2 procedure above. Both accept format 1 seeds. Version 2 moves validation into evidence.mjs. Preview reports the added dependency and replaced entry. Reapplying an identical pin preserves rollback history.

For an optional hands-on exercise use a separate request with version 2 and profile "workshop". It includes the preparation guide, example and regression exercise. Read the installed README from “Prepare a pack” onwards. Its opening commands are for a source checkout only. Run the installed exercise from the parent of kit-home with the command below. It copies inputs into temporary storage.

```sh
node --test kit-home/2-workshop/replay.test.mjs
node /absolute/path/to/kit.mjs rollback kit-home
```

Substitute the actual controller path in the rollback line. Rollback verifies and swaps the active and previous installations offline. Only the immediately previous selection is tracked. Recheck status and replay. Existing version directories remain for reuse. After process interruption, inspect status and preview again. Unreferenced .stage- and .pin- remnants can be inspected manually. No automatic cleanup or protection against disk failure or concurrent writers. If verification fails, preserve the affected directory for inspection and reinstall into a fresh home from trusted inputs. Never force overwrite a local edit.

## Verification

On Linux run the following from the full checkout with KIT_BUNDLES unset. The test exports both Git pins, checks a real governance claim against a frozen source digest, and runs installed replay with Node filesystem permissions limited to a temporary consumer directory. The optional KIT_BUNDLES directory accepts pre-exported 1.json and 2.json for offline testing only. That route does not test Git export.

```sh
node --test tools/knowledge-pack/replay.test.mjs tools/project-kit/kit.test.mjs
```

Release scope is the reviewed SpecLoader content listed in the catalogue. Review new sources, dependencies, permissions and compatibility before extending the catalogue. Recheck merged bytes and platform results before approving any release. Broader distribution remains open under D13.

On Windows, run the replay regression test in the full checkout. Export both versions into a bundles directory as 1.json and 2.json. Use a clean machine with only that directory, the root README.md and tools/project-kit in their original layout. Set KIT_BUNDLES to the bundles directory and run node --test tools/project-kit/kit.test.mjs there. The Windows workflow uses a fresh runner without checkout because the Node 22 read restriction also blocked legitimate reads. The test refuses a checkout on this path. Both platforms interrupt a real apply before the pointer switch and retry with the old version still usable.
