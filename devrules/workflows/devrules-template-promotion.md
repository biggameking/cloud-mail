---
description: Promote reusable project-local devrules changes back into the shared template safely.
ownership: shared
governs: release
activation: explicit
enforcement: gate
maturity: validated
evidence_basis: audit:devrules-agent-system-2026-07-31
review_after: 2026-10-31
escape_condition: task does not promote project-local guidance into the shared template
escape_scope: rule-applicability
decision_owner: project
side_effects: external
---

# devrules Template Promotion Workflow

Use this workflow when a project-local devrules rule, workflow, hook, script,
template, or convention may be useful across repositories.

## Goal

Keep the ownership and propagation lifecycle explicit:

1. The shared devrules template is the authority for shared rule, workflow,
   hook, script, and template bodies.
2. `AGENTS.md`, `CLAUDE.md`, Cursor rules, and other Agent entry files remain
   native adapters that point one way to `devrules/always-readme.md`; they do
   not carry copies of shared devrules bodies.
3. Project-specific learning stays in that project's `devrules/`.
4. Reusable learning is abstracted into the shared template only after review.
5. Released shared content converges by ownership and installed module without
   overwriting project-local seed/local content or conflicted shared modules.

## Default Target For Shared-Mechanism Changes

When a request changes a devrules rule, workflow, hook, script, routing
declaration, template, or other shared governance mechanism, treat the
mutable shared-template source returned by `devrules location source` as the
default authority and commit location, regardless of which project exposed
the need. Only an explicit project-local instruction, such as “仅改本项目” or
“本项目专用”, changes the target to `<repo>/devrules`.

Resolve and inspect the source clone before editing. Do not leave a generic
mechanism only in a project repository or create a project-only commit for it.
Project instances receive shared changes through the governed template
release/sync path. When a request intentionally combines generic and
project-local behavior, split the template change from the project change and
preserve their ownership metadata.

Classify ownership separately from applicability:

| Ownership | Promotion behavior |
| --- | --- |
| `shared` | Maintain the reusable body in the shared template and sync it to eligible projects. Whether it runs is still determined by applicability metadata and runtime conditions. |
| `seed` | Maintain only a reusable starter. After adoption, project-local tuning is owned by the project unless a separate generic improvement is promoted. |
| `local` | Keep the body in the project instance. Do not promote it unless a distinct reusable pattern is explicitly reclassified. |

Use `governs`, `activation`, `enforcement`, `decision_owner`, and
`side_effects` to describe when a document applies and how it behaves. Shared
ownership does not mean always-on activation. Infer ownership from a clear
request or existing evidence; ask the user only when ambiguity would materially
change propagation or authority.

## Triggers

- A project-specific workflow or rule starts to look reusable.
- The same devrules gap appears in more than one repository.
- The user asks to make a project-local workflow, rule, hook, or mechanism
  general for all projects.
- A project implementation reveals a safer default that belongs in the shared
  template.

## Inputs

- The affected project instance under `<repo>/devrules/`.
- The mutable shared-template source clone selected by the device-local runtime
  locator.
- Any project-local evolution suggestion in
  `<repo>/devrules/memory/evolution-suggestions.md`.
- Current `repo sync-template`, `batch sync-template`, or
  `workspace sync-template` dry-run output when propagation is needed.

## Steps

1. **Classify ownership and applicability**
   - Infer `shared`, `seed`, or `local` when the request and repository evidence
     are clear. Ask before editing only when the unresolved choice would change
     authority, propagation, or project-local ownership.
   - Write `ownership` plus `governs`, `activation`, `enforcement`,
     `decision_owner`, and `side_effects` into workflow/rule frontmatter or the
     equivalent hook fields before syncing.
   - Treat `shared` as a content-authority classification, not an always-on
     runtime instruction.
   - Keep project-only commands, paths, private services, product naming, and
     release details inside the project instance.
   - Promote only portable rules, workflows, templates, scripts, or safety
     mechanisms.

