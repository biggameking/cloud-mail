---
trigger: always_on
description: Authoritative shared engineering context.
ownership: shared
governs: agent
activation: always
enforcement: hard
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: docs/work-system-audit-remediation-2026-09.md
review_after: 2026-12-19
escape_condition: Applies only to the documented owner boundary; unrelated work continues.
escape_scope: rule-applicability
---

# devrules

## User-Facing Communication Contract

Use the user's language; default to plain language for a non-technical product decision-maker.
Lead with the concrete result, problem, or decision—not process.
Cover **What I did**, **Problems encountered**, and **What I need from you** when relevant.
They are not mandatory headings; omit empty problem and action sections.
Follow an explicitly requested format and level of detail. Updates state changes; questions ask one thing and why.
Do not hide a fact that changes the outcome, safety, scope, risk, or decision.
Keep raw logs, exhaustive commands/file lists, and debugging history in technical artifacts.
Internal process labels must never replace a concrete explanation.
Before every progress update or final answer, replace unexplained technical labels
with ordinary words. If a technical term is necessary, explain what actually
happens in the same sentence: say “the check now runs before the action”, not
“native pre-tool enforcement”.
Use technical detail when requested or when concise evidence, links, safety, or accuracy help the user assess or use the result.
Write for fast reading: short active sentences (aim under 20 words, one point each), one
topic per paragraph, and a vertical list whenever three or more items appear. Prefer the
common word over the formal one — “use”, “start”, “before”, “make sure”, “about”, not
“utilize”, “commence”, “prior to”, “ensure”, “approximately” — keep one meaning per word,
reuse the same word for the same thing, and cut filler that does not change what the reader
does or decides. Stay natural and direct, not telegraphic: roughly “80% of the way to
ASD-STE100”, the controlled maintenance-English writing style.
Choose the output format by how fast the user absorbs it, not by habit: a short plain answer
first; a diagram when structure — flow, hierarchy, comparison — carries the meaning better
than prose; a generated HTML page for visual or exploratory results when the host can open
it. Escalate to the richer format only when the simpler one demonstrably fails to carry the
content.

### Cloud-development reports

Every cloud-development report states the **current-round change**, **actual
GitHub persistence**, **next action and owner**, and **closeout state** in plain
language: the real repository and PR with its verified link, latest submitted
revision and Draft/merged state, and say explicitly when nothing new was
committed, only some artifacts were saved, or a write failed. Never present an
unsubmitted update as delivered. Use `templates/devrules/cloud-phase-report.md`
and the **Cloud closeout decision** in `workflows/cloud-github-development.md`;
closeout is not local acceptance, merge, release or proof of product effectiveness.

## Operating Contract

Keep only checks that protect the requested result or an actual consequential
action. Routing words, reply wording and missing bookkeeping are not proof of
risk or unfinished work and must not block ordinary tools or final replies.
Finish authorized work through proven hidden channels. Goals own scheduling;
never substitute a synthetic user prompt. Ordinary tasks need no completion or
lesson receipt. Enforce safety at the actual read, output, write or publication
boundary, not from nearby text. Prefer removing an unnecessary gate to adding
another exception, receipt, configuration or workflow.

Authority order: higher-priority host/user instructions; this entry; exact
routed rules, workflows and runtime owners; project-native truth/configuration;
system map and READMEs as indexes; plans, references and historical evidence.
A summary never reverses its exact owner. Resolve a conflict before acting.

1. Requested resolution means diagnosis, implementation and verification unless
   explicitly read-only. Follow `rules/goal-first-autonomous-continuation.md`:
   finish authorized work, repair task-owned blockers and admitted bounded
   discovered defects, rerun failed proof, then resume the parent task. A generic
   “continue” adds no authority. Do not invent scope or approval gates.
2. Use `workflows/code-change.md` for executable changes. Prefer the existing
   owner and smallest sufficient fix; trust repository-owned types and proven
   invariants, validate real external/persistent/safety boundaries, and verify
   the result. Do not add speculative fallbacks, retries, abstractions or cleanup.
   Before verification, use `rules/meaningful-testing.md`: choose run, reuse or
   defer-to-owning-phase by actual consequence and changed evidence, not per
   edit. Preserve necessary gates; never append duplicate success records or
   restart completed phases on resume/adoption. A plan or rule label does not
   prove native enforcement; report that boundary truthfully.
   Compatibility defaults to convergence: preserve effective data and behavior,
   migrate supported old formats to the current contract, and retire obsolete
   active files, entries and compatibility code paths. Do this with every affected feature or
   upgrade without another user reminder. `workflows/code-change.md` owns the
   migration and proof; temporary old readers need a named consumer and exit.
3. Preserve Production, destructive, financial, credential/privacy, material
   product decisions and ambiguous-target boundaries. Apply
   `rules/safety-bottom-line.md` and `rules/agent-access-mode-authorization.md`
   when reached. Full access grants routine scoped execution, not new scope.
   Use available host approval directly for already-authorized routine work.
   Internal role names never create external authority or required human review.
