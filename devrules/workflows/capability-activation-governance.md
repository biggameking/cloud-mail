---
description: Keep durable rules, workflows, Skills, and host capabilities silent by default but autonomously selectable, verifiable, and observable when their evidence appears.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: devrules
side_effects: none
---

# Capability Activation Governance

Creating an asset is not the same as making it usable. Every durable rule,
workflow, Skill, module, host adapter, and automation must declare how it is
selected, how much context it occupies before selection, what verifies it, and
what evidence proves that the current host can enforce it.

## Activation classes

Each asset belongs to exactly one class:

| Class | Resident cost | Selection | Full load |
| --- | --- | --- | --- |
| `resident-invariant` | Small L0 statement or compiled gate entry | Always applicable to its exact protected boundary | Only the owner and remediation load after a match |
| `auto-cold` | ID, description, route hints, digest, and activation metadata | Prompt, path, command, event, tool target, or dependency evidence | Resolve the sealed owner only after selection |
| `explicit-only` | ID, description, digest, and invocation name | Exact user/Agent naming only | Resolve and validate its full closure on demand |
| `host-only` | Canonical capability identity and conformance state | A selected workflow requires it and the host exposes it | Load the bounded adapter or native receipt |
| `retired-or-blocked` | ID and reason | Never automatically | Only governance review may reactivate it |

An asset with no reliable trigger must be `explicit-only`; it must not compete
through vague lexical similarity. Active profiles are a hot-loading preference,
not an allowlist that makes cold assets undiscoverable.

## Runtime chain

1. Detect the smallest relevant evidence from prompt, target path, command,
   event, dependency, or protected tool action.
2. Select at most the bounded route candidates and preserve a digest-bound
   receipt. A no-match result stays silent.
3. Verify trust, sealed content, host capability, project authority, and any
   required dependency before loading the full owner.
4. Inject only the selected owner, remediation, and current obligations.
5. Enforce exact hard boundaries before the action when the host has a
   conforming pre-tool event; otherwise report degraded instrumentation.
6. Recheck completion obligations and return evidence tied to the same route,
   asset digest, host, and repository.
7. Record a reproducible activation incident whenever an expected owner was
   missed or a non-applicable owner fired. The fix must add a positive or
   negative corpus case plus the closest runtime regression.

GitHub Actions is the reference invariant: semantic prompt routing may explain
the local alternative, but `rules/hosted-automation-policy.md` and the compiled
pre-tool/completion gates own enforcement even for a new child repository
opened from its workspace parent.

## Health and acceptance

Run `node devrules/scripts/activation-health.mjs --repo <repo> --json` for a
read-only system view. A passing result requires:

- every hard document has focused selftest coverage;
- every prompt-driven routing node has positive corpus evidence and the corpus
  references no missing nodes;
- the host capability registry validates and never claims enforcement without
  the required event bridge;
- the hosted-automation gate is compiled in `enforce` mode and no inspected
  repository contains `.github/workflows/*.yml` or `.yaml`;
- every governed Skill is classified as auto, explicit-only, host-only,
  retired, blocked, or unavailable, and selected Skills verify their sealed
  closure before use;
- the always-resident entry is reviewed against its engineering byte target;
  exceeding that target warns rather than blocks. Actual host payload ceilings
  remain hard limits. Selftest filename references prove discoverability only,
  not execution or behavioral conformance;
- every recorded activation incident names existing regression evidence.

Passing control-plane coverage does not prove every future natural-language
paraphrase. New misses and false positives must extend the incident ledger and
benchmark corpus; they never justify loading the entire catalog into context.

## Session capability evidence and portable execution

The host registry describes implemented adapters and their conformance evidence;
`registry-only` resolution is not proof that this session exposes those tools or
events. `resolveHostCapabilities` accepts an exact-session, exact-host
`sessionObservation` (source, events and available capability IDs). The host
caller must supply current observations and its `sessionRef`; mismatches fail
closed. This transient evidence can only narrow registry support, never upgrade
an unverified adapter or grant invocation authority. The capability CLI accepts
this through its host dependency interface; ordinary CLI output remains explicitly
registry-only. Adapters without an observation bridge must inspect current tools
and apply the same fallback manually; this release does not claim universal
session probing or native enforcement.

Workflow activation plans carry the same `evidenceScope`. Without an exact
session observation, `endToEndEnforced` is false and verification reports
`unobserved`; declared completion policy still governs a real hook invocation.
Host adapters may pass `sessionRef` and `sessionObservation` to
`workflowHostProfile`; the existing resolver only narrows support and the plan
retains a digest instead of raw session identity. Event/capability observations
are host-supplied evidence, not independent execution tests or product proof.
Never synthesize them from the selected host name, a tool list or this document.

Without reliable hooks, read the entry and selected canonical owners before
mutation, check the protected action directly, and verify the actual postcondition.
A missing convenience tool does not require a new workflow or permission request.
Select the lightest method that meets the same acceptance and safety contracts;
add explicit checkpoints when observed omissions or uncertainty justify them.
Use current task evidence rather than model brand to choose scaffolding depth.
Feed repeated misses, unnecessary stops, irrelevant routes and successful
alternatives into the existing retrospective/outcome-learning owners as candidates.
Promote only reviewed, evidence-backed changes; neither one successful run nor
self-generated receipts prove cross-model effectiveness.
