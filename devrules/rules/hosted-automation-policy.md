---
description: Deterministically prevent GitHub Actions from becoming a project or devrules execution dependency.
ownership: shared
governs: agent
activation: always
enforcement: hard
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: scripts/global-devrules-selftest.mjs; scripts/pi-gate-guard-selftest.mjs
review_after: 2026-12-19
escape_condition: The task neither mutates nor runs GitHub Actions and does not claim repository-wide policy adoption; existing unrelated files remain audit debt.
escape_scope: rule-applicability
compile:
  pi:
    mode: enforce
    escape: "GitHub source history, backup, review metadata, issue templates, and other non-workflow repository metadata remain allowed; project verification must run locally or through another explicitly selected non-GitHub-Actions system."
    protect:
      - tools: [edit, write, apply_patch]
        path: '**/.github/workflows/**'
        remediation: "Do not create or modify GitHub Actions workflows. Replace the intended gate with repository-native local verification and record its command in the project-owned verification contract."
      - tools: [bash, exec_command, shell]
        command: '(?:^|[\\/\s\x27\x22`])\.github[\\/]+workflows(?:[\\/\s\x27\x22`]|$)'
        remediation: "Do not create, generate, copy, or modify GitHub Actions under .github/workflows through shell commands. Implement the same verification as a repository-native local command instead."
---

# Hosted Automation Policy

GitHub Actions is not an allowed execution lane for devrules-managed work. This
is a deterministic invariant rather than a semantic routing preference: it
applies even before a new repository has installed its project-local devrules
instance and even when prompt routing finds no workflow.

The protected surface is exactly `.github/workflows/**`. GitHub remains
available for source history, backup, synchronization, review metadata, issue
templates, and other non-workflow repository metadata. A project that needs a
quality gate owns a repository-native local command, script, or supported
non-GitHub-Actions system selected explicitly by the project.

## Runtime Contract

- A host with a pre-tool event blocks matching file and shell mutations before
  execution and returns the local-verification remediation.
- A host without a pre-tool event may report only `instrumented`; it must not
  claim that this policy is enforced.
- Repository adoption audits detect pre-existing workflow files. They cannot
  pass a repository-wide compliance claim while those files remain, but an
  unrelated task can complete without modifying pre-existing user bytes.
- Prompt and skill routing may explain or suggest local verification, but they
  are not the enforcement owner for this invariant.

## Acceptance

- Direct writes, edits, patches, copies, generators, and shell commands aimed
  at `.github/workflows/**` are rejected before execution on every host that
  declares a conforming pre-tool gate.
- `.github/ISSUE_TEMPLATE/**` and ordinary GitHub metadata remain unaffected.
- The same behavior holds from an adopted repository, an unadopted new child
  repository, and its workspace parent.
- Existing workflow files remain strict repository-adoption audit errors.
  Completion gates bind to the active task's obligations and owned mutations;
  mere file presence never vetoes every task in that repository. Replacing
  existing workflows requires that migration to be inside the user's scope.
