---
description: Separates private-by-default repository visibility from open-source preparation standards, public promotion, privacy review, and device-local devrules state.
ownership: seed
governs: release
activation: explicit
enforcement: gate
maturity: validated
evidence_basis: audit:devrules-agent-system-2026-07-31
review_after: 2026-10-31
escape_condition: task does not publish or change repository visibility
escape_scope: rule-applicability
decision_owner: user
side_effects: none
applies_to:
  - repository visibility
  - open-source publication
  - public documentation
  - local credentials
---

# Project Publication Governance

Every repository is private unless `devrules/config.json` explicitly sets
`publication.visibility` to `public`. Open-source preparation is an independent
governance choice selected with `publication.standard: open-source`; it never
changes repository visibility.

When a user says a project is "open source" or should follow "open-source
standards", interpret that as `standard: open-source` plus
`visibility: private`. Changing visibility to public requires a separate,
explicit request to publish or make the exact repository public.

## Private projects

- Expect the Git hosting repository to remain private.
- Keep project documentation in the language selected by the project.
- Apply the same secret, credential, privacy, and generated-artifact checks as
  public projects. This open-source safety baseline is universal: no repository,
  private or public, may track credential material. Long-lived secrets live
  only in an ignored `.env.local`, the operating system's secure credential
  store, or a verified secure CLI profile; the publish-readiness secret scan
  and Git-ignore gates run for every publication, not only public ones.
- Do not infer that a repository is open source from a license file, public
  package metadata, or a user account name.

## Open-source-standard projects

Open-source standard is a publication-readiness contract that applies while the
repository remains private:

- project-facing Markdown is English;
- `README.md`, `LICENSE`, `docs/SECURITY.md`,
  `docs/CONTRIBUTING.md`, `docs/CODE_OF_CONDUCT.md`, and
  `docs/CHANGELOG.md` are present and current;
- no tokens, credentials, private absolute paths, personal contact details,
  private service endpoints, machine inventories, or project-private devrules
  memory enter the tracked tree;
- the staged and complete tracked tree is reviewed before the first public
  push and before each release;
- GitHub visibility readback must match `publication.visibility`, which remains
  `private` until the user explicitly authorizes public visibility;
- GitHub Actions is universally denied. Publication never creates, changes, or
  runs hosted workflows; existing `.github/workflows` files are audit errors.
  GitHub remains limited to source history, backup, synchronization, review
  metadata, and development records.

## Public promotion

Public promotion is a distinct external action:

- require an explicit request naming the repository to make public;
- set `publication.visibility: public` only as part of that reviewed promotion;
- rerun the complete open-source, privacy, Git identity, and visibility
  readback gates before declaring publication complete;
- never infer public-promotion authority from `standard: open-source`, a
  `LICENSE`, public-ready documentation, package metadata, or earlier
  preparation work.

## Device-local files

Public repositories must declare both `/devrules/` and `.env.local` in
`.gitignore`, and must not track a project-local `devrules/` instance.

A private repository keeps its own devrules material in its own history and
ignores only the projected template runtime and device-local records.
Project-specific experience belongs to the project repository, never to the
shared template; reusable experience reaches the template only through
reviewed evolution suggestions. The boundary is ownership, not folder names:
files the template sync manages (listed in `devrules/.template-sync.json`) are
the regenerable runtime; everything else under `devrules/` belongs to the
project unless it is device- or task-local (`runtime/`, `reports/`, the sync
record, generated directory contracts, `memory/interaction-log.md`,
`*.local.*`). The generated block ignores `/devrules/*` (Git cannot re-include
a child of an excluded directory, so never `/devrules/`), re-includes
`memory/`, `debug/`, `registry/`, `config.json`, `manifest.json` (the
project's adoption level and modules), `project-directory-contract.extend.json`
and `hooks/hooks.local.json`, and adds an explicit exception for each file the
project authored inside template folders, such as its own rules and workflows.
Template sync regenerates these exceptions, so a new project rule appears as an
ordinary untracked file to commit. Tracking project-owned files does not make
the project a tracked instance; only tracked template-managed files do. Initialization and template sync
replace a previously generated blanket block in place; a project-authored
blanket `/devrules/` line is reported for review, never rewritten.

A private repository that already tracks the projected runtime remains in
tracked-instance mode until an explicit migration, so initialization must not
blanket-ignore `/devrules/` there because doing so would hide newly added
managed files from Git.

Adding `/devrules/` to a public repository's ignore file does not remove files
already tracked by Git. If public promotion finds a tracked instance, the
publication audit blocks until the repository performs an explicit,
repository-scoped index/history migration.

Adding an ignore rule does not remove already tracked files from Git history.
Never mass-run `git rm --cached` during template convergence. Perform that
history/index migration only as an explicit, repository-scoped change after
reviewing the repository's collaboration and bootstrap contract.

## GitHub publication account routing

GitHub repositories follow the account-assignment model recorded in the
developer-account registry; the active `gh` login is never account-selection
authority:

- `github:biggameking` (`assignment.role: daily-development`, provider default)
  is the default daily-development account. A repository without another
  recorded binding resolves to it.
- `github:JaxJayJazz` (`assignment.role: open-source-publication`, explicit
  designation required) is the dedicated open-source release account. Every
  repository the user explicitly designates for open-source publication binds
  to it, and the publish-readiness gate blocks `publication.visibility: public`
  unless the bound account record carries this role.
- Other GitHub accounts remain opt-in per project inventory binding; they never
  become defaults implicitly and one provider declares at most one default
  account.
- Open-source designation is a user decision. An Agent may prepare the
  open-source standard or propose publication, but it must not create, push to,
  or make a repository public under the open-source account, or bind a
  repository to it, without the user explicitly naming that repository for
  open-source publication. Binding the open-source account never grants public
  visibility by itself.

## GitHub accounts and local credentials

The preferred durable local GitHub credential is one authenticated GitHub CLI
profile per account in the operating system's secure credential store. Its
non-secret locator is `gh:<hostname>:<login>`. A verified devrules adapter may
derive that exact profile's token in memory and expose it as `GH_TOKEN` only to
the selected child process. It must discard ambient `GH_TOKEN` and
`GITHUB_TOKEN` overrides while resolving the profile and must not switch the
globally active GitHub CLI account.

When a protected host/CI runtime injection is intentionally selected instead,
each GitHub account has one source variable named
`GITHUB_TOKEN_<NORMALIZED_GITHUB_LOGIN>`, for example
`GITHUB_TOKEN_EXAMPLE_OWNER`; never append a project name. The project
developer-services inventory binds the exact repository to one `accountRef`
and one automation profile. devrules may read only the selected source
variable from an ignored, user-only `.env.local`, then expose it as the
standard `GH_TOKEN` interface only to the selected child process without
leaking the source variable to that child. This compatibility path is not the
durable encrypted local authority.
