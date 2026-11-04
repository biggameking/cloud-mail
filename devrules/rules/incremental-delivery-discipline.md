---
description: Commit at functional granularity, describe cause and verification, and push in the same session.
ownership: shared
governs: agent
activation: always
enforcement: advisory
decision_owner: project
side_effects: none
maturity: validated
evidence_basis: docs/work-system-audit-remediation-2026-09.md
review_after: 2026-12-19
escape_condition: The repository's owner has stated a different commit or publication policy for that repository.
escape_scope: rule-applicability
---


> **Enforcement declaration.** `advisory` here is deliberate and means the rule is
> followed by reading it, not blocked by a compiled gate. devrules' enforcement-truth
> audit treats `hard` and `gate` as claims that a compiled entry exists in
> `hooks/gate-registry.json`, and claiming one without it is exactly the gap that audit
> exists to find. Compile a gate first, then raise this declaration.
# Incremental delivery discipline

Unpushed local work is one disk failure away from not existing. Commit at the granularity of
a describable functional detail, and publish in the same session.

## Three steps, every change

1. **Pull before working.** `git fetch`, then read `git status -sb` to see how far behind you
   are. Read the difference before merging; do not reflexively rebase a published branch.
2. **Commit when a functional detail is done.** One detail, one commit. Do not accumulate a
   large batch. The message answers three questions: **what functional detail changed, why,
   and how it was verified** — including the test command and its result.
3. **Push once verified.** If the push fails — network, proxy, permissions — retry and
   **report it**, never pass over it silently.

## Granularity

- ✅ `fix(infra): align namespace paths with the desktop workspace id`, with the root cause,
  the blast radius and the verification result in the body.
- ✅ Split: the fix, the test, the documentation.
- ❌ `update`, `fix bug`, `wip`, `临时提交`, or a week of unrelated features in one commit.

## Prohibited

- Credentials, `.env` files, private keys and token files never enter history. Check
  `git status` and `.gitignore` before committing.
- Build output, `node_modules`, virtual environments and large binaries stay out.
- Large regenerable artefacts stay out of history too — **pin their digest** instead.
- `git push --force` and rewriting published history require explicit per-instance
  confirmation.

## Close-out

Before ending a session in which any repository changed, check each one and report what was
pushed, what failed, and why.