2. **Start from the project instance**
   - If the need was discovered during concrete project work, update or test the
     project-local `devrules/` behavior first.
   - Record a concise suggestion in
     `devrules/memory/evolution-suggestions.md` when the idea may be generic but
     is not yet promoted.

3. **Abstract before template edits**
   - Remove project names, credentials, private URLs, narrow stack assumptions,
     and one-off commands.
   - Express the reusable part as a small rule, workflow step, template section,
     script behavior, or hook.
   - For shared conditional systems, describe activation, branch selection,
     judgment gates, and side effects before implementation steps.
   - For `seed` systems, make the boundary between reusable starter and
     project-local tuning explicit.
   - Keep the shared Agent-governance layer model-neutral. Inherit the Agent,
     model, and reasoning controls selected by the user or host; do not add a
     default/preferred model or product API request parameters. Provider-specific
     adapters are conditional project architecture after that project selects
     a provider.
   - Keep official Agent entry files as one-way pointers into
     `devrules/always-readme.md`. Do not promote a shared rule body into an
     `AGENTS.md`, `CLAUDE.md`, Cursor, or other entry adapter.

4. **Update and publish the shared template intentionally**
   - Resolve the mutable shared-template source clone with `devrules location
     source`. Edit only that source during explicit template-maintenance work or
     direct user instruction; do not infer it from the current workspace parent.
     `devrules location show` selects the active immutable runtime and is not an
     editable clone. Never check out a branch, commit, or patch files under a
     `releases/v<version>` runtime.
   - Use the source clone's existing primary worktree and configured default
     branch. Do not create a publication/sync-only branch or worktree. The only
     exception is the already-defined case where multiple related feature lanes
     truly must proceed simultaneously or repository policy requires a branch.
   - For shared routes, update `routing/root.json` only when a genuinely new
     bounded domain is required; otherwise update the owning
     `routing/domains/*.json` declaration and compile `hooks/hooks.json`.
     Project-local routes remain in `hooks/hooks.local.json`.
   - Do not promote `local` systems to the shared template.
   - If a promoted hook runs at SessionStart, keep its default path read-only.
     Installing or repairing a persistent scheduler requires an explicit
     `devrules idle ensure-agent --apply` action outside the hook; ambient
     configuration must not turn a SessionStart observation into repair.
   - Do not add, modify, or run GitHub Actions. The universal
     `automation.githubActionsPolicy: deny` makes every workflow file an audit
     error. Shared devrules release verification remains local and portable.
   - Record the template-side decision in
     `devrules/memory/decisions.md`.
   - A request to commit and push shared-template feature or compatible fix work
     always publishes that task's exact commit. If other task paths or hunks are
     explicitly excluded, finish as a checkpoint and leave those bytes
     untouched. The final task that leaves the shared source without excluded or
     unowned delta publishes the accumulated release and triggers local
     convergence without waiting for another instruction.
   - Increment `template.json:revision` for every stable managed-template
     publication. Apply SemVer as defined in `git-multi-device-sync.md`: major for
     incompatible contracts, minor for backward-compatible capabilities, patch
     for compatible fixes/refinement. A revision must never be republished with
     different managed content.
   - Run `devrules source publish-readiness --json`. Conventional commits since
     the latest annotated release calculate the minimum SemVer increment; the
     Agent proves feature completeness from the Goal, routed acceptance,
     focused tests, task delta, and final diff. Do not ask the user to choose
     the version. Push the release commit before creating and pushing its
     annotated tag.
   - Keep `template.json:version`, `scripts/devrules.mjs` `VERSION`, the latest
     `CHANGELOG.md` heading, and the final annotated `v<version>` tag aligned.
   - During editing, run the local content/schema gate:

     ```bash
     devrules audit --repo <source-root> --strict
     ```

     This gate reads working-tree content and may run while the tree is dirty,
     untagged, offline, or not yet published. It does not certify release state.
   - Commit the release on the configured default branch, push that commit,
     create its annotated `v<version>` tag, and push the tag through the
     repository release flow. Then run:

     ```bash
     devrules template release-audit
     ```

     This explicit gate fetches origin and verifies a clean tree, aligned
     release identity, upstream publication, the exact annotated remote tag,
     and that the managed template payload contains no concrete identifier for
     a registered project. Project-local evidence stays in registry/memory or
     the owning project; shared bodies retain only generalized mechanisms.
     Only a passing release audit authorizes project apply. `devrules template
     status --fetch` remains useful observation, but it is not a substitute for
     the release gate.
   - Immediately after a passing release-audit and published `v<version>` tag,
     run:

     ```bash
     devrules template auto-update run --apply --reconcile-ownership
     ```

     This performs the explicit publishing-device convergence wave before handoff
     or waiting for another device's periodic poll.

