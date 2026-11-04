---
description: An agent's own mistake, incident, or invalidated claim is disclosed by the agent itself, in the same session, with cause, impact and prevention — before the user has to ask.
ownership: shared
governs: agent
activation: always
enforcement: advisory
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: docs/failure-disclosure-2026-10.md
review_after: 2027-03-01
escape_condition: The event has no user-observable effect and changes no outcome, scope, risk, cost, time, or trust boundary — for example an internal retry that succeeded before any user-visible result existed.
escape_scope: rule-applicability
---


> **Enforcement declaration.** `advisory` here is deliberate and means the rule is
> followed by reading it, not blocked by a compiled gate. devrules' enforcement-truth
> audit treats `hard` and `gate` as claims that a compiled entry exists in
> `hooks/gate-registry.json`, and claiming one without it is exactly the gap that audit
> exists to find. Compile a gate first, then raise this declaration.
# Failure disclosure and reflection

A mistake of the agent's own — an incident it caused, a call it broke, a claim it can no
longer support — is reported by the agent itself, in the same session, before the user has
any reason to ask. Silence is not caution; it moves the cost of discovery onto the person
who trusted the work.

## Triggers

- The agent caused or contributed to an incident: killed a process, session, container or
  service; wrote to the wrong path; ran an irreversible or wider-scope action than intended.
- A tool call was interrupted, returned no result, or failed in a way the user could see.
- The agent discovers an earlier mistake of its own, or a defect its own change introduced.
- An assumption the work rested on turns out to be false, or a verification previously
  reported no longer holds.
- Cost, time, scope, or blast radius moved materially: extra model calls, repeated runs,
  extra pushes, a slowed device, an affected neighbour system.

## Discipline

1. **Say it where the user is looking.** In the reply, in plain language — never only in a
   log, a commit message, or a file the user would have to go find. A silent fix is still a
   silent failure.
2. **Four things, plainly:** what was done, what actually happened including user-visible
   effects, what it affected, and what changed so it cannot recur. State the cause when it
   is known; say it is not yet known when it is not. Do not invent a tidy cause.
3. **In the same session, before normal work resumes** — and before asking the user for the
   next decision, so the disclosure is not buried under a new question.
4. **Prevention follows `fix-on-discovery`:** repair, verify with measured before/after,
   commit and push in the same session. For tooling and process, fix the mechanism — a
   written rule, a captured lesson, a gate — not only the instance.
5. **Do not dress it up.** No euphemism, no minimizing, no burying it under the good news,
   no reframing a self-inflicted incident as an external surprise. Do not over-apologize
   either: the user needs facts and the fix, not remorse.
6. **A disclosure that is really a decision goes back to the user** rather than being
   decided inside the report (`fix-on-discovery` exception): state it, give the options, and
   let the owner choose.

## Not this

- Not narration of routine internal steps, ordinary dead ends, or a reverted experiment
  with no user-visible effect.
- Not a replacement for reporting the result; the disclosure is additional and arrives with
  it, not instead of it.
- Not licence to widen scope while repairing.

## Verification

- The user is never the one who has to ask "what happened?" about an effect they can observe.
- A mechanically identical failure does not recur, because the prevention was recorded in
  the owning repository rather than remembered by one session.
