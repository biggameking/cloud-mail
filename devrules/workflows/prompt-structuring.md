---
description: Interpret complex, voice-like, ambiguous, outcome/solution-mixed, or phase-ambiguous product input before routing. Preserve final disposition, protected goal identity, constraints, and privacy without slowing clear work.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: none
---

# Prompt Structuring Workflow

Use this workflow only when `rules/prompt-middle-layer.md` triggers. It produces
one validated structured prompt and hands it to the existing router and
execution owners. It does not create another task lifecycle, executor, approval
path, or evidence store.

Low-complexity requests bypass this workflow. The middle layer is valuable only
when structuring changes the result, permission boundary, route, or completion
behavior.

## Trigger Checklist

Run the pipeline when any of these is true:

| Signal | Example |
| --- | --- |
| Several coupled goals/constraints | “重构订阅页并加试用引导，但不能动支付接口” |
| Voice-like or large transcription | fillers, corrections, fragments, uncertain ASR spans |
| Material ambiguity | two readings change product scope, authority, or done state |
| Outcome mixed with a suggested method | desired result plus one proposed framework/implementation |
| Locked versus allowed surface | preserve approved layout while changing visual detail only |
| Product phase ambiguity | “这个按钮没反应，你看看” or “页面太拥挤，分析一下” |

Release immediately for a clear imperative, already-structured input,
ME/tool/system command, or an explicitly read-only request whose outcome is
clear.

## Pipeline

### 1. Capture

Keep the raw input unchanged in the active conversation. Bind only the context
needed to interpret it:

- current repository/project;
- immediate session thread;
- current project profile and directly relevant accepted decisions;
- named files, URLs, identifiers, and artifacts.

Do not recursively load unrelated memory or repository areas.

### 2. Normalize Voice Input

- remove fillers without dropping requirements;
- merge run-on fragments without changing meaning;
- preserve names, numbers, URLs, and identifiers verbatim;
- for unfamiliar names, check near-sounding terms in the immediate conversation
  and relevant project context; identify a supported interpretation as such,
  and ask for the exact name when no single candidate is supported;
- mark remaining uncertain ASR spans rather than guessing;
- do not add roles, quality thresholds, sign-offs, tests, or scope absent from
  user/project authority.

### 3. Separate The Contracts

State the final user outcome separately from the first requested phase and from
any proposed implementation.

Produce core fields per `templates/prompt/structured-prompt.md`:

- `intent`, `goals`, and optional `acceptance`;
- `constraints`, `tradeoffs`, `inputs`, and at most one `openQuestion`;
- `routeHints` and optional `voiceFidelity`;
- `outcomeMode` for the current turn's final disposition;
- optional `goalAlignment` when protected outcome/solution/boundary separation
  is materially useful;
- `expectedSideEffects` for downstream scope and authority checks only.

### 4. Classify Outcome Mode

Consume `outcomeMode` as follows:

1. A concrete current-product defect, regression, failed acceptance condition,
   broken behavior, or requested improvement defaults to executable unless the
   user explicitly limits the whole turn to read-only work.
2. Investigative verbs describe the first phase; they do not erase the final
   repair outcome.
3. A scoped no-change condition protects only the named surface.
4. A general question, concept explanation, permission question, hypothetical
   audit, PR/code review, advice request, or staged “analyse now, fix later”
   remains non-writing.
5. Executable product problems require `diagnose, implement, verify`; clear
   implementation requires `implement, verify`.
6. Executable terminal evidence is limited to implementation plus proof,
   no-change proof, or one retained protected blocker after unaffected work is
   exhausted.
7. `unspecified` must not infer read-only. Preserve the supplied intent and let
   the owning route obtain closer evidence.

### 5. Compile Goal Alignment When Needed

Create `goalAlignment` only when it prevents real drift. Bind:

