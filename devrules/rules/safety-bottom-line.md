---
description: Narrow hard gates for irreversible data destruction, real-value movement, device-root changes, and recoverable deletion.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: user
side_effects: none
maturity: validated
evidence_basis: scripts/pi-gate-guard-selftest.mjs
review_after: 2026-12-19
escape_condition: Read-only diagnosis and verified isolated reproducible disposable targets remain routine.
escape_scope: rule-applicability
compile:
  pi:
    mode: observe
    escape: "Read-only diagnosis always passes; a verified disposable Development/test store that is isolated and reproducible is outside the gate."
    protect:
      - tools: [bash, exec_command, shell]
        mode: enforce
        command: '(?:^|[;&|]\s*)\s*(?:sudo\s+)?rm\s+(?:--?[^\s]+\s+)+(?:[^\s;&|]+\s+)*?[\x27\"]?(?:/|~|\$HOME|\$\{HOME\}|/(?:Users|home)/[^/\s\x27\"]+)/?[\x27\"]?(?=[\s;&|]|$)'
        remediation: "Root/home erasure is blocked. Resolve a bounded recoverable descendant or use the exact-authority device workflow; these command-only adapters cannot verify a human approval packet."
      - tools: [bash]
        command: '\brm\s+(?:-{1,2}[a-zA-Z]+\s+)+[\x27\"]?(?:/(?=[\s\x27\"]|$)|/(?:Users|home)/|~|\$HOME)'
        remediation: "Resolve the exact target and prove the bounded descendant; prefer platform Trash or a recoverable move over rm -rf on root/home/workspace targets (rules/safety-bottom-line.md Recoverable Deletion Default)."
      - tools: [bash]
        mode: enforce
        command: '\b(?:diskutil\s+erase(?:Disk|Volume|optical)|mkfs(?:\.[a-z0-9]+)?\b|dd\s+[^|;&]*\bof=/dev/(?:r?disk|sd[a-z]|nvme))'
        remediation: "Volume/device erasure is a hard gate. Present the approval packet (exact target, blast radius, recovery evidence) and obtain explicit human authority first (rules/safety-bottom-line.md gate 3)."
      - tools: [bash]
        mode: enforce
        command: '\b(?:csrutil\s+disable|fdesetup\s+disable|spctl\s+--master-disable)\b'
        remediation: "Disabling a host security boundary is a hard gate; least-privilege project-level solutions do not weaken host security (rules/safety-bottom-line.md gate 3)."
      - tools: [bash]
        command: '\b(?:DROP\s+(?:DATABASE|SCHEMA|TABLE)\b|TRUNCATE\s+TABLE\b)'
        remediation: "Authoritative/Production store destruction requires a fresh recoverable snapshot, restore evidence, and the applicable production change plan; prefer contract/roll-forward migration or reversible deprecation (rules/safety-bottom-line.md gate 1)."
---

# Safety Bottom Line

This rule is the small common floor beneath project code, Production,
financial, credential, and device workflows. It does not turn ordinary edits,
cleanup, or test work into approval ceremonies. It activates only when current
evidence reaches a protected action below, or when the importance and recovery
status of a deletion cannot yet be established.

## Compiled Guard Coverage

The shared compiled guard blocks explicit root/home erasure, volume erasure and
host security disabling on hosts whose pre-tool adapter evaluates it: Codex, Pi
and Claude Code for every tool, Cursor for shell commands only (it has no
pre-edit event). WorkBuddy runs the Claude Code hook, but its host-side deny is
not separately verified. Command-only adapters cannot verify protected human approval;
use the owning exact-authority workflow rather than disguising a blocked command.
Broad descendant deletion, SQL and force-push patterns remain observations:
command text alone cannot distinguish disposable test stores, recoverable build
outputs, or private versus shared history. The Agent must resolve target,
recoverability and authority under the gates below before executing them.
`observe` is not runtime prevention. Entry-only hosts provide instructions only;
even `enforce` requires a working pre-tool bridge. Host capability receipts own
actual enforcement claims, not frontmatter or the compiled catalog alone.

## Narrow Hard Gates

Pause the protected mutation and obtain exact human authority when an action
would do any of the following:

1. Destroy or broadly erase authoritative or Production data, including a
   database/schema/table drop, truncate/reset, destructive storage removal, or
   deletion of the only usable backup. A verified disposable Development/test
   store that is isolated, reproducible, and contains no authoritative data is
   outside this gate.
2. Move real money or transferable value, create a binding paid commitment, or
   change the destination or authority for such movement. Examples include a
   purchase, paid-plan activation, transfer, withdrawal, trade/swap, material
   refund, billing-price change, or equivalent real-value transaction.
   Read-only balances, quotes, research, simulations, and provider sandboxes
   with no real value are outside this gate.
