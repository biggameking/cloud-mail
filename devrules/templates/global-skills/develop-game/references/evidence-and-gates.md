---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Evidence and gate boundary

## Proof layers

Select only layers affected by the package:

| Layer | Typical proof |
| --- | --- |
| Structural | Project/state validator, schema, links, identifiers, dependency graph. |
| Logic | Focused tests, deterministic fixture, reference result, property or simulation check. |
| Integration | Engine/runtime import, scene/module path, save/load, platform adapter, build invocation. |
| Playable | Agent-operated representative path with build identity, platform, inputs, expected and observed outcome. |
| Visual/content | In-context camera, lighting, UI scale, animation, mix, localization, readability, and provenance review. |
| Budget | Frame time, memory, loading, draw calls, asset limits, network, battery, or package size on a declared profile. |
| Release-specialist | Export/install/signing/channel evidence under the separately selected release workflow. |

An automated unit test cannot replace playable or visual proof when the claim is
player-visible. A screenshot cannot prove behavior, persistence, performance,
or accessibility by itself. An editor preview is not a representative build.

## Receipt semantics

The v3 execution receipt is a typed index of evidence, not the evidence itself.
Use project-relative paths, stable IDs, exact source identity, and explicit
limitations. Mark every produced artifact `candidate`. A `candidate` result
means the bounded executor found no declared failure; it does not mean the
state item or stage is accepted.

Every receipt declares an `outcome_class`: `player_visible`, `enabling`,
`risk_reduction`, or `maintenance`. A player-visible receipt carries a stable
`playable_delta_id`, a complete `player_visible_proof`, and a matching
representative playable path. Enabling, risk-reduction, and maintenance
receipts set that ID to null/`none`, set
`product_outcome.player_visible_delta=false`, explain why no player delta was
made, and name the next `integration_checkpoint`; these packages do not count
as product maturity progress by themselves.

`artifact_maturity_observation` is deliberately marked
`candidate_observation_only`. It records current and candidate observations
with a matching artifact/build identity, but the executor and runtime cannot
promote the plan-owned maturity. A candidate observation cannot exceed current.

Art/content receipts use `style_preflight`: the style-bible identity, canary,
fixed-state review, feedback revision, and superseded brief references must be
present before a style lock is `locked`. This is a preflight contract, not an
art-acceptance decision.

`authority_scope` and `evidence_economy` make the authorization boundary and
evidence cost explicit. Keep raw evidence minimal and reproducible; retention
class and deduplication identity are part of the receipt so dashboards can
separate product progress from operational volume.

For a failed or blocked result, preserve reproducible steps, logs or captures,
the first failing boundary, partial artifacts worth keeping, rollback status,
and the upstream decision needed. Never rewrite historical accepted evidence;
write a successor receipt.

Record the receipt's `reproduction_context` according to
[deterministic-production-evidence.md](deterministic-production-evidence.md).
The context identifies the evidence; it does not make an experiential claim
objective or accepted.
