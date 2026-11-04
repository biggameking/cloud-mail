---
description: Device-local diagnostic baseline and user-confirmed speech-recognition correction workflow.
ownership: shared
governs: device
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: local
---

# Device Baseline And Speech Preferences

## Outcome

Give every development device an auditable, privacy-bounded operating baseline
and its own evolving speech-recognition correction table. Diagnosis may use the
baseline as historical context, but current inexpensive probes outrank stored
facts. Speech corrections may clarify routing input only when a user-confirmed
mapping is unambiguous.

## Storage And Authority

Three layers intentionally have different ownership:

1. Git stores only the device-owned registry shard and its redacted baseline
   summary. It may contain platform, release, architecture, hardware
   manufacturer/model/model identifier, processor or chip name, total memory,
   shell style, devrules identity, network-client product/version, engine name,
   and proxy presence. It must not contain serial numbers, hardware UUIDs,
   configuration paths, proxy destinations other than a loopback port, config
   contents, credentials, or transcripts.
2. Device-local private state lives under
   `~/.config/devrules/devices/<device-id>/` on macOS/Linux and
   `%LOCALAPPDATA%\devrules\devices\<device-id>\` on Windows. Directories use
   mode `0700` and files use `0600` where POSIX modes exist. It contains
   `baseline.json` and `speech-corrections.json`; neither file is versioned.
3. An explicitly selected configuration evidence file remains in place. The
   baseline stores only its SHA-256 digest, size, and observation time. Never
   copy or record its content or absolute path in Git.

The shared summary is rebuilt from an explicit field allowlist; unknown fields
in private state never cross into the Git registry. CLI results use the same
redacted shape and do not print a selected configuration evidence path.

`DEVRULES_DEVICE_ID` is the preferred stable identity override. Otherwise use
`COMPUTERNAME`, then hostname. One ID represents one physical device; device
preferences do not synchronize merely because devrules versions change.

## Device Baseline

Start read-only or dry-run-first:

```bash
devrules device baseline inspect --json
devrules device baseline refresh --json
devrules device baseline refresh --apply --json
devrules device baseline status --json
devrules device baseline audit --json
```

The collector supports macOS and Windows without an interactive shell. It
records system product/release/build/kernel/architecture, a redacted hardware
summary (manufacturer, model, processor/chip, and total memory), default shell
and path style, Node/Git/devrules versions, non-secret system-proxy observations, and
recognized running VPN/proxy clients. Only loopback proxy endpoints may be
retained. When automatic detection is insufficient, declare the product,
version, and engine explicitly and optionally select one regular non-symlink
configuration file for hash-only evidence.

Baseline freshness is a review signal, not a claim that the machine has not
changed. For diagnosis use this evidence order:

1. current safe live probe;
2. current device-local baseline;
3. redacted Git registry summary;
4. user confirmation.

Refresh only through an explicit `--apply`. SessionStart runs status/audit only
and must never install a VPN, change a proxy, rewrite a baseline, or repair a
scheduler.

## Speech Corrections

A correction is a semantic interpretation preference, not general behavioral
memory. Store only a short mistaken phrase, its canonical phrase, optional
non-path context label, confirmation timestamps/count, and retired history.
Never store the surrounding raw transcript.

```bash
devrules preferences speech list --json
devrules preferences speech resolve --text "请检查 Derose 的设备基线" --context routing --json
devrules preferences speech confirm --heard Derose --canonical devrules --context routing --json
devrules preferences speech confirm --heard Derose --canonical devrules --context routing --apply --json
devrules preferences speech retire --id <entry-id> --apply --json
devrules preferences speech audit --json
```

The first confirmation is always a dry-run unless `--apply` is present. A
repeated confirmation increases evidence. Context-specific entries override a
global entry. Latin phrases use complete-word matching; CJK and other
non-Latin phrases use exact phrase matching. If one heard phrase has multiple
active canonical candidates at the selected context, resolution returns
`ambiguous`, preserves the original text, and requires one user choice before
routing. Never learn a mapping from the Agent's guess alone.

For an unfamiliar name in dictated input, first inspect the immediate request,
recent confirmed conversation, and relevant project terms for a plausible
near-sounding candidate. This is an Agent interpretation check, not automatic
fuzzy substitution: a candidate is not a confirmed correction. When one
candidate is supported by current context, state the interpreted name and keep
the original wording available for correction. If candidates compete or no
supported candidate exists, ask the user for the exact name before choosing a
model, provider, target, or route. Continue independent work that does not
depend on that name. Record a device-local mapping only after the user confirms
the heard and canonical phrases; never add guessed aliases to shared routing.

Resolve matches against the original input once. Canonical output from one
correction must not trigger another correction in the same pass, and any
selected ambiguity preserves the complete original input without applying
otherwise unambiguous matches.

Prompt-routing adapters resolve the local table before matching route patterns
and include both the original interpretation evidence and selected routes in
the receipt/context. A missing, malformed, wrong-device, or future-schema file
fails closed: keep the original text and do not overwrite the file.

## Migration And Recovery

Both local files use `schemaVersion: 1` and a stable `kind`. Compatible devrules
releases read the same files in place; version updates do not reset them.
An incompatible or newer schema is read-only until a reviewed migrator exists.
Malformed bytes, identity mismatch, unsafe evidence targets, and ambiguous
corrections block apply. Recover from a reviewed local backup or retire/reconfirm
individual mappings; do not silently regenerate over unknown state.

## Acceptance

- macOS and Windows fixture collectors pass without interactive prompts;
- dry-run creates no device directory or file;
- applied private paths satisfy the documented permission boundary;
- shared registry output contains only the redacted summary;
- config evidence contains a digest but no content or absolute local path;
- unknown private fields and private evidence paths cannot appear in CLI or
  shared-registry output;
- complete-word, CJK, context override, ambiguity, retirement, and
  per-device-isolation tests pass, including non-cascading replacement and
  whole-input preservation on ambiguity;
- routing proves correction-before-match and ambiguity-before-routing;
- SessionStart proves status-only behavior and zero device-state writes;
- full selftests, routing catalog audit, strict content audit, and focused diff
  review pass.