- current non-inferred outcome source and source reference when required;
- observable acceptance;
- suggested versus required solutions;
- locked constraints;
- allowed change surface;
- non-goals;
- material assumptions, validation paths, and default decisions.

`goalAnchorId` protects the outcome, acceptance, required methods, locks,
allowed changes, and non-goals. `interpretationId` additionally records advisory
solutions, assumptions, provenance, general constraints, tradeoffs, and the
retained question.

A changed implementation preference may update only `interpretationId`. A
changed outcome or protected boundary changes `goalAnchorId` and requires the
normal user/project authority path.

### 6. Preserve Constraint And Assumption Authority

- Bind each condition to its strongest truthful source.
- Agent-inferred items stay soft/non-blocking unless another authority owns the
  requirement.
- Non-explicit alignment sources require resolvable references.
- An inferred item cannot become a required solution, lock, allowed-change
  boundary, non-goal, or protected outcome.
- High-impact assumptions require validation.
- Proceeding under repository/probe/runtime validation requires recorded
  evidence; otherwise defer only the dependent route or claim.
- Ask once only for a genuinely material unresolved user decision.
- Hand every proposed blocker to
  `rules/goal-first-autonomous-continuation.md` for independent admission.

### 7. Validate One Combined Contract

Validation must cover all applicable layers:

```text
JSON schema
+ goalAlignment semantics and content identities
+ expected goal-anchor continuity when supplied
+ outcomeMode phases and terminal evidence
+ outcomeMode / expectedSideEffects consistency
```

A schema-green document with a drifted goal anchor or contradictory mode/effect
pair is invalid. Legacy documents may omit both optional objects; new helper
output emits `outcomeMode` and adds `goalAlignment` only when requested.

### 8. Hand Off Without A Parallel Lifecycle

Feed the existing router and workflow path:

- keep `intent`, `outcomeMode`, and optional `goalAlignment` at the head of the
  working prompt;
- route from `routeHints` or normal repository routing;
- require the downstream owner to preserve `goalAnchorId` when present;
- require executable mode to continue beyond diagnosis/explanation to an
  allowed terminal state;
- treat `requiredPhases` as the minimum connected closure, not authority for a
  repository-wide sweep;
- treat workflow/activation receipts as process evidence, not product terminal
  evidence;
- keep constraints subject to Goal admission and protected-action rules.

### 9. Record Bounded Observability

The deterministic helper appends one device-local record unless `--no-ledger`:

- record identity, modality, source, intent/goals, bounded constraints,
  route hints, expected side effects, and input digest;
- bounded `outcomeMode` summary;
- bounded `goalAlignment` identity/count summary when present;
- later outcome/effectiveness only through the owning extension point.

Never persist raw input, raw voice text, full protected alignment text, hidden
reasoning, secrets, or a device-local ledger path in project-facing JSON.

## Commands

```bash
# Light/current-turn structure
devrules prompt structure --repo <repo> \
  --input "raw request" --intent "final outcome" --goal "bounded result" --json

# Anchored complex structure
devrules prompt structure --repo <repo> \
  --input "raw request" --intent "final outcome" --goal "bounded result" \
  --align --outcome-source explicit --success "observable result" \
  --solution "candidate method" --lock "preserve X" \
  --allow-change "change Y" --non-goal "do not add Z" --json

# Combined validation and drift check
devrules prompt validate <file.json> \
  --expect-goal-anchor <accepted-ga-id> --json

# Bounded local history
devrules prompt history --days 30 --json
```

## Done

The workflow is complete when:

- the user's final outcome is not replaced by its first phase or suggested
  method;
- schema and every applicable semantic validator pass;
- at most one material question remains;
- no Agent inference gained blocking or protected authority;
- `unspecified` was not treated as read-only;
- routing consumed the bounded prompt without a new lifecycle;
- executable work cannot terminate at explanation, planning, a likely cause, or
  a workflow receipt;
- JSON and ledger privacy boundaries remain intact.
