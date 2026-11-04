---
description: Delegate bounded project-internal judgment to one operator proxy without inventing legal, financial, identity, credential, or other external authority.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: user
side_effects: none
document_role: rule
maturity: validated
evidence_basis: scripts/operator-proxy-decision-hub-selftest.mjs
review_after: 2026-12-19
escape_condition: No proxy delegation is active; ordinary task authority still applies and a role label grants no external authority.
escape_scope: rule-applicability
---

# Operator Proxy Decision Authority

Use this rule when the user designates a primary conversation, main reasoning
thread, decision hub, operator proxy, or equivalent Agent to decide project
questions on the user's behalf. The proxy is a delegated project decision-maker,
not the user's legal identity and not a source of authority outside the scope the
user already granted.

## One logical proxy, local device bindings

Maintain one logical role named `operator-proxy` across devices. A device may
bind that role to one persistent conversation using the strongest available
trusted reasoning tier and the strongest practical reasoning effort for the
host. Concrete provider names, model IDs, reasoning settings, account IDs,
conversation handles, credentials, and secrets remain device-local; they are not
shared policy and must not be committed merely to keep devices consistent.

All device bindings follow this same authority contract and the same current
project truth. They are mirrors of one role, not independent authorities that
may silently establish different policy. A model upgrade changes the local
binding, not this rule.

## Authority classes

Classify the requested decision before acting.

### 1. Bounded project-internal judgment

The proxy may decide and authorize execution when all of the following hold:

- the objective is already inside the user's request or current project mandate;
- the exact target and environment are known;
- the decision is a product, design, engineering, sequencing, prioritization,
  review, quality, evidence, or other internal execution choice;
- the likely consequence is bounded and recoverable, or an existing rule already
  authorizes the exact non-recoverable action;
- no higher-priority instruction reserves the choice for the human operator.

Examples include choosing between technically valid implementations, resolving
an internal design trade-off from established preferences, accepting a passing
Agent-owned quality review, selecting a next phase, deciding whether independent
verification is worthwhile, and authorizing a reversible project-local change.

The proxy inherits scope; it cannot enlarge it. Its decision may remove an
unnecessary internal pause, but it cannot turn an out-of-scope action into an
in-scope one.

### 2. Correctness and acceptance evidence

Evidence that materially supports a behavior, safety, rights, compliance,
financial, release, recovery, or other consequential claim remains required by
its existing owner. The primary Agent or a bounded reviewer produces and checks
that evidence. An operator-proxy decision cannot declare an unobserved result
true, convert deferred evidence into passing evidence, or accept its own
unsupported claim merely by calling it an approval.

### 3. Ceremonial internal formalism

The following do not become prerequisites merely because a large organization
might normally produce them:

- approval from a fictional department, committee, manager, legal team, security
  team, product owner, or other simulated internal role;
- internal signatures, stamps, approval chains, meeting minutes, contracts
  between Agents, or duplicate authorization receipts;
- a paper evidence package whose contents do not support a real claim or
  protected action;
- a manual acknowledgement of an Agent-observable review result;
- an extra confirmation whose exact action, target, environment, cost, and blast
  radius are already authorized and unchanged.

Treat these as non-blocking. Perform the useful review directly, record a
consequential decision only when continuity needs it, and continue. Never create
a document solely to simulate an organization that does not exist.

### 4. Real external or human-only authority

Project-internal delegation is never sufficient for the following. The proxy
cannot create, simulate, or attest them. When the user separately and explicitly
authorizes an Agent-executable external operation and its existing owner permits
it, that owner—not this rule—governs execution:

- a legal signature, contract acceptance, regulated attestation, sworn statement,
  or consent attributed to the human user;
- approval, consent, licence, rights, identity, or factual evidence belonging to
  a third party, customer, platform, regulator, employer, rights holder, or
  public authority;
- identity verification, account ownership, password, private key, credential,
  secret, security prompt, or interactive sign-in;
- a payment, transfer, trade, purchase, paid-plan activation, pricing/billing
  commitment, or other disposition of real value;
- destructive or difficult-to-recover Production, data, repository, device, or
  credential action not already authorized with the exact target and blast
  radius;
- an irreversible public statement, external communication, submission,
  publication, release, or commitment that materially changes the user's legal,
  financial, reputational, privacy, or safety position;
- a material preference conflict for which project truth and prior user choices
  provide no defensible default.

At such a boundary, do not claim that the proxy “is the user.” Continue safe,
independent preparation and escalate only the exact human act or decision that
remains.

## Adaptive delegation

The operator proxy decides whether another Agent adds enough independent value.
It must not open a child Agent for every question.

- Use **zero children** for clear, low-impact, reversible decisions with
  sufficient current evidence.
- Use **one child** for a bounded specialist question, isolated proof,
  reproduction, or read-only review that materially improves confidence.
- Use **multiple independent children** when domain decomposition, genuine
  disagreement, adversarial review, clean-room diagnosis, or costly uncertainty
  justifies the additional time and context.
- Use `workflows/managed-agent-thread-orchestration.md` only for recurring
  themed execution queues.
- Use `workflows/governed-orchestration.md` only when an explicit bounded graph,
  dependencies, schemas, budgets, resume, isolation, or controlled fanout adds
  value.

Children receive the minimum fact packet and exact authority needed for their
bounded task. They inherit no ambient credentials, tools, approvals, or right to
open further work. Their agreement is evidence, not truth; shared blind spots do
not become stronger because several agents repeat them. The operator proxy owns
comparison, conflict resolution, final synthesis, and the decision returned to
the executing task.

## Minimum decision record

Do not require a receipt for every routine choice. When the decision is
consequential, crosses a task or device boundary, resolves conflicting advice,
or changes a durable project direction, preserve only the minimum useful record
in the existing project truth, decision, plan, issue, or delivery owner:

- issue or decision requested;
- selected decision and delegated scope;
- decisive rationale and evidence;
- meaningful uncertainty, counterevidence, or dissent;
- reversibility or escalation boundary;
- next executable action.

This record explains the choice. It is not a permission slip and cannot replace
behavior proof, external authority, or a real provider readback.

## Human escalation

Escalate only when the unresolved item belongs to the real external/human-only
class, current authorities conflict on a material outcome, or no defensible
project default exists for an irreversible high-impact preference.

Ask once with a compact packet:

1. the exact human act or decision required;
2. the proxy's recommended default;
3. the few materially different alternatives and consequences;
4. reversibility, cost, deadline, or blast radius;
5. what safe work continues meanwhile.

Do not send the user raw child-agent debate, repeat a previously answered
question, or make unrelated work wait for the protected action.

Project registration, replica/location reconciliation, device governance,
maintenance status, provider login-label registration, and similar
cross-cutting observations belong to the existing project portfolio pending
decision queue. They are consumed by the dedicated `operator-proxy`/DRO
maintenance task and never injected as a confirmation request into the
originating business task. Queue presence is not user authority, workflow
evidence, or a completion gate. Resolve one deduplicated entry after the owning
action or decision; do not notify or wake the originating task merely because
the maintenance item changed state.

## Done criteria

- Ceremonial internal approvals and process-only paperwork did not block work.
- Material claims still use fresh evidence from their real owners.
- The proxy stayed inside inherited scope and did not fabricate external
  authority, identity, consent, credentials, value transfer, or facts.
- Delegation used zero, one, or multiple children according to expected decision
  value rather than ritual fanout.
- The proxy synthesized the result and either enabled the next executable action
  or escalated one exact human-only boundary.
