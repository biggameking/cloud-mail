---
description: Cross-platform automation rules for devrules scripts.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Script Governance

Scripts in `devrules/scripts/` automate devrules maintenance. They must be safe to run in repositories with user work in progress.

Scripts are allowed and expected in project instances when they make context, audit, memory, or workflow maintenance repeatable. They are not a license to hide product behavior or project-specific side effects in the rules system.

## Defaults

- Prefer Node.js `.mjs` and standard library APIs.
- Support Windows and macOS paths. Normalize repository-relative paths to forward slashes in config, manifests, and reports.
- Resolve shared-template and workspace roots through the one device-local
  runtime locator defined in `devrules/scripts/runtime-location.md`. Keep
  machine absolute paths out of tracked template and project config.
- Default to dry-run for any command that can write files.
- Require explicit `--apply` for mutation.
- Print planned changes before applying.
- Use managed blocks for edits to human-owned files.
- Be idempotent across repeated runs.
- Retry transient Windows file-lock reads such as `EBUSY` or `EPERM` before failing a batch operation.
- Avoid shell-specific syntax in core scripts. When a shell command is unavoidable, document platform assumptions and provide an explicit report-only or no-op containment path only after the unsupported platform behavior is understood.
- On Windows, non-interactive child processes must not create visible terminal windows. Use `windowsHide: true` for Node child processes, `CREATE_NO_WINDOW` for Rust/Tauri commands, and `Start-Process -WindowStyle Hidden` for PowerShell background launches.
- On macOS, non-interactive automation must not create unbounded Keychain, signing, password, Allow/Deny, Always Allow, sudo, or privacy/security prompt loops. Prompt-prone commands need a preflight explanation, bounded timeout, and one-attempt stop rule.

## File Mutation Rules

Scripts may:

- Create missing devrules instance files.
- Insert or update managed blocks.
- Generate manifests and memory placeholders.
- Preserve existing project manifest maturity, semantic modules, anchor
  candidates, filled project-profile command tables, and local hook
  classifications during template sync.
- Normalize missing hook `scope` metadata without changing hook routing
  behavior. Baseline template hooks default to `universal`; unknown
  project-local hooks default to `local`.
- Create project-local `devrules/config.json` and `devrules/hooks/`.
- Report missing or stale managed README anchors.
- Report batch readiness groups before large-scale initialization.
- Apply batch initialization only to repositories classified as ready, while skipping already-ready and needs-review repositories.
- Bind configured Agent entry files through managed blocks.
- Collect project-local evolution suggestions into the template review file.

Scripts must not:

- Delete human-authored content.
- Downgrade a repository's existing devrules maturity level or blank local
  project facts during template synchronization.
- Rewrite official entry files wholesale.
- Modify secrets, credential stores, or environment files through a generic
  maintenance command. The dedicated `devrules services credential` interface
  is the only shared exception: it requires a structured non-secret
  `credentialRef`, defaults mutations to dry-run, requires `--apply`, never
  accepts a secret as a command argument or prints it, and limits writes to an
  approved backend or an ignored repository-local managed block.
- Run destructive Git commands.
- Apply migrations without the applicable data/environment authority. Routine reversible formatting and code generation within an already-authorized task need no repeated confirmation; inspect their target scope and preserve unowned changes. Production, destructive data changes, and ambiguous targets retain their explicit gates.
- Launch visible terminal windows for background/dev-helper processes unless the user explicitly needs an interactive console.

## Template Scripts Vs Project Scripts

| Script type | Location | Purpose | Promotion rule |
| --- | --- | --- | --- |
| Template script | Shared `devrules/scripts/` | Generic initialization, audit, memory compaction, evolution collection, managed-block maintenance. | Edit only during explicit template-maintenance work. |
| Project script | Repository instance `devrules/scripts/` | Project-local automation for anchors, checks, generated reports, or workflow helpers. | Keep local unless the same need repeats across projects; then write an evolution suggestion. |

Project scripts may call repository package scripts or platform tools only when the workflow explains the side effects. Prefer producing a report over mutating product files. If a project script needs to mutate files outside `devrules/` or managed blocks, it must require `--apply` and document the target scope.

## Cross-Platform Requirements

Shared scripts must run from Windows PowerShell, macOS shells, and Agent tool shells without relying on shell-specific quoting.

Use these conventions:

- Use Node.js filesystem APIs instead of shell pipelines for core logic.
- Normalize stored paths to repository-relative forward-slash paths.
- Read and write UTF-8 explicitly.
- Avoid PowerShell-only `echo` or `Set-Content` behavior for generated source files.
- Avoid Bash-only globbing or process substitution in shared scripts.
- Keep shell wrappers optional and thin when a project needs them.
- Treat file locks on Windows as transient and retry safe reads before failing batch work.

Select the invocation form from the actual host and terminal. Documentation may
show both forms, but an Agent must not paste one platform's shell syntax into
the other:

| Host / caller | Invocation contract |
| --- | --- |
| Node or another programmatic caller | Prefer `execFile`/argument arrays with `shell: false`; pass path and flags as separate arguments. |
| macOS `zsh`/`bash` | Use POSIX quoting and `/` paths, for example `node ./devrules/scripts/devrules.mjs audit --repo "$PWD"`; use `env NAME=value command` only in this lane. |
| Windows PowerShell | Use PowerShell quoting and Windows-native path spelling when invoking a file, for example `node .\\devrules\\scripts\\devrules.mjs audit --repo $PWD.Path`; set environment variables with `$env:NAME = 'value'` before the command. |

