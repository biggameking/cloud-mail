# Project Directory Contract

- Catalog: `2026.08.1`
- Profile: `generic` (Generic repository)
- Runtime root: `devrules/runtime`
- Project extension: `devrules/project-directory-contract.extend.json`

## Directory ownership

| Intent | Active roots |
| --- | --- |
| source | `src` |
| tests | `tests` |
| docs | `docs` |
| assets | `assets` |
| tooling | `scripts` |
| config | `config` |
| generated | `generated` |
| build | `devrules/runtime/build` |
| reports | `devrules/runtime/reports` |
| logs | `devrules/runtime/logs` |
| cache | `devrules/runtime/cache` |
| temp | `devrules/runtime/temp` |

## Agent rules

1. Classify every new file by intent before selecting a path.
2. Run `devrules directory guard --repo <repo> --path <path> --intent <intent> --json` before uncertain writes.
3. Never write through `..`, an absolute path, or a symlink that leaves the repository.
4. Build, report, log, cache, and temporary output must stay in their owned roots.
5. Existing business files are never moved by `devrules apply`; migration remains an explicit reviewed task.

## Current migration observations

- No root-level transient placement observations.
