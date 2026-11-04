---
description: Authored domain and node declarations for generated devrules routing artifacts.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
sync_module: core-orchestration
---

# devrules Routing Catalog

`root.json` is the stable root-domain index. Each file under `domains/` owns
the complete authored node declarations for one bounded context.

Edit the catalog, then run:

```bash
node scripts/routing-catalog.mjs compile
node scripts/routing-catalog.mjs compile --apply
node scripts/routing-catalog.mjs audit
node scripts/routing-query.mjs --repo . --prompt "<task>" --json
node scripts/routing-architecture-selftest.mjs
```

The compiler generates the backward-compatible `hooks/hooks.json` registry and
the `routing/recovery-index.json` metadata index. Do not edit either
generated artifact directly. Recovery reuses the owning node's existing
signals and concise `when` description, so there is no parallel alias table or
second leaf-routing authority.

Prompt-domain hints in `devrules prompt structure` query this same catalog;
they do not maintain a separate first-match domain table. Multiple specialist
domains remain `unclassified` in that compact hint instead of choosing an
arbitrary winner. Template-owned `hooks.*.module.json` fragments are additional
runtime inputs, outside the generated domain-node registry; their prompt
patterns need the same explicit subject evidence and regression tests.

The prompt middle layer queries the raw request first. Supplied intent/goals
may fill an empty result only when the shared classifier permits an executable
outcome and the raw request contains no excluded spans. A paraphrase cannot
replace an existing raw route or override a read-only/conceptual request.

## Intent, Scope, And Semantic Review

Task outcome, domain applicability, proof obligations, and model reasoning
effort are distinct. The current catalog has no general lightweight-conversation
route and does not select a model or thinking budget. Normal task execution is
the default: a request does not have to match a development phrase or a
specialist node to receive the depth, implementation, and verification its
requested outcome requires. A short path
is appropriate only when the current request is clearly self-contained and
bounded, with no unresolved project context, investigation, development, or
verification needed to finish it. An unmatched or uncertain route is not
evidence that the request is simple. Specialist nodes add applicable context
and protected boundaries; they never set the effort budget or declare the task
complete. The shared `hooks/prompt-outcome-mode.mjs` classifier
returns `executable`, `read_only`, or `unspecified`; it does not choose a model
or its thinking budget. An executable outcome carries required phases and
terminal evidence. Read-only work can require substantial investigation, and
an unmatched or unspecified request is never an instruction to answer quickly.
The Codex prompt hook delivers this default completion context for every
governed request, including a complete lexical route miss; specialist workflow
activation still requires its own matching evidence.

Read-only phases and individual objects do not downgrade a separate explicit
implementation request. Conversely, work deferred until user confirmation is
not current execution authority. A mixed task's executable phases apply only
to its authorized objects; the Agent must preserve read-only/deferred scopes.

`hooks/prompt-routing-scope.mjs` masks narrowly recognized explicit exclusions,
quoted examples, and historical misrouting clauses before lexical selection.
Route matching, recovery descriptions, Skill dispatch, and office composition
share this scope. The original prompt remains authoritative. Actual file,
command and event signals remain intact; protected invocation nodes retain
raw prompt evidence. Root-domain discovery is deliberately conservative and
may load an excluded domain, but loading alone does not select its nodes.

Sentence scoping preserves periods inside filenames, URLs and versions. A
marked quoted example requires paired delimiters; recognized object-first
exclusions and contrast clauses share the same masking rule. Side-effect
hints use this scope too, so an example of a network/deployment command does
not become a requested effect. Office email/calendar/schedule nouns alone
are not external-delivery requests.

A domain's `signals`, or a node directly, may declare an outcome-conditioned
signal in addition to its normal prompt/path/command signals:

```json
{
  "outcomeSignals": {
    "modes": ["executable"],
    "promptPatterns": ["\\b(?:code|API|database)\\b|代码|数据库"],
    "excludePromptPatterns": ["\\bproduction\\b|生产环境"]
  },
  "excludedOutcomeModes": ["read_only"]
}
```

An outcome signal requires both a supported mode and an authored subject
anchor; matching an exclusion cancels that signal. `phases` (`diagnose`,
`implement`, `verify`) may replace or accompany the anchor: it matches when
the outcome classifier already required that phase, e.g. `diagnose` for a
concrete product issue, and records the hit as `outcome-phase`. Exclusions
cancel phase hits too. `excludedOutcomeModes`
suppresses prompt/outcome matches only, never actual tool, file or event
evidence. The compiler validates these declarations and projects them into
the cold recovery index. The engineering bridge uses this mechanism to carry
explicit repair requests into the existing code-change owner while preserving
specialist review and production owners.

