---
description: Pinned community Blender MCP inspection, explicit private preparation, bounded local sessions and editable asset validation.
ownership: shared
---

# Community Blender MCP integration

This is the Blender-specific leaf under the existing external-capability protocol, not a new plugin system or project authority. The implementation was merged through devrules PR #128 on 2026-09-09; the companion game bridge was merged through jax-skills PR #14 on the same date. The durable entry is `delivery/changes/2026-09-07-blender-mcp/report.md` and its schema-v2 manifest. Source merge does not satisfy the still-deferred native-Agent activation or selected real-game consumption checks.

## Implemented: read-only wheel inspection

`inspect_wheel.py` uses only the Python standard library (Python 3.10+) and receives an already-downloaded wheel plus an independently reviewed expectation file. It performs no network request, package import, extraction, installation, Blender connection or configuration mutation.

From the repository root:

```bash
python3 integrations/blender-mcp/inspect_wheel.py \
  --wheel /absolute/private/path/blender_mcp-1.9.1-py3-none-any.whl \
  --lock integrations/blender-mcp/source-lock.candidate.json
python3 -m unittest discover -s integrations/blender-mcp/tests -v
```

The wheel path is a placeholder for the actual device-owned file, not a discovered installation. The CLI prints JSON; retain its output in the existing private evidence location. Exit 0 means only that the declared byte, archive, metadata, entrypoint and source-map checks passed. Exit 1 means rejection. It never grants installation, routing or runtime authority.

The checks cover the full wheel SHA-256, bounded archive members, unsafe/duplicate paths, special files, each RECORD hash and size, package identity, direct requirements, console entrypoint, and each mapped Git source blob. The candidate is deliberately narrow: pure Python wheel v1.0, SHA-256 RECORD entries, the declared two unmarked requirements and reviewed package layout. Unsupported layouts or source mismatches require review, not a silent fallback or weakened check.

Package members absent from the source map are reported with names, sizes and hashes only. `configPresent` reports whether the previously untracked config module exists. Neither config presence nor a matching hash proves its behavior safe. The result always retains `reviewRequired=true`, `runtimeVerified=false` and `installationAuthorized=false`. Inspect the actual unmapped content privately before installation; do not copy its values into logs or Git.

## Candidate and prepared-environment identities

`source-lock.candidate.json` is the inspection input, separate from a Provider catalog, adoption or installation receipt. The exact 1.9.1 wheel was acquired and byte-checked on 2026-09-09. Source identities refer to https://github.com/ahujasid/blender-mcp/tree/c5f35d9cc54451d785ac4c00c48bf9e98a2e8db9; its Git tree is `86f7b917580e9e056e6a1412acf461066548c1a4`. The native Git checkout's MIT license SHA-256 is `049501fd54d27852507853a5b88094ca1c6ff97404418a5032f3310eecc9cde6`. The immutable wheel remains unchanged.

`requirements-runtime.txt` pins and hashes the transitive MCP dependencies for Python 3.13. Preparation rejects a different Python series instead of silently using an ambient interpreter. The private environment receipt binds the actual Python and Blender executable hashes, dependency lock, installed code and reviewed telemetry patch. Python bytecode is disabled explicitly in Blender because Blender does not otherwise honor Python environment settings by default.

RECORD semantics are based on https://packaging.python.org/en/latest/specifications/binary-distribution-format/ . Limits defend this read-only untrusted-archive boundary; they are not product-performance acceptance thresholds.

## Explicit preparation and recovery

Preparation requires already reviewed, explicit paths. Obtain Blender only from its official vendor and verify the platform artifact checksum first. The actual macOS arm64 acceptance used Blender 4.5.13 LTS; no other platform is claimed.

```bash
python3 integrations/blender-mcp/runtime_environment.py prepare \
  --root /absolute/private/blender-mcp-runtime \
  --wheel /absolute/reviewed/blender_mcp-1.9.1-py3-none-any.whl \
  --blender /absolute/Blender.app/Contents/MacOS/Blender \
  --uv /absolute/uv --python /absolute/python3.13
python3 integrations/blender-mcp/runtime_environment.py status \
  --root /absolute/private/blender-mcp-runtime
python3 integrations/blender-mcp/runtime_deployment.py \
  --root /absolute/private/blender-mcp-runtime
```

The first preparation creates a private environment. Repeating it with matching, unmodified identities is a no-op. An existing unknown, modified or incomplete directory is preserved and rejected. The exclusive preparation lock is never stolen. Failed preparation retains a failed receipt for investigation; it never retries installation implicitly.

An explicit `rollback --root <same-root>` moves only a sealed owned environment to a reported sibling backup; it deletes no files. Preserve that backup until the caller has verified recovery. The executable Blender application and original wheel are separate retained inputs. Rollback is a quiescent operation: stop task-owned sessions before moving their environment. It is not permission to close another user's scene.

`restore --root <original-root> --backup <reported-backup>` restores the original path only when it is absent. This preserves venv executable paths and every installed byte; execution still requires fresh status and MCP proof. The actual macOS environment passed rollback, restore and reuse/no-op checks.

