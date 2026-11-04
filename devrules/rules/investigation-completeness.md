---
description: A "not found" conclusion is bounded by an enumerated entry-point sweep, never by a few guesses.
ownership: shared
governs: agent
activation: always
enforcement: advisory
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: docs/work-system-audit-remediation-2026-09.md
review_after: 2026-12-19
escape_condition: The entry-point families are enumerated and each was attempted at least once; then the conclusion is bounded rather than blocked.
escape_scope: rule-applicability
---


> **Enforcement declaration.** `advisory` here is deliberate and means the rule is
> followed by reading it, not blocked by a compiled gate. devrules' enforcement-truth
> audit treats `hard` and `gate` as claims that a compiled entry exists in
> `hooks/gate-registry.json`, and claiming one without it is exactly the gap that audit
> exists to find. Compile a gate first, then raise this declaration.
# Investigation completeness

**"Not found" must be a bounded conclusion, not an announcement made after a couple of
guesses. Not finding something is not evidence that it does not exist.**

## Required protocol

1. **Find the index before the item.** Do not guess an item URL. Find the list, directory,
   search or enumeration endpoint first.
2. **Enumerate entry-point families and try each**, not a few of them:
   - page HTML;
   - **the JSON API the site itself calls** — any `bapi/`, `/api/` path visible in the page
     or its assets is a real entry point;
   - `robots.txt` and `sitemap.xml`, which are indices in their own right (honour their
     `Disallow` directives);
   - the **list endpoints** of official docs and announcements — there are often several
     shapes and only one returns items;
   - **regulator or official registers** — the best source of third-party corroboration;
   - on-chain data: contracts, events, storage slots.
3. **Separate "does not exist" from "I used the wrong path."** A 404 on a guessed path is
   evidence about the guess. Write the conclusion as **"not retrieved through the channels
   tried"** and list them.
4. **Cross-check across sources.** Attempt at least two independent channels for a material
   fact; agreement is corroboration, disagreement must be recorded.
5. **Leave a record of the attempts** — channel, request shape, outcome — so the gap is
   reviewable and nobody repeats the work.
6. **Earn the conclusion.** Only after the families are enumerated and each was attempted is
   "not found" allowed, with its scope stated.

## Self-check before writing "not found"

Am I looking for the index or the item? How many of the entry-point families did I try?
Which endpoint does the site itself call? Is there an official list that does not depend on
search? Would the next channel overturn this conclusion?

## Worked example

A CMS had two endpoint shapes and only one returned articles; the other 404'd and was taken
as proof the documentation did not exist. With the right shape in hand, 51 official
announcements came back in one pass. The earlier conclusion was not a finding about the
resource, it was a finding about the guess.