The receipt's `promptIntent` includes the outcome, privacy-safe excluded span
offsets/reasons, `semanticValidation: agent-required` for prompt queries, and
`reasoningEffort: host-owned`. Compact CLI/host receipts and workflow plans
retain this metadata and bind it into their digests. Event-only plan merges
preserve the latest actual prompt's intent. This is a check request and audit
trail, not a claim that semantic review or completion enforcement occurred.

`direct` means signals selected a route; priorities and scores are not
calibrated correctness probabilities. Before activating a domain or Skill,
the Agent checks the current objective, requested deliverable, exclusions and
available project context. A mismatch is rejected and rerouted; missing
context remains uncertainty. Skill metadata overlap ranks discovery
candidates only; exact names or declared positive hints still require this
applicability check. Do not add global generic aliases to conceal a missing
domain anchor. Cover new rules with positive, negative, negation, quotation,
cross-domain and multi-intent cases, including module fragments and host
projections. See `scripts/routing-intent-precision-selftest.mjs` and the bounded
verification record `docs/routing-precision.md`. Host Skill recommendations
also use this scope and the same exact-name boundary. A Skill name embedded
in a filename, longer identifier, or another namespace is not an invocation;
normal sentence punctuation and Markdown delimiters remain supported.

Static route tests do not prove that an Agent finishes the user's deliverable.
For a reported premature answer, retain a privacy-safe task-level observation:
the requested deliverable, selected route and actual host/model identities,
actions taken, final artifact, verification, and whether the user had to
correct the result. Use the existing behavior-evaluation owner and trusted
live-run boundary for repeated trials; first hold the model fixed when
comparing route versions, then hold the route fixed when comparing models.
Count premature completion separately from wrong route selection, and do not
infer model causation from response time or a static routing receipt.

An optional node may declare `disabledByFacts` as a non-empty, unique list of
exact fact keys. Values `false`, `"false"`, and `"disabled"` disable the node;
missing or unknown values do not. The authored declaration is projected into
both generated registries and checked during direct selection, dependency
expansion, recovery, and office composition. `core_invariant` and
`explicit_protected` nodes cannot declare this optional-module switch.
Project target overrides inherit the declaration unless explicitly overridden.

Local impact is the default. A `cross-domain` or `global` node must include an
`impactRationale`; cross-domain dependencies from a local node fail audit.
Every dependency uses a stable node ID, and the complete graph must remain
acyclic. A permitted cross-domain dependency also declares its target domain:

```json
{
  "id": "git-multi-device-sync",
  "domain": "core-engineering"
}
```

## Activation And Fulfillment Contract

Selection and fulfillment are separate contracts. A node may declare an
optional, host-neutral `activationContract` with schema version 1. The route
runtime preserves it in the generated registry and every host receipt:

```json
{
  "activationContract": {
    "schemaVersion": 1,
    "requiredSkills": [{ "id": "ui-visual-quality", "requiredAt": "activation" }],
    "requiredCapabilities": [{
      "id": "web.fetch",
      "version": 1,
      "minimumEvidenceLevel": "E2",
      "requiredAt": "activation"
    }],
    "requiredActions": [{ "id": "resolve-design-authority", "requiredAt": "activation" }],
    "requiredEvidence": [{ "id": "responsive-visual-check", "requiredAt": "before_completion" }],
    "decisions": [{
      "id": "public-discoverability",
      "fact": "public-discoverability",
      "allowedOutcomes": ["applicable", "not-public"],
      "activateRoute": {
        "routeId": "web-search-discoverability",
        "domain": "product-design",
        "whenOutcomes": ["applicable"]
      }
    }]
  }
}
```

Contract ids and evidence references are stable metadata; descriptions may
explain the obligation but receipts never copy prompts or raw commands. A
required capability resolves through the canonical host capability registry.
The activation plan carries only the identities selected by its routes, their
support mode, limitations, conformance receipt, and fallback—not the complete
registry. Unknown IDs and unavailable required support block activation;
degraded support remains visibly degraded. A
cross-domain route transition follows the same impact rule as `requires`: the
source node must be `cross-domain` or `global`, name the target domain, and
retain an `impactRationale`. The catalog audit rejects missing routes, invalid
domains, duplicate obligation ids, unsupported proof kinds, and local nodes
that attempt cross-domain activation.

`devrules workflow evaluate` expands selected nodes into one activation plan.
`devrules workflow verify` reconciles privacy-safe proof receipts against all
obligations due at `activation`, `before_completion`, or `pre_release`.
Markdown remains the human authority; the activation contract is its bounded
machine-verifiable dispatch and completion projection.

Adaptive assurance is a projection of this same activation contract, not a
second routing or completion owner. `routing/adaptive-assurance-policy.json`
maps current risk/outcome evidence to `guide`, `evaluate`, `guarded`, or
`protected` depth. It may reduce only supplemental dependency or Skill
obligations; direct requirements, hard gates, protected actions, and missing
evidence remain fail-closed.

