# Does the delivered change follow the governing decisions?

Use this during implementation and review. Put the result in the existing PR evidence or review. Keep restricted evidence with its owner and give an authorised reference. The [assurance policy](assurance.md) governs review, risk and merge.

## Start with the behaviour

1. Read the actual diff against the current base. Identify changed effects, including who can receive data and which operations cross a boundary. Compare with the approved scope and tests. Record the repository, exact base, head and any generated integration revision.
2. Run the [decision lookup](decision-lookup.md) from those effects. Independently check for rules the contract missed. Follow revisions to the effective clause, including exceptions, preserved clauses and any changed conditions. Recheck even when a summary is unchanged. Explain why a plausible neighbouring rule is excluded.
3. For each applicable clause, find the contract requirement and the change that implements it. Record omissions explicitly. If a necessary decision is missing from the contract, refer the gap to the product owner (Ger for SpecLoader) before affected delivery proceeds. A correct implementation does not amend the contract.
4. Ask what could still be wrong if every reported check passed. Inspect what each check actually observed. Use a focused automated counterexample where practical, or trace the relevant branch with concrete inputs during the existing independent review. Explain the choice and its limits. Never perform a real restricted operation to demonstrate a failure.

## Report each effect separately

Use a short entry per rule. Share common revision and check details once.

- **Rule** — owner, authoritative link or ID, effective revision, scope and what it replaces or retains.
- **Trace** — contract clause or gap, changed location and path from input to effect.
- **Evidence** — discriminating input, expected and observed effect, exact tested revision, check or inspection reference and limits. For CI, link the job log and identify the checkout, environment, time and check version. Distinguish testing a merge from testing its head.
- **Finding** — satisfied, violated or unverified, impact, responsible owner, next action and evidence needed to clear a hold. Keep contract and approval gaps visible alongside the behaviour finding.

A demonstrated breach requires correction and a targeted recheck against the corrected candidate. Keep the original result. Missing access, an unresolved conflict or a stale result leaves the affected claim unverified. Ask the source owner for the minimum authorised evidence. Do not infer a negative answer from a denied read. Record a proven violation even if a different check is unavailable.

If a decision changes, reassess affected clauses and tests. If the head or base changes, refresh the diff and verification for the new pair. Retain historical evidence with its original scope. Continue independent assessments where possible. Failed or incomplete required checks block merge. Only the implementer dispositions findings, and the single independent reviewer retains their own verdict. Follow the existing approval gates. A finding grants no permission to execute, release, accept or merge.
