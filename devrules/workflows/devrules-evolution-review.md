---
description: Reconcile requested or collected devrules changes with existing owners before strengthening, merging, replacing, or adding shared rules, workflows, templates, scripts, and routes.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# devrules Evolution Review Workflow

Use this workflow whenever a task adds, changes, reclassifies, or reviews
devrules rules, workflows, templates, scripts, hooks, or routing. Project-local
suggestions collected across repositories are one input, not the only trigger.

## Principle

Projects suggest template improvements in
`devrules/memory/evolution-suggestions.md`; project-specific experience stays
there. The Agent decides routine suggestions; the user decides only a genuine
policy trade-off. A promotion is an ordinary tested change to an existing
owner that ships through the release gate, so it stays reversible.

## Review Loop

From the mutable source (scheduled Agent run or template maintenance):
`devrules evolution collect --root <workspace> --apply` queues one candidate
per project suggestion (never writing into a release); `devrules evolution
review --source-root <source>` lists undecided ones; for each, apply the
Promotion Criteria and record one `devrules evolution decide` disposition:
`covered` (cite the existing owner), `promoted` (smallest change in the
existing owner plus a regression test, per the steps below), `rejected`
(project-specific or contradicted; say which) or `needs-user` (a material
default for every project; batch these). Commit
`registry/evolution-decisions.json` with any promotion.

A user's requested capability is authoritative; their use of “add” does not
select a new file or override the existing ownership model. Apply the
`Existing-Content Reconciliation Gate` in
`rules/workflow-management.md` before choosing the edit location. Strengthen or
merge an existing canonical owner when that better satisfies the request; add
a new artifact only when the independent admission boundary is proven.

For routing, rule, workflow, or hook architecture changes, read
`templates/devrules/fractal-routing-architecture.md`. Default new leaves to
domain-local impact. A cross-domain or global exception is valid only when its
impact rationale, affected domains or root contracts, hot-context effect, and
full-corpus verification are explicit.

## Steps

1. Resolve the mutable source, inspect local instructions and dirty work, and
   capture the requested outcome without assuming a destination file.
2. Cross-project suggestions enter only through the Review Loop above.

3. Route a representative prompt and inspect the nearest existing owners,
   including related uncommitted work. Compare real contracts and artifacts,
   not titles alone.
   Before adding a new artifact, automatically classify its ownership:
   - identical global template contract -> `shared`;
   - inherited template baseline with project customization -> `seed`;
   - one-project-only behavior with no template inheritance -> `local`.
   Write `shared` and `seed` to the mutable template source; write `local` only
   to the owning project. Record the route in frontmatter and use the
   governance migration/classifier output as a machine-checked fallback for
   new or legacy files. Ask only when repository and request semantics cannot
   distinguish these outcomes.
   A targeted `retrospective conversation-review` report is one structured
   evidence input to this inspection. Its proposed disposition does not create
   a new owner or override this reconciliation gate. When the current user
   explicitly requested both the review and implementation, that request is
   the promotion authority for the reviewed in-scope adjustments; do not add a
   second approval pause.
   Device-private template update history is another bounded evidence source.
   A failed or deferred attempt may carry a digest-only
   `growthCandidate.status=candidate` reference. Review the corresponding
   release identity, activation sentinel, project counts, rollback result, and
   fresh reproduction before using it. The updater never writes a canonical
   rule, decision, memory, Debug resolution, or Growth transition by itself;
   `promotion=review-required` is an input to this workflow, not promotion
   authority.
4. Classify coverage as `complete`, `partial`, `missing`, `duplicated`,
   `mis-scoped`, or `obsolete`; then choose `no-change`, `strengthen`, `merge`,
   `split/extract`, `replace/retire`, or `add`.
5. New experiential guidance starts with `maturity: experimental` and
   `enforcement: advisory`. Before promoting it to `hard` or `gate`, declare:
   - `maturity: validated` or `maturity: proven`;
   - `evidence_basis`: a reviewed retrospective candidate, receipt, regression
     case, incident, or equivalent evidence reference;
   - `review_after`: an ISO date for reassessing whether the constraint still
     earns its cost;
   - `escape_condition`: the observable condition under which this rule does
     not apply;
   - `escape_scope: rule-applicability`, which never weakens safety,
     authorization, Production, destructive-action, credential, or privacy
     boundaries.
   Existing hard and gated contracts without these fields are grandfathered
   as advisory review debt. Their next behavior change must either add the
   evidence contract, remain advisory, or narrow the rule. An expired review
   date requests reassessment but does not block unrelated work.