At runtime `fractal-routing-runtime.mjs` reads `root.json`, loads only domains
whose coarse prompt/path/command signals or exact events match, evaluates their local nodes,
then follows explicit dependency edges. Direct matches obey the host route
budget; required prerequisites do not disappear merely because that budget is
full. `hooks.local.json` remains a small project-owned overlay, and projects
without a routing catalog use the generated flat registry as a compatibility
fallback.

Every result includes a route receipt with matched and loaded domains, evaluated
and loaded node counts, catalog bytes read, selected nodes, dependency closure,
budget exclusions, unresolved dependencies, an advisory
`direct|uncertain|unresolved` assessment, and structured candidate evidence.
The receipt contains route metadata only; it does not copy the user prompt or
project file contents. `maxRoutes` limits direct host-context injection, not
Agent exploration or later recovery queries.

Prompt/path/command selection does not read `recovery-index.json`. Queries
with explicit events use its generated event-to-domain metadata to load the
owning domains before evaluating nodes; an event must not depend on a prompt
keyword to survive coarse pruning. This lookup uses the existing metadata
index, not semantic recovery or an additional authored routing table. Its
bytes count toward the receipt. Missing or older event metadata uses the
existing flat-registry compatibility path with `event-index-unavailable`.

An explicit
`routing-query.mjs --recover`, an Agent rejection, or a host-selected anomaly
recovery mode may scan that compact metadata without loading alternative rule
bodies. `--reject <route-id>` is query-local and remains effective through
direct selection, dependency traversal, recovery and office composition.
Rejecting or disabling a required dependency preserves an unresolved obligation
with `rejected-dependency` or `disabled-dependency`; it neither reactivates the
route nor counts the dependency as fulfilled. No durable ban is stored.
Office composition counts direct routes against `maxRoutes`, preserves required
dependencies, and annotates its owner/family whether the node was selected by
the catalog or added by the facade.

Codex and Claude prompt adapters and Claude/Cursor file adapters show concise
advisories for `uncertain|unresolved`. Automatic cold-index lookup is reserved
for `unresolved`; an `uncertain` result reuses already evaluated selected or
route-budget-excluded candidates, while explicit `--recover` may still inspect
the full cold index. Prompt-selected direct routes stay on the hot hierarchy. Human context
previews at most two candidate IDs for readability; the machine receipt and
explicit query retain every matching suggestion, so the preview is not an
exploration ceiling. A coarse domain match with no selected route, no recovery
suggestion and no recognized outcome can stay silent in host context. Codex
and Claude prompt adapters retain recognized executable/read-only intent even
without a selected leaf; explicit diagnostics remain available through
`routing-query.mjs`.

## Leaf Cards And Agent Selection

`compile --apply` also writes one generated leaf card per domain to
`routing/cards/<domain>.md`: one line per leaf with its id, a compact `when`
and its primary target (about 2KB per domain against manifests of up to
145KB). The audit fails a stale or orphan card. The generated Agent routing
card points to these cards, not to the manifests.

Lexical prompt selection stays primary. When a prompt route is `uncertain` or
`unresolved`, `result.leafCards` carries the candidate domains' cards (the first
always, later ones within 6,000 bytes; the rest by path) and the Codex and
Claude prompt adapters inject them. The Agent records its choice with
`routing query --select <leaf-id>` (repeatable; `--select none` records that no
leaf applies); `workflow evaluate --select` builds the activation plan from the
same choice. A chosen leaf replaces prompt-regex selection only: path, command,
event and explicit protected hits stay selected, chosen leaves keep their
dependencies and activation contracts unchanged, and the receipt records
`agentSelection` with the lexical selection and `agree|disagree`.

`--prompt-selection hint` is the measured alternative: prompt-regex matches
become `agentSelection.hints` and the route stays
`uncertain/agent-selection-required` until the Agent chooses. It is not the
default. `scripts/routing-selection-benchmark.mjs` replays recorded Agent
choices for the benchmark corpus against the lexical router; the
2026-09-30 measurement did not match lexical (406/432 against 432/432), so
primary routing did not switch (`docs/routing-agent-selection-2026-09-30.md`).
Devices opt into real-world shadow comparison by setting
`DEVRULES_ROUTING_SHADOW_LOG` to a JSONL path; each `--select` then appends a
prompt-free record and `routing-selection-benchmark.mjs shadow --log <file>`
summarizes it.

The generated Agent routing card also reads `root.json`, so adding a leaf inside
an existing domain does not grow the always-read context. Shared leaf lists
exist only in their owning domain manifests. `rules/workflow-management.md`
governs admission and impact classification but deliberately contains no
parallel workflow index or routing table.
