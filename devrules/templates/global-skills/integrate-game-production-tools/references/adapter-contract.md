---
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Adapter contract

An adapter is code in this skill, never a JSON command. The only executable IDs are `godogen-runtime-publisher.v1` and `opengame-bounded-tools.v1`.

Each adapter exposes the same six phases:

1. `probe` — check exact repository commit/version, license and environment declarations, path boundary, and approvals without side effects.
2. `plan` — return the structured argv, staging writes, network/provider/spend plan, and rollback/cleanup plan. The default CLI action is this dry-run phase.
3. `execute` — run only a reviewed plan under the staging boundary. This companion skill never evaluates third-party code during tests; environment-dependent execution may return `execution_disabled`.
4. `collect` — normalize logs, outputs, provider task IDs, and artifact metadata.
5. `verify` — validate paths, hashes, manifest schema, approvals, and adapter-specific checks.
6. `cleanup` — remove only directories created by the adapter and only with `--apply`.

The run manifest schema (`assets/schemas/run-manifest.schema.json`) is the evidence boundary. It records the fixed repository identity (actual Git HEAD, `HEAD^{tree}`, and audited license-file SHA-256), adapter version/digest, deterministic input hash, argv array, status, approvals, costs, artifacts, checks, and limitations. Secrets are replaced with `[REDACTED]`; raw token values never enter argv or manifests. A non-Git checkout, short/moving ref, tree mismatch, license-file mismatch, or adapter digest drift fails closed.

Godogen plans a runtime publisher invocation without `--force`, and OpenGame plans a bounded CLI/SDK invocation without `--yolo`. Both reject root/outside/traversal/symlink paths and fail closed on unapproved network, credentials, or spend. Use `python scripts/run_adapter.py --adapter <id> --action probe|plan|execute|collect|verify|cleanup`.