Do not carry POSIX `VAR=value command`, command substitution, backslash line
continuation, glob semantics, or executable assumptions into PowerShell. Do not
carry PowerShell `$env:`, `Join-Path`, backtick continuation, or cmdlet output
semantics into a macOS shell. When an Agent execution tool exposes an explicit
shell selector, choose the detected host shell instead of relying on an ambient
default. When the host is unknown, use the Node entry with an argument array or
stop at a read-only plan until the environment is identified.

When a script cannot be cross-platform, mark the platform in its filename or README and provide a visible no-op or report-only containment path. Do not hide unsupported platform failures behind silent fallback behavior.

## macOS Credential And GUI Prompt Rules

Scripts and Agent commands that touch macOS credentials or protected system permissions must be designed for unattended execution.

Prompt-prone surfaces include:

- login keychain reads, unlocks, imports, and private-key access;
- `security find-*`, `security import`, and `security set-key-partition-list`;
- `codesign`, `xcodebuild archive`, `xcodebuild -exportArchive`, notarization, and Apple signing identities;
- browser cookie or password-store decryption;
- `sudo` and macOS privacy/security permission prompts.

Rules:

- Declare the credential or permission surface before running the command.
- Prefer dedicated keychains, scoped API keys, explicit environment variables, or already-authorized credentials over reading the user's login keychain interactively.
- Batch related signing or credential work after a single deliberate authorization window.
- Use bounded timeouts for commands that can hang behind an invisible GUI prompt.
- Stop after the first prompt, auth failure, or timeout. Do not retry in loops, do not launch parallel attempts, and do not keep asking the user for passwords.
- Do not print secrets, decrypted cookies, token values, private keys, or Keychain item values. Clean temporary credential files created for automation.
- If persistent `Always Allow` access is needed, surface the exact tool, keychain item, and tradeoff to the user instead of assuming it.

The developer-service credential interface may use one bounded macOS Keychain
prompt to store or retrieve the exact selected logical credential. Secret
input goes through the native hidden prompt or a verified direct-ingestion
adapter, never a CLI argument. Status checks do not request the value; a
timeout, denial, or authentication failure stops the attempt without retry.

## CLI Contract

All commands should support:

- `--dry-run` as default behavior for writes.
- `--apply` to write.
- `--json` for machine-readable output when practical.
- `workspace` commands that prefer locator `workspaceRoots`, then use tracked
  template configuration only as a compatibility fallback.
- `repo sync-template --repo <repo>` for an explicitly selected adopted
  repository without sibling scanning or initialization side effects.
- `repo checkpoint-template-sync --repo <repo>` for a dry-run classification
  of released, baseline-verified template residue and `--apply` for one
  template-only local commit that preserves all product paths unstaged.
- `workspace sync-template --registered` for the current device's active,
  explicitly template-bound workspace shards; do not require a workspace-local
  template clone or symlink.
- Batch commands that summarize many repositories without dumping every file action by default.
- A safe batch apply command that defaults to dry-run and filters out
  repositories needing individual inspection or judgment.
- Readiness output must clearly state that `readyToApply` means "not compliant yet, but safe to initialize", not "already satisfies requirements".
- Clear exit codes: `0` success, non-zero for command errors.

User-visible CLI behavior is a compatibility contract:

- In `--json` mode, stdout is exactly one valid JSON document. Progress,
  warnings, color, prompts, and human commentary go to stderr or are suppressed.
- Every result identifies the effective target, mode (`dry-run` or `applied`),
  status, and the values or authorities that actually won precedence. Do not
  report requested input as if it were applied state.
- Batch or multi-target results distinguish complete success, skipped targets,
  partial success, blocked targets, and command failure. A partial result must
  not use the same success claim or exit status as complete success unless the
  documented contract explicitly makes partial completion successful.
- Errors state what failed, the bounded target, whether any mutation occurred,
  and the next safe operator action. Do not dump full payloads, credentials,
  private paths, stack traces, or provider responses by default.
- Stable machine fields and exit classes are covered by focused tests. Human
  wording may improve without forcing parsers to scrape prose.
- `--help`, script documentation, examples, and generated command catalogs are
  derived from or checked against the same command registry/schema so stale
  flags and defaults fail verification.

## Script Documentation Contract

Every non-trivial script should have either inline `--help` output or a short entry in `devrules/scripts/README.md` with:

- purpose;
- read scope;
- write scope;
- default dry-run behavior;
- required flags for mutation;
- platform assumptions;
- exact macOS and Windows invocation forms when shell behavior is involved;
- success, partial-success, and common failure output plus exit behavior;
- verification command.

Agents should read `script-governance.md` and the script help before adding or running scripts that mutate files.

## Managed Blocks

Use stable marker comments:

```markdown
<!-- DEVRULES:NAME-START -->
managed content
<!-- DEVRULES:NAME-END -->
```

Automation owns only the content between markers.

## Baseline Commands

```bash
devrules location show
devrules location source
devrules location audit
devrules workspace scan
devrules workspace readiness
devrules workspace apply-ready --apply
devrules scan --root <parent>
devrules batch readiness --root <parent>
devrules batch apply-ready --root <parent> --apply
devrules repo sync-template --repo <repo>
devrules repo sync-template --repo <repo> --apply
devrules repo checkpoint-template-sync --repo <repo>
devrules repo checkpoint-template-sync --repo <repo> --apply
devrules workspace sync-template --registered
devrules workspace sync-template --registered --apply
devrules init --repo <repo> --apply
devrules audit --repo <repo>
devrules workspace terminal-audit
devrules terminal-audit --repo <repo>
devrules memory compact --repo <repo> --apply
devrules evolution collect --root <parent> --apply
```

For large parent directories, run readiness before apply-ready. Repositories
classified as needs-review require individual Agent inspection or project-local
config changes before mutation; the classification prevents blind batching but
does not create a human checkpoint when intent and ownership are provable.

Last updated: 2026-08-01
