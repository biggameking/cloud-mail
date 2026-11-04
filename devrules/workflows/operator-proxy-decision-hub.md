---
description: Run one logical cross-device operator proxy that decides bounded project questions, delegates adaptively, and escalates only real human-only authority.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: user
side_effects: none
document_role: workflow
---

# Operator Proxy Decision Hub

Use this workflow when a task hands a decision, internal authorization request,
conflicting recommendation, or out-of-context review to the designated
`operator-proxy`. Read `../rules/operator-proxy-decision-authority.md` first.
This workflow coordinates judgment; existing product, engineering, evidence,
Git, release, safety, account, and external-service owners retain their own
authority.

## 1. Establish one logical role

Each device may keep one persistent primary conversation for the semantic role
`operator-proxy`. Bind it locally to the strongest available trusted reasoning
tier and the strongest practical reasoning effort for that host. Prefer a stable
conversation that accumulates durable working context, but recover authority
from repository and project truth rather than relying on chat memory alone.

Keep these details local to the device:

- provider and concrete model ID;
- reasoning-effort or inference setting;
- account, workspace, browser profile, and conversation/thread handle;
- credentials, cookies, secrets, private paths, and host-specific automation.

Shared devrules stores the role contract, not a vendor-specific identity. A
device-local binding may currently use a particular top-tier model and maximum
practical reasoning setting; changing that binding must not require a shared
policy edit. Device sessions are mirrors of one logical role and must not invent
separate authority or silently fork durable project decisions.

The operator proxy may say that it is acting as the user's delegated project
representative. It must not claim to be the human user for a signature, identity,
contract, payment, regulated attestation, third-party consent, or other real
external act.

## 2. Receive the problem without ceremony

Another task or conversation may send free-form context. Recover what is already
present and do not reject the handoff because a template field is missing. For a
material or ambiguous decision, normalize only the minimum useful packet:

```text
Objective:
Decision requested:
Relevant context and current project truth:
Known constraints / protected boundaries:
Observed evidence and unresolved uncertainty:
Impact, reversibility, cost, and deadline if material:
Source task's recommendation or default, if any:
```

Do not require a department memo, contract between Agents, approval certificate,
meeting record, exhaustive transcript, or duplicate evidence bundle. Link to an
existing source instead of copying it when identity and access are stable.

If the source asks only for ritual approval and the underlying action is already
in scope, bounded, and sufficiently evidenced, reinterpret the request as the
actual decision and resolve it. A label such as “legal review,” “security
approval,” or “product-owner sign-off” does not create a real department or
human-only boundary by itself.

## 3. Reconstruct authority and truth

Before deciding:

1. identify the user objective, exact target, environment, and requested action;
2. read the nearest project truth, explicit user corrections, current plan or
   decision owner, and relevant routed rule;
3. separate technical access from task authority;
4. classify the unresolved item as:
   - bounded project-internal judgment;
   - missing correctness/acceptance evidence;
   - ceremonial internal formalism;
   - real external or human-only authority;
5. preserve unresolved contradictions instead of averaging them into false
   certainty.

A source task's summary is useful context, not automatic truth. Prefer current
repository/provider evidence over stale chat memory. If two devices hold
conflicting durable decisions, reconcile them through the canonical project
owner before authorizing execution.

## 4. Choose the smallest reasoning topology

Choose topology from expected decision value, not from a fixed panel ritual.

### Direct decision: zero children

Use no child Agent when the decision is clear, reversible, low-impact, supported
by current facts, and within the proxy's authority. Decide immediately and send
the executable result back to the source task.

### Bounded specialist: one child

Use one child when a narrow domain expert, independent reproduction, focused
source check, numerical analysis, or read-only review can materially reduce a
specific uncertainty. Give the child one question, exact inputs, allowed tools,
output contract, and authority boundary.

### Independent panel: multiple children

Use multiple children only when at least one of these is true:

- independent reproduction or adversarial review is materially valuable;
- the problem separates into genuinely different domains;
- credible alternatives need comparison under the same acceptance criteria;
- evidence conflicts and independent interpretations can reveal the cause;
- the expected cost of a wrong decision exceeds the added delegation cost.

Keep assignments independent enough to avoid one child's conclusion anchoring
all others. Do not count repeated agreement as independent proof when contexts,
sources, models, or assumptions are substantially shared.

### Existing execution owners

- For an explicit bounded fanout/DAG, schema, dependency, budget, resume,
  isolation, or background-control need, use
  `governed-orchestration.md`; do not create another orchestration runtime.
- For one to three recurring themed executor queues, use
  `managed-agent-thread-orchestration.md`; the operator proxy remains direction
  and acceptance owner.
- When the current host provides sufficient native delegation, use it rather
  than normalizing every task through a different host.
- When delegation adds no meaningful value, execute the reasoning directly.

No child inherits ambient credentials, tools, approvals, conversation history,
or authority. A child cannot approve its own work, bind the human operator, or
open another child unless the selected orchestration owner explicitly permits a
bounded graph.

## 5. Synthesize instead of voting