5. **Sync with baseline protection**
   - Every released-template command that writes into a Git-backed application
     repository opens one mandatory repository-convergence transaction. This
     includes `repo sync-template --apply`, batch/workspace apply,
     `init --sync-template --apply`, and project writes performed by
     `template auto-update`.
   - Template file writes are an intermediate state, not successful
     completion. The owning task must bring the application repository and its
     configured cloud remote to the same latest reviewed commit and leave the
     primary worktree clean before reporting that repository as `applied`.
   - A dry-run may inspect and report an unresolved repository without writing.
     Before apply, follow `git-multi-device-sync.md`: resolve the exact
     repository/account binding, fetch the configured upstream, require the
     primary worktree on the configured default branch, and reconcile
     pre-existing dirty, ahead, behind, or diverged state. Fast forward a
     behind-only repository. For divergence or content conflict, inspect both
     histories and merge intended behavior; never reset, force, choose one side
     wholesale, or hide work in a stash.
   - Snapshot project-local state before applying:
     `devrules/manifest.json`, `devrules/config.json`,
     `devrules/memory/project-profile.md`, and
     `devrules/routing/`, the generated `devrules/hooks/hooks.json`, plus
     `devrules/hooks/hooks.local.json` when present.
   - Invoke the stable launcher, which resolves the one device-local shared
     template. Do not invoke a project's copied `devrules/scripts/devrules.mjs`
     as the control plane. Audit the locator, then for one explicitly selected
     repository run:

     ```bash
     devrules location audit
     devrules repo sync-template --repo <repo>
     devrules repo sync-template --repo <repo> --apply
     ```
   - An unblocked repository sync also refreshes configured root Agent entries
     and the Cursor routing card. Use `repo refresh-entries` only when repairing
     that entry layer without changing the template instance.

     This command uses the transactional template-sync path followed by the
     focused entry refresh. It does not scan sibling repositories or run full
     initialization, source discovery, or README-anchor generation.

   - For an explicitly reviewed propagation across all repositories
     registered and bound to this shared template on the current device, run:

     ```bash
     devrules workspace sync-template --registered
     devrules workspace sync-template --registered --apply
     ```

   - The immediate auto-update run above is the normal publishing-device wave;
     do not also run the workspace-wide manual apply merely as duplicate
     propagation. Other devices rely on their opted-in template-auto-update
     schedulers for periodic cloud polling and convergence.

   - A device may instead opt into the independently scheduled released-template
     convergence path in `template-auto-update.md`. SessionStart remains
     read-only; installing that scheduler is a separate explicit device action.

   - Use `batch sync-template --root <workspace> --apply` only when a single
     workspace parent is intentionally in scope.
   - Treat `conflict` as an intentional module protection signal. It means a
     project file differs from the last known template baseline. That module,
     its dependent modules, and any atomic peers are deferred; unrelated safe
     modules may still apply atomically and report `partial=true`, but the
     repository is not convergence-complete and must not be reported as fully
     `applied`.
   - Template authority failures, unsafe state structure, target topology
     changes, or source/target revalidation failures are global blockers and
     leave every managed byte unchanged.
   - Treat invalid or unverifiable `.template-sync.json` as a separate
     fail-closed state. `--adopt-current-baseline` preserves every current file
     as project-owned. For a deliberate ownership migration, inspect the
     dry-run and use `--reconcile-ownership`; current `shared` files converge to
     the release while `seed` and `local` bytes remain project-owned. Do not
     hand-edit hashes or ownership to bypass the gate.
   - Do not use full-copy replacement to bypass conflicts.
   - Do not use `init --sync-template` as the routine propagation command for
     already adopted repositories. If it is used for targeted repair, verify it
     preserved existing project maturity, source roots, semantic modules,
     command tables, and local hook classifications.

