---
description: Exact local acceptance procedure for the P3 book-to-skill extraction adapter.
ownership: shared
governs: agent
activation: explicit
enforcement: hard
decision_owner: project
side_effects: local
---

# P3 Local Acceptance

Run this only from a clean checkout at the exact remote P3 head. Do not use a
private book as a fixture and do not install missing dependencies during the
run.

## 1. Identity and ancestry

```bash
git fetch origin
git switch --detach origin/feat/knowledge-compiler-p3-book-to-skill-adapter
git status --short
git merge-base --is-ancestor \
  origin/feat/knowledge-compiler-p2-contract-planner HEAD
```

The worktree must be clean. Record the exact `HEAD`, P2 base, Python executable,
operating system, and sandbox mechanism.

## 2. Focused and inherited tests

```bash
node scripts/devrules-lib/knowledge-compiler/selftest.mjs
node scripts/devrules-lib/knowledge-compiler/module-selftest.mjs
node integrations/book-to-skill/selftest.mjs
node scripts/devrules.mjs module audit --json
node scripts/devrules.mjs module compile --json
```

## 3. Exact upstream checkout

Create a separate local checkout of `virgiliojr94/book-to-skill` at:

```text
commit 9c207f870adebe20ade4f7d2f11bc3d759c2fd88
tree   e237e963e43292f1fed6b6e00bc4b0ff4f39f8e3
```

Do not trust a branch or version string. Invoke the default
`verifyBookToSkillCheckout` path so every entry in `lock.json` is rehashed in the
same run. The receipt must bind the same repository, commit, tree, version and
blob evidence.

## 4. Rights-safe real-provider rehearsal

Use a small synthetic `.txt` or `.md` file created for this test. Execute the
planned command through a sandbox that can prove:

```text
network = denied
dependency installation = denied
generated content execution = denied
filesystem scope = selected private run root only
```

The command must retain `shell=false`, `--install-missing no`, and the exact
environment policy. Verify complete output, then a partial or failure fixture;
verify cleanup and confirm that the portable `ExtractionRecord` contains no
absolute path or raw source text.

On macOS, run the repository-owned real-provider rehearsal after checking out
the exact upstream revision:

```bash
node integrations/book-to-skill/macos-local-acceptance.mjs \
  --checkout-root /absolute/path/to/pinned/book-to-skill
```

The focused selftest remains the authoritative partial/failure/blocked and
cleanup matrix; the macOS runner supplies the real pinned-provider and sandbox
proof that the synthetic provider fixture cannot provide.

## 5. Repository gates and required map update

Before acceptance, update the canonical `system-map.md` on this branch with the
P3 transition:

```text
explicit source allowlist + rights/state decision
  -> exact pinned checkout verification
  -> governed network-denied executor
  -> device-private full_text.txt + metadata.json
  -> normalized ExtractionRecord
  -> P2 formation planner
```

State explicitly that extraction grants no rendering, promotion, projection,
publication or release authority. Then run:

```bash
node scripts/repository-self-model/selftest.mjs
node scripts/repository-self-model/audit.mjs \
  --base origin/feat/knowledge-compiler-p2-contract-planner
node scripts/content-audit.mjs --strict
node scripts/run-selftests.mjs --suite full --concurrency 2 --json
git diff --check \
  origin/feat/knowledge-compiler-p2-contract-planner...HEAD
```

Validate the P3 delivery manifest on the exact final head. Record every command,
exit code and exact SHA. Keep the PR Draft if the map update, real sandbox proof,
full suite, or exact remote readback is missing.

## 6. Stop boundary

Acceptance of P3 authorizes only the adapter source. It does not authorize a
private document, Knowledge IR synthesis, candidate rendering, Skill
installation, maintained authority, host/project projection, merge, release or
publication.
