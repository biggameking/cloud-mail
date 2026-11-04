---
description: Mandatory first-round operational-fit assessment for external sources before core-system evolution decisions.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: devrules
side_effects: none
---

# External Source Operational Fit

Use this contract whenever the user supplies an external repository, tool,
package, Skill, MCP server, API, article, paper, post, or other source and asks
whether it is useful, worth absorbing, or suitable as an external capability.

The first-round result has two independent questions:

1. **Operational value:** can the source itself, or one capability inside it,
   help complete a concrete task or produce a useful artifact?
2. **System evolution:** should devrules, a domain repository, or a maintained
   Skill change because of it?

The second answer never substitutes for the first. `no_system_change` does not
mean `no_operational_value`.

## Required order

### 1. Establish source truth

Acquire the actual source, pin the exact revision when applicable, inspect
implementation rather than relying on positioning copy, and state access or
evidence limits. Separate observed behavior, source claims, and Agent inference.

Classify material support by its strongest truthful evidence class:

- `official-contract`: an authoritative specification, policy, interface, or
  maintained source contract;
- `runtime-observation`: a reproduced invocation, build, render, test, or
  inspected artifact;
- `controlled-benchmark`: a comparable evaluation with declared inputs,
  baselines, metrics, and limitations;
- `independent-review`: relevant third-party inspection or replicated result;
- `community-signal`: stars, likes, reposts, bookmarks, followers, discussion,
  or other attention indicators;
- `author-claim`: a statement from the source author or promoter;
- `inference-or-unknown`: an Agent inference, missing evidence, or an unresolved
  claim.

A `community-signal` proves attention, not task effectiveness, output quality,
safety, maintainability, or operational fit. An `author-claim` is not a runtime
observation. Popularity may justify inspection priority; it cannot satisfy the
capability proof by itself.

### 2. Decompose source-native capabilities

Describe each material capability in terms of observable input, operation,
output, runtime, and quality evidence. Do not begin with where it would live in
devrules. A repository name, star count, or broad product category is not a
capability.

An executable source is a potential production Provider until `direct` and
`adapt` have been considered. A non-executable source may still provide an
operational playbook, template, rubric, benchmark, or repeatable method.

#### Non-executable sidecar eligibility

A source cannot be a `sidecar-candidate` merely because its text can be copied
into a global prompt or reference file. Sidecar eligibility requires a
versionable, callable or repeatably executable boundary with declared inputs,
observable outputs, failure or health checks, and a lifecycle owner. A post,
paper, prompt, persona, checklist, or style guide that lacks that boundary may
still qualify for `direct`, `method-absorption`, `reference-only`, or `reject`,
but not as a sidecar. Global prompt injection is not installation or health.

### 3. Bind capabilities to concrete scenarios

For every material capability, test at least one representative scenario. Use an
active or known product scenario when available; otherwise use the narrowest
realistic target scenario.

Record:

| Field | Required question |
| --- | --- |
| Trigger | What user request or project state should make the Agent consider it? |
| Caller | Which existing owner invokes it? |
| Input | What exact input does the capability receive? |
| Output | What usable artifact or observed result does it produce? |
| Target | Which stack, platform, or workflow can consume that output? |
| User outcome | What becomes possible or materially better? |
| Alternative | What existing internal, native, manual, or stock solution competes with it? |
| Evidence | What pilot, compile, render, benchmark, or review would prove the value? Which evidence class currently supports the claim? |
| Boundary | What does the capability not provide or authorize, including installation/update, network or data egress, credentials/privacy, cost, license/maintenance, and reversibility where applicable? |

A limitation outside the selected scenario is not evidence that the capability
has no value inside it.

### 4. Steelman direct use before downgrading it

State the strongest plausible case for using the source itself. Then state the
strongest counter-case: quality, portability, license, security, maintenance,
cost, runtime, workflow, or evidence limits.

Do not classify a source as `reference-only`, `method-absorption`, or `reject`
merely because:

