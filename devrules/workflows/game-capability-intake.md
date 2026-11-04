---
description: Assess external game-production sources and turn accepted mechanisms into governed, immutable, project-bindable capabilities.
ownership: seed
governs: product
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Game Production Capability Intake

## Trigger

Run when a repository, tool, SDK, asset pipeline, production method, template,
or reusable 3D technique is proposed for game production, shared absorption,
project binding, upgrade, suspension, or retirement. Ordinary project
implementation against an already accepted and locked capability does not
rerun this workflow.

## Authority And Skill Chain

- `devrules-experience-intake.md` and `external-evidence-governance.md` own
  external-source acquisition, evidence classification, and shared devrules
  promotion boundaries.
- `$integrate-game-production-tools` owns the game-specific assessment,
  Capability Pack/adapter registry, validation, lifecycle, lock, and binding
  mechanics when the Skill is available.
- `$plan-game-production` owns project need, work/package identity, binding
  authorization, fallback, and stage decisions.
- `$run-game-production` may project an authorized immutable binding through
  its queue and compare it with a returned receipt; it cannot assess, promote,
  suspend or rewrite the capability or binding.
- `$develop-game` may consume an authorized binding and return candidate
  evidence; it cannot promote the capability or accept the game gate.

## Inputs

- concrete project or repeated-production problem;
- canonical source locator, default lineage, exact revision or immutable
  artifact identity, retrieval time, and relevant license/provenance evidence;
- target disposition: project dependency, adapter, Capability Pack, workflow,
  template, validator, reference, experiment, or no change;
- current authorization boundary and existing overlapping devrules owners.

## Separate State Machines

Never collapse or implicitly advance these ledgers:

| Ledger | Example states | Owner |
| --- | --- | --- |
| Source assessment | `draft`, `evidenced`, `rejected`, `superseded` | Integration assessment |
| Reusable capability | `draft`, `validated`, `pilot`, `trusted`, `needs_review`, `retired` | Capability catalog governance |
| Project binding | `proposed`, `authorized`, `active`, `suspended`, `retired` | Project plan/authority |
| Game work | Project-native planned through accepted states | Game project state |

An assessment finding is not a promoted capability; a validated capability is
not an authorized dependency; candidate implementation evidence is not a gate
acceptance.

## Procedure

1. State the production problem and expected downstream effect before reading
   the source. Reject novelty without a repeatable project benefit.
2. Inspect the fixed source identity just deeply enough to trace relevant
   entrypoints, behavior, tests, data/effect boundaries, dependencies,
   security, license, maintenance, and failure behavior. README and popularity
   remain claims.
3. Decompose by capability, not repository. For each capability record the
   mechanism, inputs/outputs, assumptions, evidence, counterevidence,
   failure/degraded behavior, portability, overlap, and maintenance burden.
4. Choose the smallest disposition:
   - `Capability Pack` for a portable method with materialized instructions,
     transformations, templates, schemas, validators, fixtures, or examples;
   - `adapter` for executable interoperability behind a typed boundary;
   - existing devrules workflow/template/validator strengthening when an owner
     already exists;
   - project dependency for product-specific runtime code;
   - bounded reference or experiment when evidence is incomplete;
   - reject/no-change when fit, evidence, rights, safety, or maintenance fails.
5. Pass hard gates for immutable identity, relevant evidence, license and
   provenance, credential/privacy/security boundaries, deterministic or typed
   degraded behavior, overlap, rollback, lifecycle ownership, and validation.
6. For a Capability Pack, materialize a manifest, method contract,
   transformation ledger, source evidence, and every declared artifact. Compute
   its digest from the canonical pack tree and validate it independently.
   Copy neither an upstream repository nor unreviewed prompt text into shared
   authority.
7. Promote only through explicit catalog review. Record version, digest,
   evidence grade, lifecycle status, owner, compatibility, and invalidation
   triggers. Upstream, interface, license, evidence, or digest drift moves the
   capability to `needs_review`; it never self-promotes.
8. Bind a project only to an immutable accepted identity. Reference existing
   project, stage, work-item, and execution-package IDs; record permitted use,
   fallback, acceptance evidence, and suspension behavior. The binding command
   must not create or advance those project records.
   A later production runtime copies the identity without reinterpretation.
9. Implementation returns candidate evidence to the project gate. After an
   accepted use, record observed effect, failure, workaround, and applicability
   without silently changing the pack. Repeated evidence may open a reviewed
   revision; it cannot mutate a locked prior version.

## Gates

- Every accepted claim maps to fixed source evidence and counterevidence.
- Every reusable artifact has a declared owner, path, identity, digest, and
  independent validator.
- Project locks fail closed for unknown, drifted, suspended, or unvalidated
  capabilities.
- No source assessment, pack promotion, project binding, progress transition,
  provider write, installation, credential use, or release occurs by
  implication.
- A native devrules owner is strengthened instead of duplicated.

## Outputs

- source assessment and capability decisions;
- validated pack or adapter artifacts, or a recorded rejection/no-change;
- catalog lifecycle record and immutable project lock/binding when authorized;
- candidate-use evidence and monitored feedback linked to the owning gate.

## Done Criteria

The project can explain what was learned, what was deliberately not absorbed,
which exact artifact it may use, how that artifact helps a named production
step, how it is validated and revoked, and how downstream evidence returns
without any state owner being bypassed.
