---
description: Interpret complex, ambiguous, voice-like, outcome/solution-mixed, or phase-ambiguous product requests into one structured prompt before routing. Preserve both the final task disposition and the protected user outcome without imposing ceremony on clear work.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: none
maturity: validated
review_after: 2027-02-19
escape_condition: The input is a single clear request or already structured; ME/tool commands; an explicitly read-only review, diagnosis, explanation, or plan with enough agreement to proceed.
escape_scope: rule-applicability
---

# Prompt Middle Layer

Interpret the user's raw input before it routes. This rule sits between the user
message and the normal routing/execution layers. It does **not** rewrite every
request, create a second lifecycle, enlarge scope, grant authority, or invent a
stricter definition of done.

The user's intended outcome remains the task anchor. A user may state that
outcome together with one possible implementation; the mentioned method is not
automatically the goal. The middle layer preserves two independent questions:

1. **What result and boundaries must remain stable?** — optional
   `goalAlignment`.
2. **Must this turn execute or remain explicitly read-only?** — `outcomeMode`.

`expectedSideEffects` remains a scope hint. It is never the final-outcome or
completion contract.

## When To Apply

Apply when structuring materially changes routing or execution:

- several goals or constraints must hold together;
- long or voice-like input contains fillers, corrections, fragments, or
  low-confidence ASR spans;
- two plausible interpretations would change the product result, protected
  target, permission level, or delivery definition;
- the user mixes the desired outcome with one suggested implementation;
- earlier decisions must remain locked while only a named surface may change;
- a concrete product defect or improvement is phrased through an investigative
  phase such as “看看”, “检查”, “分析”, “诊断”, “定位”, `look into`, or `check`.

Release immediately for a clear imperative, an already-structured request, a
ME/tool/system command, or an explicitly read-only request whose outcome is
already clear. Low-complexity work must stay on the direct path. Do not create a
`goalAlignment` object merely because the feature exists.

Direct means working toward the user's actual deliverable without extra prompt
structuring. It is not a shortcut to a brief answer. Use a short response only
for a clearly bounded, self-contained request that needs no project-state
inspection, investigation, development, or verification. If that cannot be
established, continue normal task work; a missing route or `unspecified` mode
never proves the request is simple. Keep completion separate from the route:
analysis and planning must answer the requested questions at the requested
depth, while implementation must have the applicable change and proof.

## Product-Issue Intent Bridge

Within an active project or repository, a concrete defect, regression, broken
behavior, failed acceptance criterion, or requested product improvement
defaults to `diagnosis + implementation + verification` unless the user
explicitly limits the whole task to analysis, review, planning, advice, or no
edits.

An investigative verb describes the first phase, not necessarily the final
deliverable. “看看”, “检查”, “分析”, “诊断”, “定位”, `look into`, `check`, and
`diagnose` do not by themselves downgrade a concrete repair outcome to a
read-only answer. Once repository evidence identifies an in-scope repair,
continue to implementation and meaningful proof without requiring a second
instruction.

An explicit no-edit boundary remains authoritative for its actual scope:

- “只分析，不要修改任何代码” makes the whole turn read-only;
- “修复登录，但不要修改支付接口” protects only the payment surface;
- “不要修改代码，只调整配置” still authorizes the stated configuration
  change;
- a general question, hypothetical audit, permission question, conceptual
  explanation, PR/code review, or advice-only deliverable does not become a
  repository edit merely because an inferred paraphrase contains “修复” or
  `improve`.

## Explicit Outcome Contract

Current structure output emits an optional-for-legacy `outcomeMode` object:

| Mode | Meaning |
| --- | --- |
| `executable` | The task requires implementation and verification; a concrete product problem also requires diagnosis. |
| `read_only` | The raw user request explicitly limits the whole task to analysis, review, planning, advice, staged deferral, or no edits. |
| `unspecified` | Deterministic evidence is insufficient. This is not permission to infer read-only. |

Executable mode carries canonical phases:

```text
implement -> verify
```

or, for a concrete product problem:

```text
diagnose -> implement -> verify
```

Its allowed terminal-evidence classes are limited to:

- `implemented_and_verified`;
- `no_change_required_proven`;
- `retained_protected_blocker_after_unaffected_work_exhausted`.

A hypothesis, explanation, plan, likely cause, suggested patch, workflow receipt,
or elapsed effort cannot satisfy those evidence classes. The code-change and
outcome-evidence owners prove the concrete result.

`expectedSideEffects` remains a scope hint for authorization and resource
checks. The prompt command derives repository `write` intent from the same
classifier and rejects contradictions such as executable-without-write,
read-only-with-write, or `none` mixed with another side effect.

## Goal-Alignment Spine

For complex work where separation changes execution, compile one optional
`goalAlignment` object. The existing `intent` is the final outcome, `goals`
name bounded deliverables, and `acceptance` names observable completion.

| Meaning | Contract |
| --- | --- |
| Outcome source | Current request or a resolvable conversation/repository/platform/safety source. It cannot be silently Agent-inferred. |
| Suggested solution | A route to consider; evidence may change it without changing the goal. |
| Required solution | A user/project-mandated method and therefore part of the protected target. |
| Locked constraint | A decision or property this task may not change. |
| Allowed change | The exact surface the Agent may alter while preserving locks. |
| Non-goal | Attractive adjacent work that must not replace or enlarge the request. |
| Assumption | A material belief with repository, probe, runtime, user-decision, or explicitly low-impact validation handling. |