6. Use `devrules-template-promotion.md` for accepted items so abstraction,
   template edits, baseline-protected sync, and conflict reporting stay
   consistent.
7. When changing blocker or gate behavior, audit every rule/workflow occurrence
   for:
   - the exact protected action;
   - safe in-scope remediation before terminal blocking;
   - preservation of authority and safety boundaries;
   - continuation of read-only diagnosis and unaffected work;
   - fresh rerun of the original gate after repair.
   A conflict, staged change, rename, or suspicious path is evidence to
   classify, not a request for the user by default. Use ownership, recorded
   baseline, generators, Git history, and three-way/semantic merge evidence to
   resolve safe in-scope cases automatically. Ask only when competing intent
   remains genuinely ambiguous or the resolution reaches a destructive,
   authority, public-release, or material product/architecture boundary.
8. Update the smallest canonical owner. Remove or redirect displaced guidance
   in the same change; never leave old and new authorities in parallel.
9. Add focused regression coverage for the changed routing or governance
    contract.
10. When the changed artifact implements a versioned Agent capability, follow
    `workflows/capability-module-engine.md` and reconcile the compiled module,
    host-capability, adoption, and lifecycle owners. The implementation topology
    belongs in `modules/<module-id>/module.json`; capability operations and
    lifecycle state remain with their existing authorities. Run
    `devrules module audit --json` and
    `devrules capability lifecycle audit --json` together. A newly promoted
    implementation starts `monitored`, carries an exact runtime/revision and
    rollback identity, and cannot become `proven` before a released identity
    plus reviewed real-task evidence. Treat private aggregate review output as
    candidate-only; no count or recency threshold is transition authority. A
    `native-map` transition must remove duplicate runtime ownership, and
    `retired` must no longer remain an active host owner.
11. Record the template decision in template-side memory or changelog only when
    it is durable and the repository contract calls for that record.
12. For routing changes, run
    `node scripts/routing-catalog-selftest.mjs`,
    `node scripts/fractal-routing-runtime-selftest.mjs`,
    `node scripts/routing-surface-parity-selftest.mjs`, and
    `node scripts/routing-architecture-selftest.mjs`; use
    `--enforce-targets` only after the migration phase claims the final
    hot-context contract.

## Periodic Coverage And Pruning Pass

Roughly monthly, or after a batch of routing changes, run the read-only
coverage report:

```bash
node scripts/routing-coverage.mjs
```

For each `promptCoverageGaps` entry (a prompt-driven catalog node with no
benchmark or recovery corpus evidence), decide exactly one outcome. Nodes in
`nonPromptDrivenNodes` are not prompt gaps; verify their event, path, or command
contract through the owning selftest instead:

1. **Cover**: the node guards a real recurring task; add a representative
   prompt to `scripts/routing-benchmark-corpus.json` so future signal edits
   cannot silently break it.
2. **Narrow or merge**: the node duplicates an existing owner or never earned
   an independent trigger; fold it back per the admission test in
   `rules/workflow-management.md`.
3. **Retire**: the boundary no longer exists; remove the node and its
   documents in one change with routing regression coverage.
4. **Keep uncovered**: valid only for nodes whose activation is `explicit` or
   whose trigger is path/command-driven rather than prompt-driven; record why
   a prompt case cannot represent it.

Coverage counts are advisory review signals under
`rules/decision-threshold-governance.md`; zero coverage never auto-removes a
node. Every observed real-world routing miss also enters the corpus during
this pass.

## Generative Signal Validation

The static benchmark corpus remains a deterministic compatibility anchor. The
generative contract in `scripts/devrules-lib/generative-test-contract.mjs`
adds fresh seeded and AI-proposed inputs without allowing the generator to set
the oracle. The reviewing Agent performs this validation pass:

1. Run `node scripts/routing-generative-probe.mjs` and note nodes with match
   rates below 50%.
2. For each low-coverage node, read its `when` clause and `event` from the
   compiled catalog (`hooks/hooks.json`).
