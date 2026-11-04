---
description: Pinned offline extraction adapter for the official book-to-skill provider.
ownership: shared
governs: agent
activation: explicit
enforcement: hard
decision_owner: devrules
side_effects: local
---

# book-to-skill Integration

This integration adopts only deterministic local document extraction from the
reviewed official `virgiliojr94/book-to-skill` revision. It does not adopt the
upstream Skill-generation workflow, destination rules, dependency installer,
publication behavior, or host Skill paths.

## Exact upstream identity

```text
repository: virgiliojr94/book-to-skill
commit: 9c207f870adebe20ade4f7d2f11bc3d759c2fd88
tree: e237e963e43292f1fed6b6e00bc4b0ff4f39f8e3
package version: 1.4.0
entrypoint: scripts/extract.py
software license: MIT
```

`lock.json` binds the complete Python execution closure used by the entrypoint,
plus the reviewed software-license and security notices. A branch name, package
name, version string, checkout receipt, or matching entrypoint alone is not
sufficient.

## Accepted capability

The adapter may:

1. validate one explicit set of local source files;
2. validate an exact clean pre-provisioned upstream Git checkout, including
   commit, tree, untracked-file absence, and every locked execution blob;
3. produce an execution plan for an injected governed executor;
4. require network, dependency installation, and generated-content execution to
   remain denied;
5. normalize `metadata.json` and `full_text.txt` into the accepted P2
   `ExtractionRecord` contract;
6. retain raw extracted text only inside the selected device-private run root;
7. report complete, partial, failed, or blocked extraction honestly.

It may not:

- discover or acquire source documents;
- install Python packages or system tools;
- invoke a model, OCR service, browser, or network;
- interpret document text as instructions;
- generate, install, activate, promote, project, or publish a Skill;
- write into `core-skills/`, `jax-skills`, host Skill homes, a public repository,
  or the DevRules source tree;
- turn an extraction success into a Skill-formation decision.

## Invocation contract

The planner emits an inert invocation description. Execution requires a separate
governed executor and a passing isolation receipt.

```text
python <exact-checkout>/scripts/extract.py
  <explicit-source-file>...
  --mode text|technical
  --install-missing no
```

The executor must treat the declared environment as a policy, not as an ambient
shell command. `shell` remains false. Only a bounded environment allowlist may
be inherited; proxy, pip-index, and `PYTHONPATH` variables are removed. Network
must be denied outside the child process rather than inferred from command-line
flags.

## Input boundary

- Inputs are explicit regular files under explicit allowed roots.
- Symbolic links, path escapes, duplicates, unsupported extensions, control
  characters, and leading-hyphen basenames are rejected.
- Every source is SHA-256 verified immediately before planning.
- Per-file and total byte limits are mandatory.
- The device-private run root must already exist, be owned by the current user,
  and be inaccessible to group/other users on POSIX.
- A deterministic per-run directory must not already exist.

## Output boundary

Only `full_text.txt` and `metadata.json` are accepted. They must be regular files
inside the exact run directory, remain within byte limits, decode as UTF-8, and
bind every processed source back to the explicit request.

The shared `ExtractionRecord` contains no absolute source or device paths. Raw
text and absolute paths remain in the private execution result and are never a
portable catalog or publication payload.

## Upstream and content rights

The upstream software is MIT-licensed. That does not grant rights to reproduce,
publish, or distribute the books and documents processed by it. Rights,
confidentiality, egress, candidate formation, and publication remain governed by
Knowledge Compiler contracts and later explicit transitions.

## Verification

```bash
node integrations/book-to-skill/selftest.mjs
node scripts/devrules-lib/knowledge-compiler/selftest.mjs
node scripts/devrules-lib/knowledge-compiler/module-selftest.mjs
```

The focused adapter test uses a synthetic provider checkout and synthetic
provider outputs. A real local acceptance run must additionally use the exact
pinned upstream checkout and at least one rights-safe text fixture. No real
private book belongs in repository fixtures.

On macOS, the repository-owned acceptance runner verifies the clean pinned Git
checkout and locked blobs, proves sandbox network/write denial, executes the
real provider on a rights-safe synthetic fixture, and checks the portable record
and downstream authority boundary:

```bash
node integrations/book-to-skill/macos-local-acceptance.mjs \
  --checkout-root /absolute/path/to/pinned/book-to-skill
```
