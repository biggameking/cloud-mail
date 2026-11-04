---
description: Independently operate a bounded user journey before phase expansion, challenge acceptance validity, and feed observed counterevidence into the existing lifecycle scheduler.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Independent Product Experience Review

Use at the first representative user journey, a material interaction change,
before dependent expansion, or when repeated work produces no user-outcome
gain. Release-candidate acceptance remains owned by `product-acceptance.md`.
Do not wait until release to discover that a prototype cannot serve its user.
Use phase-sized quality expectations; a missing unrelated future feature or
an unsupported aesthetic preference is not a blocker for the current journey.

## Product anchor and review scope

Keep the intended user, situation, task, original requirement references,
observable outcomes, non-goals, and phase criteria in one project-owned
experience contract. Each criterion names an outcome, a capable observation
method, and whether it is necessary for the phase. Separate criterion validity
from implementation compliance. Challenge every criterion with a concrete
case where the product could still fail while the proposed check passes.

The current implementation seals this contract at initialization. `init`
cannot overwrite it or erase history. Material outcome changes belong to the
user/product owner; a renamed phase is not a new initiative or a clean record.
Keep a genuinely required but unobserved outcome unproven. Do not delete the
state to evade a failed review. `experience revise` allows a bounded criterion
claim/method correction only after an independent inadequate-criterion finding,
with the same original outcome and requirement reference. It retains the
criterion identity, blocking status, phase scope, prior revisions and negative
evidence. Then prepare a new observation. Material changes to the initiative
anchor are outside this amendment path and remain product-owner decisions.

## Independent first use

1. Initialize the contract and prepare the exact candidate with `experience`.
   The first-use packet contains user intent, expected user outcomes, the
   candidate entry and environment. It omits implementation sources, criteria,
   technical diagnoses, developer success reports and the intended click route.
2. Dispatch that packet to a fresh, bounded independent observer using the
   host's supported native delegation. Do not inherit the producer transcript.
   Verify the actual actor identity and native transport reference through the
   host. If fresh-context operation is unavailable, report the missing
   independence; do not substitute a producer self-review and call it external.
3. The observer operates the ordinary interface. For a CLI/API product this
   means its documented user entry, not internal shortcuts. For an app use
   the real production root and components with declared representative data.
   No hidden routes, injected storage, source-code hints or developer coaching.
4. Seal attempted actions, initial state, observed results, and raw evidence
   before reading implementation explanations. Classify each assigned outcome
   `passed`, `failed`, or `not-observed`. A screenshot does not prove persistence
   or an interaction; capture the actual operation and readback.
5. After sealing first use, review the phase criteria against both the original
   requirement and the observation. The observer may do this second pass, or
   another independent reviewer may do it. The producer cannot supply either
   independent role. Report a factual user obstacle and impact, not an invented
   implementation diagnosis. Keep preferences and unknown causes explicit.

If the host exposes UI control only to the parent task, keep the observer in a
fresh context and let it choose each operation from raw screenshots/accessibility
captures. An authorized executor may mechanically perform those instructions
and return the resulting raw captures. It must not coach the route, filter out
failures, inject hidden state or supply implementation explanations. Record
both participants and describe this as observer-directed, mediated operation;
do not claim the observer had direct browser control. If unfiltered stepwise
evidence cannot be supplied, the journey remains unobserved.

## Correct the next phase

`experience review` computes a phase decision. It retains negative evidence
across candidates and phases. A later passing result must explicitly resolve
each relevant earlier negative finding with current capable reobservation and
an explanation of what changed. Renaming an identical evidence file is not a
correction. Changed source requires reobservation; evidence-only churn cannot
produce a new product gain.

The existing `project lifecycle` planner consumes initialized experience state.
It adds a bounded `product.experience-review` correction task under the phase's
existing safe implementation owner and scheduler. The phase explicitly names
which capabilities depend on experience acceptance. Only those capabilities
and their downstream dependents are held; already accepted prerequisites and
independent work remain available. Repairs return through fresh `prepare`,
`observe`, and `review`, not a generic self-authored lifecycle pass receipt.
The current contract uses one shared safe repair owner across its phases.
Registered expansion capabilities outside the selected target do not block
that target. Unknown owner/capability IDs fail validation.

Repeated rounds without an observed gain signal a direction review even when
hypotheses, candidate IDs, phases or reports change. The two-round signal is
a review prompt, not a universal success score or permission to kill work.
Dispatch attempt identity excludes those labels and source churn. Regressing
and restoring an already proven capability does not manufacture a new gain.
An observed loss of a previously proven capability does create a new bounded
correction attempt; the original failure's exhausted budget cannot suppress a
later real regression. Artifact duplication or relabeling does not count as
fresh reobservation.
Use one small experiment that distinguishes the cause; do not make a new plan
document the resolution. A decision to change the core user or product value
still requires the product owner's authority.

## Evidence and enforcement limits

The CLI checks structure, artifact bytes, source binding, role separation,
coverage, observed counterevidence and deterministic decisions. Actor IDs,
transport references, artifact modality and semantic judgments supplied by a
caller are declarations. The host/observer must establish their provenance
and meaning through actual operations. Hashes are not signatures or proof
that a person/agent operated the product. A fabricated report with fabricated
actor labels cannot be made trustworthy by this local gate.

The planner enforcement applies to projects with an initialized contract and
to dispatch through this repository's lifecycle runtime. Unconfigured projects
retain existing behavior; initialize the contract at this workflow's entry.
This code does not intercept arbitrary edits, create a second Goal, control
Codex native scheduling, or upgrade its degraded proof/continuation capability.
Agent-operated tests cannot prove human preferences, retention or market fit.
The `user-study` modality requires a real user-evidence owner and is not passed
by this Agent observation lane.

See `../docs/product-experience/README.md` for the local commands and example.

## Done

The current phase's required criteria are valid and observed, its negative
evidence is reconciled, and the corrected dispatch decision is read back.
Report the actual user outcome, remaining limitations, and next action once.
Do not equate a phase acceptance with completion of the whole initiative.
