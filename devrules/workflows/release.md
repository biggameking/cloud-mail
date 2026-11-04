---
description: Generic release readiness workflow for web, desktop, mobile, backend, and package projects.
ownership: shared
governs: release
activation: explicit
enforcement: gate
decision_owner: project
side_effects: external
---

# Release Workflow

Use this workflow when preparing a release, deployment, package publication, or user-facing version handoff.

## Phase 1: Scope Confirmation

- Identify release target: web deployment, desktop build, mobile build, backend service, package, or documentation release.
- Confirm branch, version, changelog source, and release owner.
- Check whether the repository has project-specific release or packaging workflows.
- Determine whether the release changes persistent state, schema/file format, public contracts, mixed client versions, permissions, billing, migration, or recovery. If so, run `production-change.md`; this release workflow does not replace its stage gates.

## Phase 2: Quality Gates

Run the repository's relevant checks:

- Typecheck.
- Lint.
- Tests.
- Build.
- Migration validation.
- Security or dependency checks when release risk warrants them.
- Platform-specific verification for desktop or mobile.
- `production-readiness.mjs --stage design` and `--stage preflight` when a production change plan is required.
- When the repository carries a project showcase (`docs/showcase/`), review its
  narrative for the new version, rebuild it and pass
  `devrules showcase check --repo . --version <new-version>`
  (`project-showcase.md`); a stale page blocks the release.

Record exact commands and outcomes.

For mobile applications, keep development and physical-device evidence in
order. Complete repository checks and the project-owned single-Simulator or
emulator lane first, then package and distribute the exact candidate through
TestFlight internal testing or the platform-equivalent internal track. Run the
physical-device checklist against that distributed candidate through
`ios-physical-device-testing.md`; full audits consume its narrow
`full-audit-external-gate` receipt rather than copying device rules. A development
machine without a connected device records those items as pending release
evidence; it does not block implementation, simulator acceptance, packaging,
upload, or internal distribution. Physical evidence becomes a gate before
public review/release, unless an explicit hardware-dependent feature requires
an earlier check.

Keep evidence layered:

1. fast local static/dependency/contract gates;
2. full local tests and production build;
3. exact target-environment identity, migration/access/runtime/secret-reference
   checks, critical-path smoke, and rollback rehearsal;
4. post-release deployed commit/version, URL/health, affected journeys,
   observability, and rollback readback.

Local success does not authorize or prove an environment write. Evidence
generation should be read-only by default, contain secret references rather
than values, reject unknown fields, and fail closed when target or readback
state is pending.

## Phase 3: Release Notes

Release notes should include:

- User-visible changes.
- Bug fixes.
- Breaking changes.
- Migration or configuration requirements.
- Known limitations.
- Verification evidence.

Map each material user-visible claim to its owning implemented contract and
fresh verification. Distinguish shipped, planned, experimental, limited, and
unverified behavior; a passing build, generated changelog, or writing review
does not by itself prove a feature is available in the released artifact.
Search for stale support, default, command, and compatibility claims before
publication. Do not claim platform support or feature completeness without
verification.

## Phase 4: Packaging Or Deployment

Use the repository's official commands and platform documentation. Avoid hard-coded commands in this generic workflow. If the project has a specific release workflow, follow it after completing this generic readiness pass.

## Phase 5: Post-Release Verification

- Confirm the deployed or packaged artifact exactly matches the approved
  commit/candidate.
- Smoke-test the most important user path.
- Confirm version/changelog matches shipped functionality.
- Read back URL/health and correlate an affected path through the project's
  low-sensitivity observability boundary.
- Confirm the rollback or forward-recovery entry is still available.
- Record any follow-up in project memory or issue tracker.
- After the first verified public/production release readback, update this
  device's shared scheduling registry with `devrules idle priority-set
  --project-id <id> --project-root <repo> --lifecycle launched --apply --json`.
  Preserve any existing manual score. Do not mark a project launched for a
  local build, planned release, failed deployment, TestFlight/internal-only
  candidate, or unverified provider state. On each opted-in device, this
  lifecycle registry is the device-global authority for release precedence.
- For a production change plan, complete its monitoring, reconciliation, and cleanup evidence, then run `production-readiness.mjs --stage post-release`.

## Done Criteria

- Release scope is clear.
- Required checks passed or risks are explicitly documented.
- Release notes are accurate.
- Artifact or deployment is verified.
- Target-environment and deployed-state evidence remain distinct from local
  verification.
- Cross-platform claims have evidence.
- Any triggered production change plan passes its required stage gates.

Last updated: 2026-08-09