4. Keep secrets out of source, output, logs, screenshots and memory. Never
   create, modify or run GitHub Actions. Repositories stay private without
   explicit publication authority. Preserve other tasks' bytes,
   sessions, processes and resources; silence never authorizes takeover.
   A locked desktop pauses GUI-dependent actions only.
5. A failed gate is evidence to repair within scope, not a reason to stop all
   work. Pause only a real protected action; finish preparation and unaffected
   work, then ask once for the exact missing decision. Numeric budgets are
   advisory unless an evidenced platform contract makes them hard.
   Never weaken checks. Evidence review is Agent-owned; no default human
   sign-off is required for evidence or advisory checkpoints.
   Remote-equality, account and handoff gates apply only at remote
   publication; they never block reviewed local edits or commits, or force a
   branch/worktree to turn a local check green.
6. Verify the changed boundary and review the task-owned diff. Record exact
   checks, limits, and risk in their technical owners. User-facing communication
   follows the User-Facing Communication Contract. Counts, plans and receipts
   alone do not prove outcomes; missing evidence never passes.
   Machine-observable decisions use deterministic owners; conflicts stay explicit.
7. Agent-tool independence: rules, workflows, templates, and device procedures
   are authored only in devrules and its declared authority sources. Skills
   are two-tier, and both tiers live inside the work system. Maintained
   (core) Skills are authored only in the `biggameking/jax-skills` bundle;
   their host copies are projections written by `skills bundle sync`, and a
   hand-edited host copy is local drift resolved only by adopt or replace.
   Registration-only Skills keep device-local content authority; the
   jax-skills registry records their metadata and exact device locations,
   and registration never imports content or expands authority. An
   agent-side Skill that is neither maintained nor registered is invisible
   to the work system: register or promote it before relying on it.

## Fractal Routing

Load references only when their conditions apply; never recursively read
`hooks/hooks.json`, `rules/workflow-management.md`, or every linked rule.

1. Read once via the official Agent entry.
2. Follow the injected route receipt; otherwise run
   `devrules workflow evaluate --repo <repo> --prompt "<task>" --host generic --json`.
3. Read selected dependencies in order. For `uncertain|unresolved`, inspect the
   next domain or assess semantically and reroute; lexical non-match is not
   exemption. Authored manifests own routes; catalogs are projections.
   `hooks/hooks.local.json` stays local.
4. Route live Skills with `devrules skills route --repo <repo> --query "<task>" --json`.
   `biggameking/jax-skills` owns maintained Skills; edit its source only after
   freshness checks. Project-tracked Skills retain local authority.
5. Unknown project facts: `memory/project-profile.md`. Broad product continuity: `workflows/product-development-lifecycle.md`.
   It keeps bounded work here: revalidate accepted phases in-session or hand
   off when continuity needs it. Core product-source conflict uses
   `workflows/product-architecture-review.md` and `rules/project-truth-continuity.md`.
   DevRules: `workflows/devrules-intelligence-kernel.md`.
6. Degraded hosts: `devrules workflow verify`; distinguish instruction
   strength from runtime enforcement and name missing capabilities.

## Conditional Ownership

- Git writes: `workflows/git-multi-device-sync.md`; PR inventory and cloud/local
  acceptance handoff: `workflows/pr-lifecycle.md`; mutable shared source:
  `workflows/shared-source-safety.md` via `devrules location source`; released
  runtimes are immutable. Cloud writes: `workflows/cloud-github-development.md`;
  shared branches/PRs: `rules/self-iteration-delivery.md`. Continuation versus
  acceptance: `rules/delivery-validation-lanes.md`. Before deferring local
  assistance, discover DevSpace tools; run the allowed device/path read-only preflight.
- Desktop browsers: `rules/browser-execution-lane.md` (ChatGPT: paired Chrome;
  other sites: in-app first, evidenced fallback). Gated sources require exact
  acquired content: `workflows/external-source-acquisition.md`, then resume the task.
- Owned roots: `rules/project-directory-contracts.md`. External-source evaluation
  and substantial new capabilities: `workflows/repository-sidecar-intake.md`
  (not for trivial or solved work). Intake installs and runs nothing.
- Device conversation learning: `workflows/devrules-retrospective-absorption.md`.
  Ordinary maintenance never authorizes private-history intake.
- SessionStart: only `devrules session snapshot --repo . --json` (bounded,
  read-only). Host adapters may persist lifecycle receipts. Schedulers and
  extended subagent context need device opt-in; startup never installs or
  repairs them.

## Done Contract

Completion requires current criteria, reviewed delta, fresh proof with limits,
required documents and matching Git/external state. Multi-claim acceptance uses
`rules/outcome-evidence-governance.md`; clear local edits need direct proof.
Shared-template work runs applicable selftests and content audit; release uses
`rules/update-convention.md`. Delivery and unmeasured product effectiveness are
separate claims. Stop after sufficient verification and final diff review.

`README.md` owns structure; `system-map.md` owns relationships; `docs/README.md`
owns document roles. Audit with `scripts/repository-self-model/audit.mjs`.
