---
description: Interpret Agent access and technical approval modes without expanding task scope.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: regression:authorization-receipt-selftest
review_after: 2027-02-18
escape_condition: The host is constrained and no prior scoped authorization needs to survive a context boundary.
escape_scope: rule-applicability
---

# Agent Access Mode Authorization

Use this rule when the host explicitly reports an unrestricted permission mode,
including names such as `full access`, `dangerous`, `danger-full-access`,
`unrestricted`, `bypass permissions`, or an equivalent mode that grants local
writes, process execution, browser/network automation, and provider tooling
without per-action approval. Also use it when an already-authorized routine
action surfaces a host-level technical permission prompt.

Access mode and task authority are separate:

- The access mode decides whether a technical permission prompt remains.
- The user's request and higher-priority instructions decide what work is in
  scope and which business-risk boundaries are authorized.

An unrestricted mode grants execution permission for actions already reasonably
required by the current task. It does not invent a new objective, target,
environment, account, or product decision.

## Material Product Choice

Before choosing among outcomes not settled by the request or accepted project
truth, check whether the choice changes the intended audience or core user
journey, price/payment, access or data rights, loss of existing capability/data,
or the acceptance criteria. A consequential change on any of these axes needs
the missing product decision; source-code reversibility alone does not settle
it. Routine implementation, presentation detail and quality review against
unchanged accepted criteria remain Agent-owned. Ask once only when available
authority/evidence cannot resolve that concrete choice; continue safe preparation.

## Auto-authorized actions

When unrestricted mode is active, proceed without asking the user to confirm a
routine permission or to repeat words such as `确认创建` for:

- task-scoped local file changes, commands, builds, tests, package resolution,
  task-owned process control, browser automation, and read-only network/API
  use;
- deterministic creation or reuse of one exact project-owned, shutdown iOS
  Simulator and its generated Development profile when project identities and
  the installed runtime resolve uniquely; this does not authorize booting a
  competing device, erasing data, account sign-in, or changing credentials;
- bounded, non-production development, test, or sandbox external mutations that
  are necessary for the requested outcome and have an authoritative readback;
- routine phase transitions, quality-review decisions, low-risk confirmations,
  and continuation from one already-authorized stage to the next when their
  recorded acceptance criteria pass without changing those criteria or the
  authorized product scope;
- a provider portal's final confirmation control when the underlying action is
  already auto-authorized by this rule;
- retrying neither the authorization question nor the same action merely
  because control returned after a wait/yield window.

For example, if CloudKit setup is already part of the requested task and the
Agent has read back the exact Apple account/team, container, and `Development`
environment, creating the CloudKit Development Schema is auto-authorized. Do
not pause for a separate `确认创建` response. Read back the resulting Development
state and continue. This does not authorize deploying that schema to
Production.

The Agent should state a consequential in-scope action in normal progress
commentary when useful, but a progress notice is not a request for permission
and must not block execution.

## Revalidate carried authorization blockers

Before reusing a pending approval from a checkpoint, compacted context, resumed
Goal or prior Agent, bind it to the current action and criterion. Identify the
actual instruction or user decision that retains the boundary, then check
current scope and existing authorization. A prior Agent question, inferred
approval label or repeated no-progress count cannot establish that boundary.
Retire a disproven approval dependency; do not wait for a reply to it.

Keep authority evidence separate from capability evidence. A missing sandbox
requires bounded environment diagnosis and authorized preparation, not a new
consent request. An unavailable review Agent requires checking the supported
review route; ordinary review can run in the primary Agent. If the actual
acceptance contract requires independent review, preserve that requirement and
report the capability gap without inventing a missing authorization. A locked
desktop pauses GUI-dependent work only; continue background-safe work. Real
credential entry and other retained boundaries remain protected.

Re-evaluate the dependency before applying any repeated-blocker circuit breaker.
Rejecting an unsupported approval claim does not itself authorize its original
action or prove progress. Collect new evidence or perform an already-authorized
step. The Goal kernel enforces its typed decision contract; Codex context
injection is advisory unless current host evidence proves pre-tool interception.
Do not claim native blocking enforcement or automatic resumption from a hook
message alone.

## Technical Approval Mechanism

A host-level approval or escalation control transports technical permission; it
does not create task, product, account, or environment authority. When the
current request already authorizes a routine scoped action and the host exposes
such a control:

- invoke the approval mechanism directly with the exact action, target, and
  reason instead of first asking a textual question such as “May I proceed?”;
- issue one bounded request, then continue the action automatically after the
  host grants it without waiting for a second acknowledgement;
- if the host denies the request or the mechanism is unavailable, do not
  blind-retry or convert the same request into an approval loop; finish
  unaffected work and report the exact capability boundary;
- never use technical approval to bypass a retained authority boundary below.

If the action reaches a retained boundary but the user's current request
already explicitly authorizes the exact action, target, environment, cost, and
blast radius required by that boundary, do not ask for duplicate approval.

## Review Is Not Additional Authority