3. Generate 5 to 10 realistic user prompts that a developer would actually
   type, varying register (formal vs colloquial), language (Chinese, English,
   mixed), word order, and implicit references. Do NOT simply paraphrase the
   existing `promptPatterns`; invent phrasings a user would naturally say.
   Store them as a bounded packet shaped by
   `templates/devrules/ai-generated-test-cases.template.json`; cases reference
   a pre-registered routing invariant and never include their own expected
   result.
4. Run each prompt through
   `node scripts/routing-query.mjs --repo . --prompt "<prompt>" --json` and
   check whether the expected node appears in the routes.
5. For each miss, determine whether the gap is in the domain gate
   (`routing/root.json` signals) or the node patterns
   (`routing/domains/<domain>.json`). Widen the narrower surface.
6. Add any confirmed real-world phrasing to the benchmark corpus as a
   regression case.
7. Retain the generation seed, exact cases, actual routes, misses, and minimized
   failures in the test receipt, then re-run the generative probe selftest and
   the routing selftest battery.

Different sessions generate different prompts, exposing blind spots that fixed
corpora cannot, while every observed failure remains exactly replayable.

## Behavioral Evaluation For Agent-Facing Changes

Use a behavioral evaluation only when a rule, Skill, hook, injected context, or
host adapter is expected to change Agent decisions, produced artifacts, safety,
latency, or context cost. A typo, link repair, metadata correction, or wording
cleanup with no behavior claim needs only the closest deterministic content
check. A source-text selftest proves that guidance is present; it does not prove
that an Agent follows it.

Before evaluating, state the falsifiable behavior claim and register the
correctness, safety, and cost observations that could disprove it. Then:

1. Pin the Agent host and client version, selected model, task prompt and
   corpus, repository and exact revision, tool permissions, configuration, and
   candidate rule/hook bytes. Keep released, installed, and runtime-loaded
   identities separate.
2. Run at least a baseline without the candidate and a candidate arm. Add a
   concise-control or ablation arm only when it tests whether a smaller
   instruction produces the same behavior. Give every cell a fresh process,
   context, and isolated worktree or equivalent sandbox; explicitly disable or
   select global and project hooks, plugins, Skills, and settings so the
   baseline cannot load the candidate. Confirm isolation from observed startup
   and injection events rather than configuration intent alone.
3. Score the actual repository artifact, diff, command result, or user-visible
   postcondition. Prefer deterministic executable oracles and registered
   invariants for correctness, denial, data loss, trust boundaries,
   accessibility, and other affected safety floors. A model judge may provide
   an advisory qualitative measure, but it does not set its own oracle or
   override contradictory executable evidence.
4. Measure the claimed tradeoff rather than only output size. When context or
   hook cost matters, separate one-time injection/cache-write cost from the
   per-call and per-turn cache-read slope; record tool calls, latency, output,
   resident context bytes or tokens, and task outcome. Treat line count as a
   secondary observation beside concepts, public contracts, inspection
   locations, and contained versus caller-distributed complexity.
5. Retain exact cases, seeds or run order, raw machine-readable scores, failed
   cells, contamination checks, null results, and capability ceilings. Use
   repeated runs and uncertainty estimates when the claim needs comparative
   inference, but do not turn a sample-count or significance threshold into
   automatic promotion authority.

Interpret the result per claim. A smaller diff does not pass when correctness
or a safety floor regresses; a passing deterministic selftest does not upgrade
an unobserved Agent behavior. Candidate guidance remains advisory and
experimental or monitored until a released identity and reviewed real-task
evidence support the claimed effect. Negative or null evidence may narrow,
remove, or leave the candidate unpromoted; it is not discarded because the
mechanism is attractive.

## Promotion Criteria

Promote a suggestion when:

- It appeared in more than one repository or is clearly general.
- It reduces repeated Agent confusion or manual work.
- It does not hard-code a single project's stack, URL, credentials, or naming.
- It can be expressed as a small rule, workflow step, template section, or safe script behavior.
- Its placement decision passed the existing-content reconciliation and
  admission checks, with no unresolved duplicate owner.

## Done Criteria

- Every reviewed candidate has one recorded decision with its reason.
- Promotions reuse an existing owner and carry regression coverage.
- Only `needs-user` decisions reach the user, batched.
- Template files contain no private project data.

Last updated: 2026-08-02
