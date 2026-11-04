---
title: devrules Fractal Routing Architecture
description: Target architecture for constant-cost Agent entry context, domain-local extension, explicit broad-impact exceptions, and dependency-closed routing.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
applies_to:
  - shared devrules routing, rule, workflow, hook, and Agent-entry evolution
use_when:
  - Adding or restructuring devrules rules, workflows, hooks, or routing infrastructure.
  - Reviewing whether a new capability changes unrelated Agent context or routes.
  - Measuring routing precision, context cost, dependency closure, or extension locality.
outputs:
  - routing node contract
  - impact-scope decision
  - dependency DAG
  - context and regression acceptance evidence
related_rules:
  - devrules/rules/workflow-management.md
  - devrules/rules/context-fractal.md
related_workflows:
  - devrules/workflows/devrules-evolution-review.md
  - devrules/workflows/architecture-change-review.md
  - devrules/workflows/devrules-script-automation.md
last_reviewed: 2026-08-03
---

# devrules Fractal Routing Architecture

devrules grows by adding cold, independently addressable capabilities around a
small stable orchestration kernel. The system optimizes for the smallest
sufficient context closure, not the fewest file hops.

## Architecture Objective

For a task `q`, select a set of routing nodes `S` that covers every applicable
hard or gated constraint while minimizing:

- Agent-visible context bytes;
- routing latency;
- ambiguous or irrelevant matches;
- dependency fan-out;
- maintenance edits outside the owning domain.

The discovery hierarchy is a tree so an Agent can move from root to domain to
workflow. Runtime prerequisites form a directed acyclic graph because
cross-cutting policies such as safety, authorization, Git, credentials, and
Production governance must be shared without duplicated rule bodies.

## Fractal Node Contract

Every root, domain, coordinator, workflow, policy, or check node declares the
same minimum contract:

| Field | Meaning |
| --- | --- |
| `id` | Stable semantic identity independent of the current file path. |
| `kind` | `domain`, `workflow`, `policy`, `check`, or `adapter`. |
| `domain` | The primary bounded context that owns the node. |
| `description` | One concise responsibility statement. |
| `signals` | Structured prompt, path, command, profile, event, or fact evidence. |
| `primaryTarget` | Smallest Agent-readable entry for the node. |
| `requires` | Stable node IDs whose applicable closure must also load. |
| `impactScope` | `local`, `cross-domain`, or `global`. |
| `impactRationale` | Required for every non-local node. |
| `outputs` | Evidence or state returned to the caller. |
| `verification` | Focused checks that prove routing and behavior. |
| `invocation_policy` | Orthogonal invocation willingness: invariant, default standard, evidence-triggered, suggested asset, or explicit protected. |

Stable IDs are the public routing contract. Physical paths may evolve through
generated compatibility maps without forcing every caller to change in one
release.

## Default Locality And Broad Exceptions

`impactScope: local` is the default. A local leaf:

- changes only its owning domain declaration, target, and focused tests;
- does not change the root entry, root domain card, or unrelated domain routes;
- cannot depend on another local leaf in a different domain;
- cannot claim universal priority merely to win a matcher conflict.

Some capabilities legitimately affect many or all tasks. Use
`impactScope: cross-domain` or `global` only when the behavior owns a real
cross-cutting boundary such as instruction priority, safety, authorization,
routing protocol, Production mutation, release identity, or preservation of
active user work.

Every broad-impact node must declare:

1. why domain-local behavior is insufficient;
2. which domains or root contracts it may affect;
3. whether it changes hot Agent context;
4. which full-corpus, dependency, and context-budget checks are required;
5. the exit condition for any temporary broad compatibility path.

Broad impact is therefore supported explicitly rather than treated as either
forbidden or silently universal.

## Layer Contract

| Layer | Content | Growth rule |
| --- | --- | --- |
| L0 kernel | Authority, safety boundary, evidence contract, routing protocol, universal done contract. | Review-stable; leaf additions make no change. |
| L1 root domains | A bounded list of durable domains and their coarse signals. | Changes only for a genuinely new bounded context. |
| L2 domain capsule | Domain index, local route declarations, coordinators, and checks. | Grows only inside the selected domain. |
| L3 leaf and DAG closure | The selected workflow plus applicable shared policies and checks. | Loaded on demand; never copied into parents. |