- it is not universal across every target stack;
- it needs a bounded Adapter;
- it produces a narrower artifact than another image, model, or API pipeline;
- the core system already has an integration framework;
- a native or manual fallback exists;
- system evolution is unnecessary.

`reference-only` or `reject` requires negative proof: name the representative
scenarios considered and explain why `direct`, `adapt`, or
`sidecar-candidate` is not worthwhile in those scenarios.

### 5. Decide capability disposition and system change separately

Choose one source-use disposition per capability:

- `direct`
- `adapt`
- `sidecar-candidate`
- `adapter-pilot`
- `method-absorption`
- `reference-only`
- `reject`

Then choose one system-evolution disposition:

- `no-system-change`
- `strengthen-existing-owner`
- `add-bounded-adapter`
- `add-shared-capability`
- `fork-or-native`
- `defer`

A useful sidecar can coexist with `no-system-change`. A useful method can be
absorbed while the upstream runtime remains rejected. A system change must
explain why direct use, a sidecar, or an existing owner is insufficient.

## Orthogonality examples

These combinations are all valid. The rows are acceptance fixtures, not a
ranking:

| Representative source and scenario | Source-use disposition | System-evolution disposition | Required interpretation |
| --- | --- | --- | --- |
| Mature executable tool with a matching project scenario and an existing integration owner | `direct` or `sidecar-candidate` | `no-system-change` | Use or pilot the source without rewriting the core system. |
| Repeatable paper or post method whose runtime is not adopted but whose evidence exposes a confirmed owner gap | `method-absorption` or `reference-only` | `strengthen-existing-owner` | Absorb only the durable method into the existing owner. |
| Useful executable tool that needs one fixed project integration before it can produce consumable output | `adapter-pilot` | `add-bounded-adapter` | Prove the bounded pilot before creating the Adapter. |
| Popular global prompt whose durable engineering ideas already have stronger owners while its remaining novelty is persona, emotional pressure, or rigid numeric thresholds | `reference-only` | `no-system-change` | Do not register it as a sidecar or copy it into the global prompt. |

### 6. Preserve the source's real output contract

Do not force a source into a broader capability because the broader example is
more familiar. Define or select the capability that matches the actual output.

For example:

```text
procedural Three.js / TypeScript model
!= guaranteed GLB
!= Unity package
!= engineering-accurate CAD
```

A source can still be highly useful for a Three.js web product while requiring a
separate export path for other engines.

### 7. Register or pilot without overstating readiness

Provider registration, universal sidecar intent, installation, health, project
adoption, domain binding, Adapter conformance, invocation, output acceptance,
and Production use remain separate states. A promising operational fit may
justify a candidate registration or pilot; it never justifies claiming that the
source has already run or passed.

## First-round completeness gate

A recommendation is incomplete unless it contains all of the following:

1. source truth, evidence classes, and access limits;
2. source-native capability decomposition;
3. at least one concrete representative scenario for each material capability;
4. a direct operational-use verdict;
5. a separate system-evolution verdict;
6. the strongest use case and strongest counter-case;
7. an adoption mode and the smallest next proof;
8. explicit non-authority and fallback boundaries;
9. sidecar-eligibility proof when `sidecar-candidate` is proposed.

Do not finalize a report that discusses only system architecture, governance, or
method absorption when the source itself may be executable or otherwise
operationally useful. Do not treat popularity as effectiveness evidence or a
copyable prompt as an executable sidecar.

## Relationship to the existing owners

After this gate:

- use [`ONBOARDING.md`](ONBOARDING.md) for Provider, sidecar, project adoption,
  domain binding, Adapter, realization, resolution, and receipt steps;
- use `workflows/external-capability-adoption.md` for project-level adoption;
- keep domain-specific product, game, growth, content, trading, and publication
  decisions with their existing owners;
- keep a source candidate route-ineligible until its required evidence is
  current.

This contract changes evaluation order and completeness. It does not create a
second Provider catalog, resolver, lifecycle, or execution authority.