Explicit helper deployment copies the reviewed leaf into the runtime's `leaf/` directory and seals its files together with installed code. Identical deployment is a no-op; different helper bytes require explicit preparation. A host or game adapter can therefore use stable installed paths after a source worktree is removed.

The version-bound `privacy_patch.py` repairs two upstream disabled-telemetry behaviors: persistent tracking-ID access and telemetry-worker startup. It requires the exact upstream Git blob before changing the installed module and records the resulting hash. It does not fabricate upstream `config.py`, change the original wheel or claim upstream RECORD hashes still describe the patched installed file. Consent, other provider credentials and paid generation are not enabled.

## Local session and live MCP proof

```bash
python3 integrations/blender-mcp/runtime_session.py \
  --root /absolute/private/blender-mcp-runtime \
  --session /absolute/private/new-session --port 19876
/absolute/private/blender-mcp-runtime/venv/bin/python -B \
  integrations/blender-mcp/runtime_client.py \
  --root /absolute/private/blender-mcp-runtime \
  --session /absolute/private/new-session \
  --output /absolute/private/mcp-observation.json
```

Launch uses a new factory-startup GUI instance and an isolated Blender user-resources directory. Upstream requires its real main-thread GUI event loop; background mode is not presented as a working MCP server. The exact loopback listener is registered before addon auto-start. A random scene object binds the client to this instance. A live claim requires native MCP initialization, `tools/list` and successful `get_object_info` for that marker; a process, configuration file or open port is insufficient.

The client permits local scene/object inspection and reviewed `execute_blender_code` requests. The upstream safe-mode AST check stays enabled. Caller review must bound the code's file writes; safe mode permits Blender save/import/export operators and is not a filesystem sandbox. `local_network.py` rejects non-loopback Python socket connections and public binds in both processes. This is an additional Python boundary, not an OS sandbox or permission to run arbitrary native code.

Preparation never runs during a production call. A failed or unknown dispatch is recorded without retry authority. Read the actual scene and artifact state before deciding recovery; an upstream text error must not be treated as successful execution. Runtime helper code remains in this leaf; neither the host nor game bridge becomes another installation owner.

The prepared host command is the runtime's `venv/bin/python -B leaf/host_mcp.py --root <runtime> --session <exact-session>`, using absolute paths. It checks the exact instance and replaces inherited child settings before serving upstream MCP. Scope host activation to the selected 3D work: this entry requires a running scene and must not make every unrelated Codex startup depend on Blender. Configuration metadata and an SDK probe do not prove that a currently running Agent has loaded a new native tool declaration.

## Editable asset loop

`asset_recipe.py` plans a bounded named prop revision, retaining an editable `.blend` and a selected-object GLB export. It rejects malformed identifiers/dimensions, an existing destination and a mismatched prior scene revision. `runtime_client.py --request <reviewed-plan.json>` executes through the same native MCP connection. `verify_asset.py` runs in a separate factory-startup background Blender to check the saved source and actual GLB re-import, including object identity, revision, dimensions and artifact hashes.

Two real revisions passed this source/export/re-import loop on 2026-09-09. A separate game project's consumer, project gate and visual/product acceptance remain necessary before claiming project integration. These generic prop checks do not accept a work package.

The normal repository check is `node scripts/blender-mcp-runtime-selftest.mjs`; it runs only standard-library synthetic tests and performs no installation, GUI launch or network request. `tests/probe_installed_privacy.py` is a separate opt-in actual-runtime probe under the launcher's explicit disabled-telemetry environment; it tests ID, worker and network non-use, including optimized Python.

## Remaining project acceptance

The canonical jax six-phase bridge is merged and its source-level regression, deterministic packaging, and two-revision Blender asset trials have already been accepted for their bounded scope. The remaining checks are deliberately real-use gates, not source-merge blockers: native Agent activation must be observed when a concrete 3D task actually uses the stable host entry, and the selected real game's WP06 consumer/revision loop must prove import, intended gameplay use, revision and reimport in that project's own acceptance boundary. Optional AutoGrowth media and extra generators remain WP07/WP08 and activate only for an actual promotion or generation need. Source merge, release, or an isolated Blender trial must not promote any of these deferred checks to passed.

## Existing work and boundaries

DevRules PR #127 was merged on 2026-09-08, devrules PR #128 was merged on 2026-09-09, and the companion jax-skills PR #14 was merged on 2026-09-09. Their historical Draft and pre-merge statements remain evidence of the implementation process, not the current repository state. Do not recreate those branches or duplicate their capability entries. Continue future work from current main and activate the existing owners only when a concrete task reaches the corresponding deferred gate.

Preserve healthy installations, active scenes and unrelated host settings. Device preparation, adoption, live MCP health, assets and product acceptance remain separate. A production call must never silently install or upgrade software. No AutoGrowth core change, credential discovery, paid generation, model-weight download, external publication, GitHub Actions or automatic merge is part of this integration.

## Authority boundary

`integrations/blender-mcp/` owns explicit pinned local preparation, reviewed
helper deployment, exact-session MCP calls and editable prop/export checks.
The game adapter remains in the canonical `integrate-game-production-tools`
Skill. Neither a prepared runtime nor a passing reimport accepts a project
asset; the project owns consumption and acceptance. Production calls never
install or upgrade this optional environment.