The Agent entry card contains domains, not every leaf route. Runtime hooks may
return the final leaf route and its dependency receipt directly.

## Single Declaration Source

Authored domain and node declarations are the routing authority. Generated
artifacts may include:

- the backward-compatible `hooks/hooks.json` registry;
- root and domain Agent routing cards;
- dependency and orphan reports;
- routing benchmark summaries.

Generated artifacts are audited for exact freshness. A workflow must not be
manually indexed in several independent files.

## Host Capability Overlay

Host-provided Skills are discovered as a cold, read-only capability overlay.
They may be recommended alongside sealed portable Skills, but they are not
copied into devrules, added to its manifest, or treated as cross-device
authority. Every returned host capability exposes its qualified invocation,
source path, and `portable: false` boundary.

Host recommendations require lexical task evidence; broad category overlap
alone is insufficient. Explicit-invocation Skills remain unavailable until the
request names them, and domain-specific plugin Skills require domain intent.
An unrelated host installation therefore cannot silently change which portable
rules or workflows govern a repository.

## Route Receipt

Every runtime route result should expose enough evidence for the caller to
continue without reopening the complete registry:

```json
{
  "mode": "fractal",
  "assessment": {
    "status": "direct",
    "reason": "coherent-selection",
    "advisory": true
  },
  "matchedDomains": [],
  "loadedDomains": [],
  "loadedNodeCount": 0,
  "evaluatedNodeCount": 0,
  "catalogBytesRead": 0,
  "selectedNodes": [],
  "dependencyClosure": [],
  "requiredConsiderations": [],
  "requiredReads": [],
  "conditionalRoutes": [],
  "suggestedAssets": [],
  "authorityGates": [],
  "protectedAction": [],
  "candidateRoutes": [],
  "excludedCandidates": [],
  "rejectedRoutes": [],
  "rejectedMatches": [],
  "recovery": {
    "activated": false,
    "trigger": "not-requested",
    "indexAvailable": null,
    "catalogBytesRead": 0,
    "probedDomains": [],
    "suggestedRoutes": []
  },
  "unresolvedDependencies": []
}
```

Receipts contain no prompt secrets or private project data. Human-facing hook
context renders the selected primary target plus applicable required reads,
conditional companions, suggested assets, authority gates, and skip policy.
It does not treat an example template as a standard or an automatically
discovered protected lane as authorization to execute it.

Routing has two observation points. The first uses the task prompt and known
paths or commands. The second reruns the same pure router after planned paths,
effects, lifecycle events, or structured facts are resolved. This keeps the
root entry compact while making fact-based companions operational instead of
leaving them as inert catalog metadata.

`candidateRoutes` contains direct candidates already evaluated inside the
normal domain closure. Each entry records its domain, selected/excluded
disposition, signal kinds, and qualitative evidence strength. It does not copy
the matching prompt or load an alternative target body.

Direct selections respect the host route budget. The dependency closure is
computed after that selection and is never silently truncated by the same
budget. A cross-domain edge names both stable node ID and target domain so the
runtime can load that manifest directly without scanning unrelated domains.

## Soft Route Correction Contract

Routing advises an autonomous Agent; it does not replace the Agent's judgment
with a mandatory top-one result or a fixed retry state machine. Safety,
authority, Production, destructive-action, credential/privacy, and other
explicit hard or gated boundaries remain binding through L0 policy or declared
dependency closure. Ordinary route ranking, ambiguity, recovery, and arrival
checks are advisory evidence.

The route budget limits how many direct targets are injected into one host
context. It is not a ceiling on how many domains the Agent may inspect, how many
hypotheses it may form, or how many times new evidence may justify rerouting.
Numeric candidate and observation budgets remain review signals unless an
evidenced host contract makes one hard.

Classify a result without inventing numeric confidence:

| Assessment | Meaning | Default Agent guidance |
| --- | --- | --- |
| `direct` | Selected evidence is coherent and no applicable route was displaced. | Continue; inspect another domain whenever task evidence warrants it. |
| `uncertain` | Evidence spans domains, conflicts, or leaves an applicable candidate outside the injection budget. | Review concise alternatives and choose the smallest sufficient closure. |
| `unresolved` | No leaf was selected, or available evidence cannot support a useful route. | Use the cold recovery query or inspect a plausible adjacent domain. |

