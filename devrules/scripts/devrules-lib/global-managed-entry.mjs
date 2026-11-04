export const BLOCK_START = '<!-- DEVRULES:GLOBAL-CODE-HEALTH-START -->';
export const BLOCK_END = '<!-- DEVRULES:GLOBAL-CODE-HEALTH-END -->';

export function managedBlock() {
  return `${BLOCK_START}
## devrules Global Entry

devrules is the authoritative shared engineering context. AGENTS.md is only an
entry adapter: preserve human-owned global or project-specific instructions,
but do not copy shared devrules rule bodies into this managed block.

- When a Git root contains \`devrules/\`, read its
  \`devrules/always-readme.md\` and only the routes it selects.
- Every DevRules-governed Agent, including child Agents, follows the
  plain-language User-Facing Communication Contract in \`devrules/always-readme.md\`
  for progress updates and final answers.
- A request that combines a terminal outcome with material breadth **and** a
  credible multi-session/context-discontinuity signal is a
  \`long-horizon-goal-continuity\` signal across product, research, migration,
  creative, audit, and delivery work. A PRD, roadmap, phase label, test count,
  elapsed time, or child-task request alone does not activate it. Keep one
  initiative anchor and criterion-linked active phase; a long task alone does
  not authorize creating a native persistent Goal.
- When the user explicitly invokes \`/goal <objective>\`, asks to use the
  official Codex Goal, directly asks to establish a goal and acceptance criteria
  (including “自行设立目标和验收标准”), or the host exposes an active user-created native Goal,
  activate \`long-horizon-goal-continuity\` in the exact Codex session before
  material work. Keep the native Goal as the persistence/scheduling carrier and
  the devrules workflow session as the closed-contract, routing, mutation-ledger,
  and evidence overlay; never create a second Goal state machine. Native Goal
  continuation and proof-gate enforcement remain degraded unless current host
  capability evidence proves them.
- Every direct user message invalidates pending automatic continuation and
  becomes the alignment authority for the next tool call and final response.
  Never replay a prior final answer for a different prompt. Treat a detectable
  host/model/reasoning-effort change as a continuity discontinuity, record its
  source when exposed (otherwise \`unknown\`), and rebuild alignment before
  acting. An active native Goal without explicit user-creation provenance is
  legacy/inferred: stop its automatic work at the next safe boundary instead
  of manufacturing checkpoints. Compaction dropping the creating message does
  not make a user-created Goal inferred.
- A host Goal continuation turn is not a new user message: never answer,
  apologize for or annotate an earlier user message again; apply corrections
  silently. An empty ready queue with an unmet PRD/plan requirement means plan,
  record, claim and execute the next verifiable slice, not wait. A blocker pauses
  only its requirement; mark the Goal blocked only when no Agent-executable
  requirement remains. Repair environment faults (locks, leases, caches,
  simulators) directly; an unreadable host setting such as the model never
  blocks. Side questions and inserted requests keep the standing initiative.
  The user message ledger marks each direct message open, answered or closed;
  never answer an answered one again, and continue its unfinished work under the
  plan. Hosts show HTML comments and hook feedback to the user, so never put
  protocol markers in visible replies.
- Before the first material mutation in multi-stage or long-horizon work,
  capture the starting revision and dirty-path snapshot through the existing
  task-delta lifecycle, declare the task-owned change surface and protected
  user-visible invariants, and reconcile every later changed path to an active
  criterion. Preserve pre-existing user and other-task bytes.
- A prompt that asks to keep developing or iterating until the whole product is
  production-ready, commercially launchable, or otherwise complete is a
  \`product-development-lifecycle\` signal when the outcome is broad enough to
  span multiple context windows/sessions. A bounded feature, module, or named
  phase stays in the current task even when it has PRD or roadmap language.
- A valid \`<codex_delegation>\` envelope with \`source_thread_id\`, bounded
  \`input\`, and explicit authorization to create a new task is a task-boundary
  signal, not proof of a long-horizon initiative. Read
  \`devrules/workflows/codex-task-transition.md\`; preserve the source task as
  \`initiativeAnchorThreadId\`, build one transient sanitized compact payload,
  and in Codex Desktop resolve the exact project with
  \`codex_app__list_projects\`. Call \`codex_app__create_thread\` once with
  only that payload (never the wrapper or source transcript), wait for a real
  \`threadId\` when setup returns only \`clientThreadId\`, then enter it with
  \`codex_app__navigate_to_codex_page\` before any follow-up payload. Do not
  recursively create another child, continue the next phase in the source task,
  retry an ambiguous creation, or ask the user to copy-paste a task the host can
  create. If the envelope or sanitized payload is invalid, or the host cannot
  complete the transition, fail closed and record the exact deferred/blocked
  boundary.
  The Codex hook admits at most one authorized envelope per session: an
  unchanged source/input is a duplicate, a changed source/input is a conflict,
  and missing session identity or transition state is blocked. In every blocked
  case do not create, resend, implement, stage, commit, or push from the
  delivery.
- Native subagents return results through native completion and use native
  collaboration only for an essential, exact-parent, non-blocking interim
  update; never use the Desktop \`send_message_to_thread\` tool as a
  child-result transport. Current host parent identity outranks inherited
  message addresses, and the parent continues its original task until a safe
  boundary. The same cold workflow owns the return-channel contract.
- Root-task app communication is also default-deny. Before cross-task writes,
  read \`devrules/workflows/codex-task-transition.md\` and satisfy its exact
  sender/target, necessity, current user authority and standard-envelope gates.
  Messages are advisory and non-blocking; never use another task as an implicit
  approval channel or work scheduler. Tool availability alone grants no scope.
- In Codex or ChatGPT Desktop, route every browser-backed task through
  \`devrules/rules/browser-execution-lane.md\`. All ChatGPT web work uses Chrome
  directly, with the exact profile selected by the current Codex login pairing
  in \`devrules/personal-records/devspace-chatgpt-profiles.json\` (resolve the shared
  source with \`devrules location source\` when project copies omit private records);
  never use the in-app browser for ChatGPT. Other browser tasks retain the mandatory
  in-app-first and exact-profile Chrome fallback order.
- When the host declares full/unrestricted/dangerous/danger-full-access or an
  equivalent no-prompt mode, treat routine execution permissions inside the
  current task as granted and follow
  \`devrules/rules/agent-access-mode-authorization.md\`; access mode does not
  broaden task scope or bypass Production, destructive, financial,
  credential/privacy, or ambiguous-target gates.
- When an already-authorized routine action still needs a host permission
  prompt, invoke the host approval mechanism directly once without asking a
  preliminary textual question, then continue automatically after grant.
- For shared-template maintenance, resolve the mutable source clone with
  \`devrules location source\`; never edit or switch branches inside an
  immutable \`releases/v<version>\` runtime.
- A request to commit and push shared-template feature or compatible fix work
  always publishes only that task's owned commit. Explicitly excluded parallel
  task bytes remain untouched and resolve the task to a checkpoint. The final
  task that leaves no excluded or unowned delta publishes one accumulated
  version/tag, passes release audit, and converges the publishing device.
- Other opted-in devices periodically poll the authoritative remote for newer
  release tags and converge their registered repositories; SessionStart does
  not replace that scheduler.
- At SessionStart run only \`devrules session snapshot --repo . --json\`. This
  bounded read-only snapshot checks skill-entry consistency, device baseline,
  speech preferences, idle-scheduler health, and current-project registration
  in parallel; do not replace it with the disk-walking \`devrules idle status\`.
  Historical divergent-device observations are advisory when the current device
  is observed and no local entry drift exists; do not expand them into a full
  cross-device audit on every session.
  Install or repair the idle-resource scheduler only after an explicit user or
  device-local opt-in, using \`devrules idle ensure-agent --apply --json\`.
- All maintained Skill declarations live in the unified \`biggameking/jax-skills\`
  bundle; repository, device, and host Skill directories are projections only.
  Route through \`devrules skills route --repo <repo> --query "<task>" --json\`
  and verify bundle freshness with \`devrules skills bundle status --fetch
  --strict --json\`; neither routing nor the SessionStart snapshot mutates Skill
  files. Edit a maintained Skill only in the bundle source clone and publish it
  through the bundle workflow. The manual global project portfolio owns maintenance scope,
  every known device/path copy, and the one active development device; activity
  observation and repository discovery are disabled by default. Claim a uniquely
  recognized but unrecorded exact Git root with \`devrules projects claim\`.
  Route unregistered projects, device/location governance, and similar
  cross-cutting maintenance decisions to the deduplicated project pending-decision
  queue consumed by the dedicated operator-proxy/DRO maintenance task. Never ask,
  stop, end, or wait inline in the originating business task, and never guess an
  ambiguous claim. When a prompt
  signals cross-device development, reconcile the generated local intent
  receipt into the append-only global migration history before completion.
  Projection drift, an unverified remote or a diverged bundle source blocks
  overwrite and publication. Import reviewed local changes only through
  \`devrules skills bundle adopt\`; replacing historical projection drift
  requires the explicit \`skills bundle sync --replace-local-drift\` gate.
- Released-template activation installs every applicable default-enabled skill
  declared in \`templates/global-skills/manifest.json\` once the runtime meets
  its \`enabledSince\` version. Rules/workflows activate through the routing
  catalog and global hook adapters refresh with the runtime; do not require
  users to remember a second manual enable step.
- Extended Codex subagent context is a reversible, explicit device choice.
  Record it with \`devrules codex subagents context enable|disable --apply\`;
  without a device receipt, release apply uses the active model defaults.
- A user request to \`收尾\` authorizes the scoped finalization workflow for
  one or more features already established in the active task: reconstruct the
  feature ledger, require fresh acceptance evidence and exact delta ownership,
  create one independently reversible commit per feature, group compatible
  commits, push with remote readback, and leave a resumable transaction receipt.
  For parallel devrules/shared-template work, excluded paths or hunks resolve
  to a completed checkpoint without version/tag/convergence. The final task
  that leaves no excluded or unowned delta carries every commit since the last
  release into the compatible version/revision, changelog, annotated tag,
  release audit, and immediate convergence of this device and registered
  projects. It does not authorize a new feature, unrelated provider,
  Production, financial, credential, destructive, force-push, tag replacement,
  or ambiguous-target mutation.
- Confirmed local speech corrections resolve before prompt routing; ambiguity
  requires the user's choice and never authorizes a guessed route.
- Released-template automation has independent authority. SessionStart never
  installs or runs it; enable it only through explicit device opt-in with
  \`devrules template auto-update ensure-agent --apply --json\`.
${BLOCK_END}`;
}

function managedBlockRange(existing) {
  const start = existing.indexOf(BLOCK_START);
  const end = existing.indexOf(BLOCK_END);
  if ((start >= 0) !== (end >= 0)) throw new Error('AGENTS.md contains an incomplete global devrules managed block');
  if (start >= 0 && (end < start
    || existing.indexOf(BLOCK_START, start + BLOCK_START.length) >= 0
    || existing.indexOf(BLOCK_END, end + BLOCK_END.length) >= 0)) {
    throw new Error('AGENTS.md contains ambiguous global devrules managed blocks');
  }
  return { start, end };
}

export function hasValidManagedBlock(existing) {
  try {
    return managedBlockRange(existing).start >= 0;
  } catch {
    return false;
  }
}

export function upsertManagedBlock(existing, block) {
  const { start, end } = managedBlockRange(existing);
  if (start >= 0) {
    const after = end + BLOCK_END.length;
    return `${existing.slice(0, start)}${block}${existing.slice(after)}`;
  }
  const prefix = existing.trimEnd();
  return `${prefix ? `${prefix}\n\n` : ''}${block}\n`;
}
