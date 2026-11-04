---
description: Phase 0 workflow for strict Design Hub contract validation, source inspection, project authority discovery, and create-only Session initialization.
ownership: shared
governs: product
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Design Hub Session — Phase 0

## Entry conditions

Use this workflow only when the Design Intelligence Hub route is selected. Ordinary UI work continues through `ui-execution-contract.md`; exact visual reproduction continues through `reference-ui-reproduction.md` and the fidelity Skill.

Phase 0 can establish a contract-ready Session. It cannot generate design directions, run aesthetic critique, learn preferences, or compile project design authority.

## 1. Inspect status

Run:

```bash
devrules design-hub status --repo <repo> --json
```

The result must identify:

- implemented and planned capabilities;
- source registry and atlas integrity;
- storage policy;
- bounded project identity;
- discovered product and design authorities;
- readiness, coarseness, or authority conflicts.

The public result must not expose absolute project paths or sensitive file contents.

## 2. Inspect sources when relevant

```bash
devrules design-hub source list --json
devrules design-hub source inspect --id <source-id> --json
```

Only metadata is returned. Do not fetch, execute, copy, or distribute source bytes through this command.

Before using any optional adapter or asset source, independently review the exact version, component license, asset rights, privacy, maintenance state, project fit, and declared `notFor` boundary.

## 3. Author a Design Brief

Start from:

```text
templates/design-hub/design-brief.template.json
```

The Brief must use authentic product content and current project facts. Required elements include:

- current project/product/design authority digests from `status`;
- established/open/reference-study/exact-reproduction/audit-repair mode;
- risk level;
- Surface IDs, reachable states, viewports, and platforms;
- primary task and P1/P2/P3 hierarchy;
- authentic content fixtures;
- constraints and protected behavior;
- current owners;
- unresolved questions;
- success evidence.

Do not use generic filler, invented metrics, or a visual trend as product truth.

Validate before planning:

```bash
devrules design-hub validate --kind design-brief --input <brief.json> --json
```

## 4. Dry-run Session initialization

```bash
devrules design-hub session init \
  --repo <repo> \
  --input <brief.json> \
  --session-id <session-id> \
  --json
```

Dry-run returns the exact create-only plan, content digests, authority binding, and `planDigest`. It performs no write.

Review all targets. They must remain inside:

```text
devrules/reports/design-hub/<session-id>/
```

The candidate plan must remain empty and explicitly blocked at Phase 0.

## 5. Apply the reviewed plan

Apply requires the reviewed timestamp and exact plan digest:

```bash
devrules design-hub session init \
  --repo <repo> \
  --input <brief.json> \
  --session-id <session-id> \
  --created-at <reviewed-ISO-timestamp> \
  --expected-plan-digest <sha256:...> \
  --apply \
  --json
```

The command must fail if:

- project or authority digests changed;
- the Brief changed;
- the plan digest changed;
- a target is a symlink or escapes the report root;
- a different file already occupies a target;
- a prohibited secret or absolute path reaches a public artifact;
- a deferred capability appears as executed.

An identical existing bundle may return `current`; it must not rewrite the files.

## 6. Verify the bundle

Verify all four files with the strict validator:

```bash
devrules design-hub validate --kind design-brief --input <session-dir>/design-brief.json --json
devrules design-hub validate --kind design-session --input <session-dir>/design-session.json --json
devrules design-hub validate --kind candidate-plan --input <session-dir>/candidate-plan.json --json
devrules design-hub validate --kind session-bundle-receipt --input <session-dir>/session-bundle-receipt.json --json
```

Confirm:

- authority digests still match the target repository;
- receipt file digests match the written files;
- file permissions are private where supported;
- no report file has been promoted to project design authority;
- no candidate, preference, render, external source byte, or model observation entered Git.

## 7. Handoff

A Phase 0 handoff states:

- Session ID and mode;
- current authorities and open conflicts;
- Design Brief digest;
- exact report paths;
- implemented capability `design.hub-contract@1`;
- deferred capabilities and why they are unavailable;
- next approved phase or owning UI workflow;
- evidence limitations.

Never describe a contract-ready Session as a selected design direction or completed UI design.

## Failure recovery

- **Authority drift:** rerun status and deliberately revise the Brief; do not reuse the stale plan.
- **Existing different target:** inspect manually and choose a new Session ID; never overwrite.
- **Lock held:** stop; do not delete an unknown lock or bypass exclusivity.
- **Partial write:** the command removes only unchanged files it created, then reports the failure.
- **Source digest mismatch:** stop source inspection and reconcile the reviewed atlas change before continuing.
- **Unsupported later capability:** hand off to the current project/UI owner and record the capability as deferred.