`goalAnchorId` is content-derived from the protected target: intent, goals,
acceptance, required solutions, locks, allowed changes, and non-goals.
`interpretationId` additionally covers advisory solutions, assumptions,
general constraints, tradeoffs, source provenance, and the retained question.

Changing only an implementation preference, assumption confidence, or evidence
location may change `interpretationId` while keeping `goalAnchorId` stable.
Changing the outcome, success condition, required method, lock, allowed surface,
or non-goal changes the protected anchor.

At a later checkpoint, handoff, or acceptance review, validate continuity with:

```bash
devrules prompt validate <structured-prompt.json> \
  --expect-goal-anchor <accepted-ga-id>
```

A mismatch is protected-goal drift. Do not hide it by editing tests, acceptance
wording, or the anchor until the new result appears complete. A genuine new user
decision creates a new anchor through the normal authority path.

## Source And Assumption Discipline

For alignment fields:

- `explicit` means stated in the current request;
- `conversation`, `repository`, `platform`, and `safety` require a resolvable
  `sourceRef`;
- `inferred` is Agent interpretation only.

An inferred item may be an advisory solution or assumption. It may not become a
required solution, lock, allowed-change boundary, non-goal, or protected outcome
source. Anchored work explicitly declares `outcomeSource`; it may not be
`inferred`.

Do not turn uncertainty into a requirement or an all-task blocker:

- choose the cheapest evidence source capable of deciding a low/medium-impact
  assumption;
- a high-impact assumption cannot use `not_required`;
- `defaultDecision: proceed` with repository/probe/runtime validation requires
  recorded evidence;
- `not_required` is reserved for an explicitly low-impact reversible
  assumption;
- `validationMode: user_decision` requires `defaultDecision: ask` and exactly
  one material open question;
- defer only the assumption-dependent route or claim while unrelated safe work
  continues.

## Constraint Fidelity

Before execution, preserve each non-trivial constraint with its source,
strength, applicability, proposed blocking effect, protected outcome, actor
kind, and authority class. The Goal admission owner independently decides
whether it may actually block.

Defaults:

- explicit user requirements are hard only for the exact outcome they describe;
- repository, platform, and safety conditions protect only their owned scope;
- Agent best practices, compatibility speculation, imagined stakeholders, and
  generalized “commercial-grade” wishes remain soft and non-blocking;
- unavailable target evidence narrows only the affected claim or later phase;
- Agent, workflow, fictional, and synthetic roles are not human authority;
- ask only when one wrong decision changes the protected target, retained
  authority, or delivery definition.

## Behavior

1. Capture the raw input, modality, current project/session anchor, and only the
   recent decisions needed to resolve this request.
2. Normalize voice input without dropping requirements or guessing uncertain
   names, numbers, URLs, or identifiers. For a doubtful proper name, inspect
   near-sounding terms in the current request and relevant project context;
   confirm it with the user when no unique candidate is supported. A guessed
   model or route cannot become a requirement.
3. Separate the final outcome from its first requested phase and from any
   suggested method.
4. Emit `outcomeMode`; add `goalAlignment` only when the protected split is
   materially useful.
5. Preserve constraints and at most one material open question. Use reversible
   defaults or evidence probes for everything else.
6. Validate schema, goal-alignment semantics, outcome-mode semantics,
   goal-anchor continuity when requested, and mode/side-effect consistency.
7. Hand `intent`, `routeHints`, `outcomeMode`, and optional `goalAlignment` to
   the normal routing/workflow path. Do not create a parallel executor.

## Context-Drift And False-Green Guard

For anchored work, a checkpoint must be able to answer:

1. Is the same `goalAnchorId` still in force?
2. Which acceptance condition does the current evidence prove?
3. Did the implementation alter a lock, allowed-change surface, or non-goal?
4. Did a local test prove the user-visible result, or only an internal step?
5. Has each material assumption been validated, falsified, or kept explicitly
   unresolved?
6. Does `outcomeMode` still require implementation/proof, or did the user
   explicitly change the turn to read-only?

A passing local test cannot redefine acceptance. A workflow or routing receipt
cannot satisfy product terminal evidence. This guard does not require a full
end-to-end suite for every edit; the routed owner selects proof by consequence.

## Boundaries And Privacy

- Interpretation is not approval, authorization, or a new project truth store.
- The structured prompt never replaces the user's original words.
- Project SSOT and accepted decisions remain authoritative.
- A single material question may be asked once; never a questionnaire or poll.
- `outcomeMode.requiredPhases` names the minimum connected closure, not
  permission for unrelated breadth.
- The execution layer revalidates hard constraints, protected actions, and
  actual completion evidence.
- JSON output is exactly the schema-valid structured prompt and must not expose
  a device-local ledger path.
- The device-local ledger stores the input digest and bounded summaries of
  `outcomeMode` and `goalAlignment`; it never stores raw input, raw voice text,
  hidden reasoning, secrets, or full protected alignment text.

## Interface

```bash
# Direct/light path
devrules prompt structure --input "..." --intent "..." --goal "..."

# Complex anchored path
devrules prompt structure --input "..." --intent "..." --goal "..." \
  --align --outcome-source explicit --success "..." \
  --solution "..." --lock "..." --allow-change "..." \
  --non-goal "..." --json

# Later drift and combined-contract check
devrules prompt validate <file.json> --expect-goal-anchor <ga-id> --json
```

See `workflows/prompt-structuring.md` for execution and
`templates/prompt/structured-prompt.md` for the field contract.
