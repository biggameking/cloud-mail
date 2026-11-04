---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Capability Pack system

Read this reference when a repository mechanism may become reusable game-
production capacity, especially for 3D, assets, design, testing, automation, or
engine integration.

## What to absorb

Absorb the smallest portable mechanism that improves a named production step:

- problem and downstream outcome;
- inputs, outputs, invariants, assumptions, preconditions, and stop conditions;
- decision sequence, state/ownership boundary, failure and degraded behavior;
- evidence and counterevidence at the fixed source revision;
- license, provenance, security, privacy, provider, spend, and maintenance
  boundaries;
- transformation from source mechanism to a devrules method, workflow,
  template, schema, validator, fixture, adapter, or project dependency;
- downstream binding, validation, rollback, invalidation, and feedback.

Do not absorb branding, popularity, repository structure for its own sake,
project-specific facts, hard-coded engines/providers, unreviewed prompt text,
credentials, generated examples presented as truth, or code when a smaller
method/template/validator captures the value. Code reuse, executable adapters,
runtime dependencies, asset redistribution, and method extraction are separate
license and evidence decisions.

## Disposition matrix

| Source value | Destination | Admission proof |
| --- | --- | --- |
| Portable decision/production method | Capability Pack | Materialized method, transformation and lifecycle ledgers, downstream uses, digest, validator. |
| Stable repeatable form or structured data contract | Existing/new template or Pack artifact | Owner fit, field semantics, example, validation, no duplicate truth. |
| Deterministic invariant | Existing/new validator or Pack artifact | Positive/negative fixtures and honest proof boundary. |
| Executable interoperability | Allow-listed adapter | Typed inputs/results, staging, source/version digest, effects, approvals, timeout/recovery, tests. |
| Product-specific runtime library/tool | Project dependency | Project architecture, package/security/license/release review and lock. |
| Background idea or incomplete claim | Bounded reference/experiment | Explicit uncertainty and promotion prerequisites. |
| Unsafe, duplicative, unlicensed, unmaintainable, or complexity-negative material | Reject/no change | Recorded reason and reconsideration trigger, if any. |

Strengthen an existing devrules owner when one exists. A new workflow needs its
own recurring trigger, inputs, outputs, failure states, gates, and operational
interface; a useful paragraph alone does not qualify.

## Pack layout and identity

Each method entry points to `assets/packs/<slug>/<semver>/` containing:

```text
pack.json                    identity, lifecycle, source, I/O, failures,
                             approvals, downstream uses, artifacts, digest
method.md                    portable operational contract
transformation-ledger.json   source evidence -> mechanism -> changed/omitted
                             material -> declared artifact -> verification
lifecycle-ledger.json        evidence-backed state transitions
optional artifacts           templates, schemas, validators, fixtures,
                             examples, or bounded references
```

`pack_digest` is computed over the manifest without its own digest plus the raw
bytes of every declared artifact. Changing meaning, evidence, lifecycle, or an
artifact produces a new digest. Do not edit a locked pack in place and pretend
identity is unchanged; issue a reviewed pack revision or transition and let
project locks surface drift.

Run:

```bash
python scripts/validate_capability_packs.py
python scripts/validate_registry.py
```

Promotion of `absorb_method` fails until a materialized `pilot` or `trusted`
pack matches the assessment and catalog identity.

## Lifecycle and self-iteration

The only normal forward path is:

```text
draft -> validated -> pilot -> trusted
```

`validated`, `pilot`, or `trusted` may move to `needs_review` when source,
license, evidence, interface, assumptions, behavior, security, pack content, or
downstream use drifts. Reviewed evidence may return `needs_review -> validated`.
Any non-retired state may use its declared retirement transition; `retired` is
terminal for that version.

Use `transition_capability_pack.py` with a reason and evidence. Preview is the
default. A lifecycle/catalog update does not rewrite project locks; their
validator exposes the new digest/status and forces an explicit rebind or
fallback.

After a project gate accepts, rejects, fails, or suspends a use, store its
observed effect with `record_capability_feedback.py`. The feedback record binds
the exact pack, project, binding, state item, execution package, evidence, and
limitations. Feedback never promotes the pack automatically. Repeated evidence
opens a new reviewed assessment/pack revision; it does not mutate the locked
historical version.

## Project binding and implementation

The project plan must already own the need, state item, execution package,
purpose, write boundary, evidence destination, fallback, and approval boundary.
`bind_capability.py` reads those identities, records the immutable capability
version/digest and source fingerprints, and refuses placeholders. It does not
create a package or advance readiness.

Before use, `$develop-game` runs `validate_lock.py`, copies the capability
ID/version/digest into its execution receipt, stays within the package write
boundary, and returns candidate evidence. The plan/gate owner independently
accepts, revises, rejects, or suspends the result.

## 3D repository assessment

Decompose a 3D repository by production capability, not by repository name:

- reference acquisition, generation, scanning, modeling, sculpting, retopology,
  UV, baking, material/texture authoring, rigging, skinning, retargeting,
  animation, LOD, collision, optimization, export/import, validation, or
  runtime/editor tooling;
- supported DCC/engine/exporter/importer versions and real file formats;
- unit/axis/scale, transforms, naming, topology, normals/tangents, UV and
  channel semantics, skeleton/clip identity, material/shader assumptions,
  LOD/collision semantics, determinism, reimport, and source-derived lineage;
- geometry, texture, animation, memory, draw-call, loading, physics, and frame
  budgets plus representative scene/device evidence;
- native/plugin dependencies, headless behavior, arbitrary scripts, macros,
  deserialization, file/path access, network/provider/model downloads,
  credentials, telemetry, paid calls, and sandbox boundaries;
- model, weights, training/input/output asset rights, generated-output terms,
  attribution, embedded samples, trademarks, and redistribution separately
  from repository code licensing;
- batch failure, partial output, cancellation, crash/restart, cache invalidation,
  version skew, rollback, and manual fallback.

A strong 3D source may yield several different dispositions: a topology review
method Pack, an export-settings template, a mesh validator, a quarantined pilot
adapter, and a rejected bundled asset library. Never promote the repository as
one undifferentiated capability. Every produced asset still passes the project's
3D source-to-runtime and representative-build gates.