For ordinary development, consult the current request, standing instructions,
host access and any exact scoped receipt before presenting an approval need.
`manual QA`, `test acceptance`, a framework checklist, a phase title or an
internal approver field does not introduce another authorization requirement.
Agent-operated simulator, emulator, desktop and browser testing follows
`goal-first-autonomous-continuation.md`; collect the actual evidence and advance
without requesting a person to repeat the same test. Preserve real human-only
decisions and the exact protected-action boundaries below.

Separate a quality review from an authority approval:

- A quality review checks evidence against acceptance criteria. The primary
  Agent performs it directly or, when independent judgment is useful and the
  host supports delegation, sends a bounded read-only review to another Agent.
  A passing review continues automatically.
- An authority approval permits an otherwise protected action. It is required
  only at a boundary retained below or by higher-priority instructions; adding
  the words `review`, `approve`, or `confirm` to an ordinary checklist does not
  create such a boundary.

In a long-running or unattended task, do not wait for a person to acknowledge
routine intermediate output. If a prescribed human checkpoint is only advisory
and no person is available, apply the same explicit criteria through Agent
review or omit the redundant checkpoint. Never substitute Agent review for a
legal attestation, regulated sign-off, credential entry, destructive-action
authority, material product choice, or another genuinely human-only decision.

When a retained boundary really lacks authority, ask for the exact decision
once. Do not poll, repeat the request after progress or wait windows, open
duplicate approval loops, or restart already completed phases. Preserve the
checkpoint, finish unaffected work, and report the single remaining
unblocking condition.

## Permission-related blockers

When an action fails because a command, tool path, sandbox assumption, or
permission request does not match the host's declared mode, treat that mismatch
as a repairable blocker. Re-read the actual capability, correct the invocation
or use an already-authorized equivalent, rerun the failed action, and continue.
Do not ask the user to reconfirm an action this rule already authorizes.

If the failure crosses one of the explicit boundaries below, stop only that
protected action and request the exact missing authority once. Continue safe
inspection and unaffected in-scope work; never bypass the boundary merely
because the host can technically execute the command.

## Boundaries that remain explicit

`safety-bottom-line.md` defines the narrow shared hard gate and recoverable
deletion default. The list below preserves the wider task-authority boundaries
that unrestricted technical access also cannot invent.

Unrestricted access alone does not authorize any of the following. The current
request must explicitly include the exact action, or the Agent must obtain the
separate approval required by higher-priority or provider-specific guidance:

- Production mutation, public deployment/publication, store submission, or a
  release action not already requested;
- destructive or difficult-to-recover deletion, data loss, schema contraction,
  credential/key revocation, authority replacement, or irreversible migration;
- purchase, material spend, billing/pricing changes, paid-plan activation, or
  acceptance of a commercial/legal agreement;
- passwords, secrets, private keys, Keychain access, Apple ID sign-in, `sudo`,
  macOS privacy/security dialogs, or another interactive credential boundary;
- a compatibility-breaking change, contact with another person, persistent
  scheduler opt-in, or material expansion beyond the requested task;
- interruption, takeover, shutdown, deletion, or mutation of another user,
  task, Agent, project, page, process, device, or artifact;
- any write while the exact account, team, tenant, project, container,
  repository, environment, or data authority is ambiguous.

If one of these actions is already explicit in the current request, do not ask
for the same approval again unless the target, environment, cost, blast radius,
or proposed action materially changes.

## Durable Scoped Authorization

When an explicit authorization must survive a long-running task, context
compaction, handoff, or browser fallback, materialize a reviewed device-local
receipt instead of relying on the conversation transcript:

```bash
devrules authority grant --repo <repo> --input <reviewed-json> --apply --json
devrules authority check --repo <repo> --input <requested-action-json> --json
```

The receipt contains only a hashed repository identity, source class, issued
and expiry times, stable target type/reference, environment, exact action IDs,
and retained boundary classes. Raw prompts, free-form approval text, account
secrets, filesystem paths, cookies, and private key values are rejected.

Reuse is exact-scope: target, environment, action, and every requested boundary
must remain covered and the receipt must be active and unexpired. A changed
target, environment, action, boundary, expired receipt, or revoked receipt
returns `fresh-authority-required`. A valid match returns `authorized` and its
receipt ID; do not ask the user to repeat the same authorization.

Bind used receipts to the durable workflow session when one exists. Revocation
invalidates only the local receipt; it never revokes provider credentials or
changes external authority.

## Constrained modes

Do not pretend a capability exists when the host still enforces a read-only,
sandboxed, workspace-only, approval-on-request, or otherwise constrained mode.
Use the technical approval mechanism above once when an already-authorized
routine action needs it; do not insert a preliminary user-confirmation pause. A
label such as `approval: never` counts as unrestricted only when the host also
exposes the write, execution, network, and automation capabilities required by
the action.

## Done criteria

- No redundant permission question blocked an auto-authorized action.
- A needed host approval was requested directly once and resumed automatically
  after grant.
- The action stayed inside the requested target and environment.
- External development/test mutations used exact identity preflight and
  authoritative readback.
- Production, destructive, financial, credential, privacy, and scope-expansion
  boundaries remained explicit.
