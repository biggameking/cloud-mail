---
description: Device-local commit ledger, deferred-episode aging, and line-ending debt handling observed by template auto-update runtime apply.
ownership: shared
governs: device
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Git Sync Detail: Device-local commit retention during runtime apply

On-demand section of `../git-multi-device-sync.md`, read running or interpreting `template auto-update run --apply`, the device commit ledger, or a deferred authority state. The
contract is unchanged by the split.

## Device-local commit retention during runtime apply

`devrules template auto-update run --apply` observes only the two exact shared
authority clones already configured for the device: the mutable devrules
`sourceRoot` and the declared private `biggameking/jax-skills` authority clone.
It records local-ahead commit identities, short subjects, and their topology in
the device-local 0600 ledger at `~/.config/devrules/device-commit-ledger.json`.
The ledger is a receipt, not a second Git authority, and is intentionally
outside a Nutstore-synchronized source directory.

The intake lane does not fetch (which would change remote-tracking refs), merge,
rebase, checkout, reset, stash, copy, or push either authority repository. A
clean local-ahead history is `pending-review`; dirty or diverged history is
`deferred`; a missing or malformed authority is `blocked`/`unavailable`. The
runtime can still activate a verified release, but its result must expose the
ledger disposition and may be `deferred` rather than claiming complete source
convergence. Merge and publication remain explicit operations under the owning
source or Skill-bundle workflow, after a user/device-authorized review of each
commit.

Before release preparation, the template updater observes the configured source
and Skill authority repositories through the existing device-commit ledger.
Dry-run is read-only; apply persists device-private observations. Pending local
history remains reviewable without committing, integrating, or publishing it,
and runtime convergence remains independent of that observation status.

### Deferred episodes carry an age, not a verdict

`deferred` is a state to inspect, not a resting state. A deferred authority state
that is re-reported verbatim on every run is how a divergence rests for weeks
unnoticed. The ledger therefore records when the current deferred episode began
(`deferredSince`) and classifies its age:

| Level | Default | Meaning |
| --- | --- | --- |
| `fresh` | < 24h | Within the review window. |
| `aging` | ≥ 24h | Review the authority clone before it becomes overdue. |
| `overdue` | ≥ 7d | Must be integrated, explicitly abandoned, or escalated. |
| `blocking` | ≥ 14d | Remote publication from this authority is not defensible. |
| `unclassified` | — | No usable episode start; visible, never guessed. |

The thresholds are overridable per run or through `DEVRULES_DEFERRED_ESCALATION`;
an unusable or non-monotonic override falls back to the compiled tier instead of
silently widening the window. Any `deferred-*` sub-reason continues the same
episode, so re-classifying the reason cannot reset the clock.

Escalation changes what is *reported*, not what is *allowed*: release activation
remains independent of the mutable source clone, so the update still proceeds.
What it does produce is a `publicationGate` of `hold` on the device update
receipt and an `authority/deferred-episode-escalated` finding, so the state is
surfaced with its age instead of merely re-announced. Local-only work and
read-only inspection continue while the gate is held; only remote publication
from that authority is affected.

Observe the whole convergence verdict — topology, committed line-ending debt, and
the deferred episode — rather than trusting any one of them:

```bash
node scripts/authority-convergence.mjs --repo <repo>
node scripts/authority-convergence.mjs --repo <repo> --json --fail-on violation
```

The command is read-only and defaults to exit status 0, so it can be observed
before it is trusted as a gate. An inventory that could not be completed is
reported as `blocked`, never as "no violations".

### Committed line-ending debt is not a local style preference

A repository-level `.gitattributes` declaration pins the bytes Git writes, but it
cannot rewrite blobs that were already committed. Files committed before the
declaration, or committed from a device that wrote CRLF, keep those bytes; the
declaration only stops new ones. That residue regenerates cross-device "dirty"
noise and can mask genuine unpublished work.

A declaration is also not automatically honest. A later pattern that marks a tree
`-text` removes it from normalization entirely, so an extension that declares
`eol=lf` while its tree is marked `-text` leaves those files free to be rewritten
by any device. Resolve the contradiction one way per tree: mark genuinely text
trees `text eol=lf` so their bytes are pinned, or keep `-text` and record why
local tooling must not rewrite them.

Repair is one coordinated write, never a unilateral one:

1. Run the observation above and record the reported debt count.
2. Agree a window with every device that writes the repository.
3. On the agreed device, `git add --renormalize .` over the affected paths, and
   commit only those paths.
4. On every other device, fetch, prove `ahead=0`/`behind=0`, and confirm
   `git status --short` is empty before continuing.
5. Re-run the observation and confirm the debt count reaches zero.

Renormalization does not touch `-text` trees. If the count does not reach zero,
the remaining files are excluded by attribute and the contradictory declaration
above is the real finding.
