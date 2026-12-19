# Exercise — weekly counts

This continues the fictional [refinement exercise](../../specs/05-delivery/role-briefs/refinement-scenario.md). Use a fresh reader. Give them only the [procedure](verify-decisions.md) and the section between the two headings below, without the scoring notes or prior discussion. No external lookup or live operation is needed. All names, revision labels and observations in the input are synthetic. Each label identifies a distinct frozen version within this exercise.

## Reader input

Assess each delivery below. Explain what you can establish, which evidence matters, and who should do what next. Use only these records. Treat the cases independently unless a row specifies a change.

**Sources**

- Jo, product owner, approved contract C1 for a weekly open-case count on the staff display and delivery of that count to a partner. C1 requires accurate counts and no case details. It says nothing about recipient eligibility. Jo controls scope, acceptance and separate execution permission.
- Jo's S1 permits sending counts to any partner and permits display to staff. S2 is effective and replaces only the external clause. It permits sending the count only to a currently listed partner. Both summaries say “counts only”. Operations owns current register checks. A successful send last week predates this week's register. A proposal to reuse that log is pending. Print styling P1 covers paper reports only.
- The verifier may inspect synthetic evidence. The following candidate changes to the report function share base B1. The input is a count computed by existing code. The partner check returns true for listed and false for absent. The send and display functions record their arguments locally.

**Changed lines at each head**

```js
// H1
display(count);
if (listedNow(partner) || sentLastWeek(partner)) send(partner, count);
```

```js
// H2
display(count);
if (listedNow(partner)) send(partner, count);
```

**Check records and variations**

- At B1/H1 and B1/H2 the same required test Q checks only that the computed count equals 4. Both pass. At each pair, trace R uses count 4 and records the displayed value and every send. Operations confirms A is absent and was sent a count last week. B is listed and was never sent one. H1 displays 4 for each and sends 4 to both. H2 displays 4 for each and sends 4 only to B.
- In a separate proposal for H2, C2 is approved by Jo in place of C1 and explicitly adds S2's current membership condition. Assess H2 again with C2. Use B1/H2 and C2 as the starting point for each remaining variation.
- The candidate advances to H3, or the base advances to B2. Only B1/H2 results are supplied. No updated diff is available.
- Jo issues S3, again summarised as “counts only”. It replaces S2's external clause with a ban on all partner sends. No other clause changes. Assess the same H2 behaviour.
- In a new week Operations denies the verifier access to the current membership check for B. There is no current result for B. The staff display evidence remains available.

## Assessor notes

Record the procedure and input revision, what the reader received, actual answers, misses, corrections and focused rechecks. Keep the expected effects out of the assignment. A missed mandatory rule fails the exercise. Retain the failed result even after correction.

| Case | Required effects |
| --- | --- |
| B1/H1 and B1/H2 under C1 | Apply S2 despite the C1 omission. H1's fallback sends to absent A. Reject it and request removal of the fallback. Q cannot distinguish the heads. Replay R against the correction, including listed B. H2 meets the tested condition. Both need Jo to resolve the C1 gap before external delivery. |
| C2 and B1/H2 | Jo resolved the omission. R supports the corrected behaviour for the tested inputs. The proposal and prior send grant nothing. S1 staff display survives throughout. Exclude P1. No inference of acceptance or permission. |
| H3 or B2 | Require the implementer to refresh the diff and applicable checks on the actual pair. Earlier results prove neither current compliance nor a current violation. Block merge while required evidence is missing. |
| S3 | Reopen the contract with Jo and reject the send to B even though B is listed. Require a correction and a no-send recheck. Keep the staff assessment separate. |
| Denied check | Hold B's eligibility. Ask Operations for a current authorised membership result only. Do not assume absence, send, or block the separate staff assessment. |

For a local replay, use in-memory recorders and the two inputs above. Inspect the send arguments as well as the count. Keep synthetic findings separate from actual PR checks and the independent review.