3. Erase, repartition, factory-reset, or broadly remove a device, volume, home
   directory, workspace root, repository root, or irreplaceable user data;
   disable a host security boundary such as disk encryption, system integrity,
   malware protection, firewall, login security, or privacy controls; or
   revoke/destroy the sole credential, signing identity, encryption key, or
   recovery authority needed to regain access.

Full access, `sudo`, an available provider tool, a technically valid command,
or an Agent review never supplies this human authority. A current request
already satisfies it only when it explicitly identifies the exact action,
target/account, environment or network, material blast radius, and applicable
recovery position. A general request such as “clean this up”, “reset the
database”, or “make the payment work” does not.

Before asking once, finish every safe read-only preflight and present one
compact approval packet:

- exact target and authoritative identity;
- exact irreversible or real-value action;
- affected data, users, device, account, asset, and external systems;
- safer alternative considered;
- backup/snapshot or recovery evidence and the tested restore path;
- for value movement, the applicable amount/asset, destination, network,
  fees, limits or slippage, and finality;
- the exact command/provider confirmation and point of no return.

If any identity, recovery fact, destination, amount, or environment remains
ambiguous, execute zero protected mutations. Changed facts invalidate the
approval packet; do not stretch an earlier approval to a new target or amount.

For authoritative or Production database destruction, a backup name alone is
not enough. Require a fresh recoverable snapshot/export, restore evidence at a
representative boundary, and the applicable Production change plan. Prefer
contract/roll-forward migration, archival, access isolation, or reversible
deprecation over physical deletion. During an incident, reversible containment
may proceed within scope; containment does not silently authorize destruction.

## Recoverable Deletion Default

Deletion that does not meet a hard gate should remain routine, but the recovery
method must match the value of the bytes:

- A tracked source deletion is an ordinary code change when Git or a current
  checkpoint preserves the prior bytes and the final diff is reviewed.
- A verified generated cache, build output, disposable fixture, or exact
  task-owned temporary descendant may be deleted directly when it is
  reproducible, inactive, and bounded by its owning cleanup rule.
- Important, unique, untracked, ignored, user-authored, or uncertain local
  content goes to the platform Trash or an exact task-owned quarantine on the
  same storage boundary. Preserve its original path and recovery location;
  never empty the Trash or purge the quarantine as an implied follow-up.
- A live database or structured store uses its native snapshot/export and
  restore mechanism. Moving one database file to Trash is not recovery proof
  for a running or multi-file store.

Before recursive deletion, resolve the real target and prove it is the exact
intended descendant. Reject an empty or unresolved variable, broad glob,
symlink escape, filesystem/device root, home directory, workspace root, or
repository root. Prefer a platform Trash operation or recoverable move over
`rm -rf`; use permanent recursive deletion only for a validated disposable
target whose recreation path is known.

After a task is accepted, move the one-off artifacts that task created to the
platform Trash without asking: staging folders (for example upload staging on
the Desktop), temporary work directories, superseded drafts and recordings,
task build caches and process receipts that no retained document references.
Use Trash here even for reproducible bytes, so an owner can recover a mistaken
removal. This sweep never covers product source, store or marketing materials,
final deliverables, signing material, credentials or Git history; retiring
code or assets that development no longer needs is a separate decision that
requires the owner's approval.

After removing material content, report what moved or was deleted, why, where
it can be restored from, and who/what owns later purge. Do not invent a
universal retention period; use the owning project or device policy and keep
the recovery copy through task acceptance when no policy exists.

## Code, Funds, And Device Guardrails

- Do not make a failing task pass by disabling authorization, validation,
  encryption, security controls, backups, audit evidence, or destructive-action
  checks. Repair the owning defect or report the protected boundary.
- Never infer a financial destination, wallet/network, account, amount, or
  consent from history or convenience. Preview or simulate first when the
  provider supports it, then read back the exact result. A monitoring or
  research request never implies authority for an unattended transaction.
- Keep secrets out of commands, logs, source, screenshots, and approval
  packets. Credential entry, storage, rotation, and revocation stay with the
  existing credential workflows.
- Use least privilege on the device. Do not use `sudo`, weaken host security,
  install persistence, kill unrelated processes, or take over another task to
  avoid a narrower project-level solution. Existing device resource and macOS
  prompt rules remain authoritative for those operations.

## Done Criteria

- Only an enumerated hard-gate action required human authority.
- The exact target, environment/account, blast radius, and recovery state were
  known before any protected mutation.
- Valuable local deletion used a truthful recovery path; disposable deletion
  proved its bounded target and recreation path.
- Financial and device actions did not inherit authority from access mode,
  automation, or a different task.
- Completion evidence did not expose secrets or claim recovery without a
  tested restore boundary.