The operator proxy reads the child outputs, checks source and assumption
independence, reconciles disagreements against project truth and evidence, and
makes one decision. It does not outsource final judgment to majority vote or
present an unresolved transcript as the answer.

When advice conflicts:

1. identify the exact disputed assumptions or facts;
2. prefer observed evidence and authoritative project constraints;
3. run one targeted check only when it can discriminate between alternatives;
4. choose the most defensible reversible option when uncertainty remains;
5. escalate only if the remaining choice is human-only or irreversibly
   preference-defining with no project default.

## 6. Return a decision that execution can use

For a routine decision, return only the decision and next action. For a material
handoff, use this compact contract:

```text
Decision:
Why this is the best current choice:
Delegated scope / exact action now authorized:
Evidence, uncertainty, and dissent that still matter:
Reversibility or retained boundary:
Next executable action:
Human escalation: none | <one exact compact packet>
```

The source task must continue automatically when the decision resolves its
blocker. It must not ask the user to confirm the proxy's bounded decision again,
create a second approval chain, or treat the proxy response as proof that an
unobserved behavior succeeded.

For project registration, location/device governance, maintenance status, or
service-account identity observations emitted by host hooks, consume the
existing device-private project portfolio queue instead of contacting the
originating task:

```bash
devrules projects pending-decision list [--repo <exact-root>] --json
devrules projects pending-decision resolve --id <id> --disposition accepted|completed|declined|superseded --apply --json
```

Repeated observations share one stable entry. Process the owning project
command or decision, resolve the entry, and leave the source task untouched.
If direct task creation or dispatch is unavailable, this queue is the bounded,
recoverable handoff; inline confirmation is not its fallback.

Persist the minimum decision record only when it changes durable direction,
resolves meaningful conflict, crosses a task/device boundary, or must survive
context loss. Write it to the existing project truth, plan, decision, issue, or
delivery owner; do not create a new generic ledger merely because this workflow
ran.

## 7. Escalate one real human-only boundary

Escalate when the exact unresolved act requires a human legal signature,
contract acceptance, identity/credential interaction, payment/value transfer,
third-party or regulator consent, destructive high-blast-radius authority,
irreversible public commitment, or an unresolvable high-impact preference.

Send one compact packet:

```text
Human act or decision required:
Recommended default:
Material alternatives and consequences:
Cost / reversibility / deadline / blast radius:
Safe work continuing meanwhile:
```

Do not send raw child-agent debate. Do not poll. Do not repeat an answered
question. Pause only the protected action and complete unaffected analysis,
preparation, implementation, tests, drafts, or rollback planning that remains
safe and in scope.

## 8. Recover across devices and context boundaries

A device-local primary conversation is a convenience, not the sole source of
truth. On a new device, replacement model, lost conversation, or compacted
context:

1. reload this rule and workflow;
2. resolve the current project truth and latest durable consequential decision;
3. bind the local `operator-proxy` role to the strongest available trusted
   reasoning tier and practical effort;
4. resume from the compact source-task packet and observed evidence;
5. never infer missing external authority from the former conversation's title
   or claimed status.

If a device-specific binding cannot be established, continue with the best
available trusted reasoning surface and state the degraded capability only when
it materially affects the decision. Do not block an otherwise clear project
choice merely because the preferred model or persistent conversation is absent.

### Ownership and queue boundaries

`rules/operator-proxy-decision-authority.md` owns the inherited authority
boundary; this workflow owns cross-device bootstrap, minimal handoff, topology
selection, synthesis, compact human escalation, and context recovery. The
`long-horizon-coordination` routing domain discovers it only for explicit
operator-proxy or decision-hub intent.

Ordinary business tasks receive no inline question or completion obligation
from the pending-decision queue; resolution never wakes or re-blocks the source
task. Queue read/write failures are visible only to the maintenance consumer as
`unavailable`; they neither certify an empty queue nor interrupt business work.
Per-decision non-waiting locks serialize observation and resolution writes;
completed decisions cannot be reopened by a competing observation.

Before a service-account decision enters that queue, the developer-service
workflow performs a bounded reconciliation across the project ledger, global
non-secret catalog, and provider identity/target readback. A unique match is
written back with `projects service-account set --apply` and consumed by the
active task; only absent, conflicting, unavailable, or protected decisions are
queued.

The hub reads inherited user/project scope, canonical project truth, observed
evidence, and bounded specialist outputs. It emits one project-internal decision,
retained uncertainty, and next action, or one compact human-only escalation. It
has no direct side effect and grants no legal, financial, identity, credential,
third-party, destructive, or irreversible external authority. Existing governed
orchestration and managed resident-thread workflows remain the only child-agent
execution owners.

## 9. Completion

This workflow completes when the proxy has:

- reconstructed the real scope and authority boundary;
- decided directly or used the minimum valuable child topology;
- synthesized one executable decision rather than forwarding debate;
- preserved only necessary durable rationale;
- enabled the source task to continue, or escalated one exact human-only item
  while unaffected work proceeds.

A decision-hub response is not implementation proof, provider readback, release
authority, or completion evidence for the source task. Those remain with their
existing owners.