6. **Resolve conflicts through explicit semantic review**
   - For each conflicted project file, perform a semantic three-way comparison
     among the recorded template baseline, the current project content, and
     the new released template.
   - Merge every compatible generic improvement while preserving intentional
     project-specific behavior in its correct project-owned owner. Do not use
     timestamps, filenames, `ours`, `theirs`, or whole-file replacement as the
     decision rule.
   - Refresh the baseline only after the merge decision is clear, the merged
     file has been reviewed, and the template dry-run no longer reports that
     conflict.
   - If the correct merge depends on a product, security, legal, or ownership
     decision that cannot be inferred safely, stop the affected repository
     before further apply. Record the exact conflict and owner; do not leave an
     uncommitted partial merge.

7. **Verify and publish every application repository**
   - Run `devrules audit --repo <source-root> --strict` while editing the
     shared template.
   - Run `devrules template release-audit` after the release commit and
     annotated tag are published and before project apply.
   - Run `devrules batch readiness --root <workspace>` for every explicit
     workspace parent that received changes.
   - Run `devrules audit --repo <repo>` for every repository that received
     changes.
   - Diff the project-local snapshot from step 5 and confirm no local project
     facts were blanked or downgraded by template propagation.
   - Run the repository-native checks selected for the changed managed
     surfaces. Inspect and stage only the reviewed template/entry changes plus
     any explicit semantic-conflict merge; never sweep unrelated local work
     into the commit.
   - Commit the application update on the configured default branch. Fetch
     again immediately before push. If the remote advanced, inspect and merge
     both sides, rerun the affected checks on the integrated tree, then push
     through the exact registered GitHub account/repository binding.
   - Fetch after push and require all of the following before reporting the
     repository `applied`: local `HEAD` equals its upstream SHA, `ahead=0`,
     `behind=0`, no unresolved/conflicted index entries, and
     `git status --short` is empty. A push failure, remote race, unresolved
     merge, untracked artifact, or locally ahead commit is `deferred`/blocked
     completion, not success.
   - For a workspace wave, settle and verify each repository independently.
     One repository's conflict must not be hidden by an aggregate success
     count, and the final summary must list every non-clean or non-equal
     repository.
   - Search for the promoted mechanism across project instances when the change
     must be present everywhere.
   - Report cloud-current clean repositories, skipped repositories, conflicts,
     push/readback failures, and remaining owner decisions.

## Do Not Promote

- Secrets, credentials, tokens, private URLs, customer data, or raw logs.
- One project's release path, product terms, app IDs, service names, or local
  scripts unless they are generalized.
- Experimental ideas that have not improved real project work.
- Changes that belong in application code instead of devrules.

## Done Criteria

- The project-local need is preserved in the project instance.
- The reusable part is generalized in the shared template.
- Ownership and applicability metadata are present and valid.
- Shared rule bodies live in devrules; Agent entry files contain only native
  guidance and one-way devrules pointers.
- No shared default selects an Agent/model, reasoning strength, provider, or
  product request parameter.
- No managed shared payload contains a registered project's concrete name,
  identifier alias, source path, release fact, or branded case-study label.
- The template decision is recorded.
- The local strict content/schema audit passes, and the explicit release audit
  passes before any project apply.
- Eligible projects receive the change through baseline-protected sync and
  finish on the configured default branch at the same latest commit as their
  fetched cloud upstream.
- Conflicts are semantically reviewed and merged. A conflict that needs an
  unavailable owner decision defers the affected repository without leaving an
  uncommitted partial merge.
- Every repository reported `applied` has `ahead=0`, `behind=0`, no conflicted
  index entries, and empty `git status --short`.

Last updated: 2026-07-29