Recovery activates only for an anomaly or an explicit Agent request. It may
rank candidate metadata from outside the initially loaded domains, but it does
not inject candidate rule bodies, silently select a new coordinator, persist
private prompt text, or turn a weak suggestion into a gate. Each candidate
reports structured evidence and remains rejectable. A rejected candidate is
not proposed again in the same recovery query; the rejection is local evidence,
not a durable ban on later reconsideration after the task changes.

The cold metadata is generated as `routing/recovery-index.json` from each
domain's existing signals and concise `when` description. It contains stable
IDs, ownership metadata, primary targets, descriptions, and signal
patterns—not workflow or rule bodies, and not a parallel hand-authored alias
table. Normal direct routing never reads it. Recovery bytes and probed domains
are recorded separately so a cold diagnostic scan cannot masquerade as normal
hot-path cost.

After reading a suggested target, the Agent performs a lightweight arrival
check: does the route cover the primary deliverable, preserve every applicable
hard/gated boundary, and provide an actionable next step? A negative answer
justifies lateral exploration or backtracking. The check guides reasoning; it
cannot manufacture a blocking verdict.

Host adapters show guidance for `uncertain` or `unresolved` assessments, but
automatically request cold metadata only for `unresolved`. An `uncertain`
result first uses its already evaluated selected or route-budget-excluded
candidates; explicit recovery remains available whenever the Agent wants a
wider scan. Human-facing guidance previews at most two alternative IDs plus a
remainder count to protect readability; the receipt retains the complete
suggestion set. This is a presentation budget, not a limit on Agent inspection,
hypotheses, or rerouting.

Broad-impact exceptions remain explicit. A `cross-domain` or `global` route
with a valid rationale is not demoted merely because local routing is the
default, and heuristic recovery never substitutes for a declared mandatory
dependency.

## Acceptance Signals

Numeric budgets are review and regression signals unless the host imposes a
hard platform limit.

| Signal | Target |
| --- | --- |
| `always-readme.md` | At or below the existing 9 KB review signal. |
| Root fallback routing card | No more than 12 stable domain rows. |
| Prompt hook context | Below 1 KB for representative prompts. |
| Session hook context | Below 700 bytes, excluding an evidenced host-specific warning. |
| Local leaf admission | Zero edits to L0 and root domain declarations. |
| Broad-impact admission | Explicit rationale plus full routing corpus and dependency audit. |
| Dependency graph | No cycles, missing nodes, reverse leaf-to-coordinator calls, or unclassified orphans. |
| Routing compatibility | Zero missed mandatory routes in the maintained benchmark corpus. |
| Invocation closure | Every default standard exposes its required principles; templates stay suggested unless an owner explicitly promotes them. |
| Natural-language coverage | Representative implicit, paraphrased, negative, and false-friend prompts pass without workflow-name keywords. |
| Catalog read cost | Every representative hierarchical route reads fewer bytes than the generated flat registry. |
| Runtime performance | No material regression from the recorded platform baseline. |
| Autonomous correction | Suggestions are evidence-backed, rejectable, and never a hard top-one or attempt ceiling. |
| Recovery activation | Normal direct routes do not scan or inject unrelated domain bodies. |
| Recovery coverage | Miss, ambiguity, evidence conflict, rejection, false-friend, and broad-impact cases pass the maintained corpus. |

## Implemented Migration

1. Record the current route corpus and context-cost baseline.
2. Introduce node/domain declarations and compile the existing registry without
   changing runtime selection.
3. Run hierarchical routing in comparison mode, then switch after parity.
4. Replace leaf-expanded entry cards with a stable root domain card.
5. Shrink the orchestration kernel and retire manually duplicated indexes.
6. Move physical files only after stable IDs and compatibility generation make
   the move independently safe.

The hierarchical routing migration is implemented. Permanent checks enforce
structural validity, dependency closure and mandatory benchmark expectations.
Entry and prompt-context byte targets remain advisory review signals unless
fresh host evidence establishes a hard limit; implementation does not imply
that every target is attained. Record current gaps without weakening protected
constraints or claiming final hot-context acceptance. Physical file moves remain optional because
stable IDs and generated compatibility output already decouple semantic
identity from paths.
