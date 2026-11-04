---
description: User-designated open-source publication workflow routing a repository to the dedicated open-source GitHub account with explicit designation, open-source standard preparation, secret gates, and public-promotion review.
ownership: shared
governs: release
activation: explicit
enforcement: gate
decision_owner: user
side_effects: external
applies_to:
  - open-source publication
  - GitHub account routing
  - repository visibility promotion
---

# GitHub Open-Source Publication

Use this workflow only after the user explicitly designates a named repository
for open-source release. Open-source publication is never inferred from a
license, documentation language, account name, or Agent initiative. Follow
`../rules/project-publication-governance.md` throughout; this workflow adds the
account-routing and promotion procedure.

## Phase 1: Designation and account binding

- Confirm the user's explicit designation names the exact repository.
- Resolve the account record marked `assignment.role: open-source-publication`
  with `requiresExplicitUserDesignation: true` as the publication account.
  Never publish open-source repositories under the account record marked as the
  provider-default daily-development role, and never switch accounts
  silently.
- Record the binding in the project developer-services inventory:
  `owner/repository` under the publication account's login, default branch,
  and its recorded `gh-write` automation profile.
- The repository is created private under the open-source account. Binding the
  open-source account grants no public visibility.

## Phase 2: Credential and commit identity

- Activate credentials only through the recorded automation profile: the
  publication account's recorded secure CLI profile, or its scoped token
  environment variable from an ignored `.env.local` narrowed to `GH_TOKEN` in
  the selected child process only. Never copy token values into the tracked
  tree, shell startup files, or task transcripts.
- Record the account's `commitIdentity` (verified `user.name`/`user.email`)
  once established; set it as repository-local Git configuration. Until then,
  publish-readiness reports a commit-identity review item instead of passing
  silently.

## Phase 3: Open-source standard preparation

- Set `devrules/config.json`: `publication.standard: open-source` while
  `publication.visibility` stays `private`.
- Complete the open-source contract: English project-facing Markdown;
  `README.md`, `LICENSE`, `docs/SECURITY.md`, `docs/CONTRIBUTING.md`,
  `docs/CODE_OF_CONDUCT.md`, `docs/CHANGELOG.md`.
- Remove tokens, credentials, private absolute paths, personal contact
  details, private endpoints, machine inventories, and project-private
  devrules memory from the tracked tree; keep `.env.local` and device-local
  state ignored.
- Run the full secret scan and `devrules repo publish-readiness --fetch
  --verify-host` until every blocking reason is cleared.

## Phase 4: Public promotion (explicit user request only)

- Public promotion requires a separate, explicit user request naming the
  repository. Preparation under the open-source standard never authorizes it.
- As part of that reviewed promotion: set `publication.visibility: public`,
  rerun the complete open-source, privacy, Git-identity, account-role, and
  visibility-readback gates, and confirm the publish-readiness account-role
  gate passes (public visibility requires the bound account's
  `assignment.role: open-source-publication`).
- Read back GitHub visibility after the change and verify it matches the
  configured value before declaring publication complete.
- GitHub Actions remain universally denied; publication never creates or runs
  hosted workflows.

## Safety stops

- No explicit user designation for this repository → do not bind the
  open-source account; continue daily development under the default account.
- Credential material found in the tracked tree → block publication, remove
  and rotate, then rerun the gates.
- Account readback mismatch (wrong login, wrong repository, wrong
  visibility) → block the write and report; never guess or auto-switch.
