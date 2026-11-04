---
description: Universal workflow for implementing code changes through the smallest correct boundary and sufficient proof.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Code Change Workflow

Use for executable code, scripts, build logic and configuration changes,
including diagnosis of a concrete repair request. Read-only work,
documentation-only edits, generated refreshes and design-only work use their
owning workflow.

## Direct Execution Is The Default

When the owner and proof are clear: read the owning code, implement the requested
behavior, run the closest sufficient check, review the diff and stop.
Do not produce a plan, lane classification, impact table, or evidence inventory
for this path. A clear local edit needs no receipt unless the repository requires
one. Use repository-native tools;
load profiles and specialist guidance only when current evidence requires them.

Preserve other tasks' bytes and the user's scope. Analysis does not expand
implementation, inspection, tests or cleanup. Verification follows the changed
boundary and its consequences, never from how long the Agent deliberated.

## Repository-Bound Delegation And Review

Before delegating repository-scoped work, give the child the canonical
absolute repository root, the repository identity guard, the exact allowed
paths, and a first-command root check. For a Git repository, the child must run
`git -C <absolute-root> rev-parse --show-toplevel`, normalize the returned and
declared paths using the host's path rules, and compare them before any other
repository-relative read, listing, status, or write. If they differ, the child
stops without inspecting the resolved repository and reports the mismatch to
the parent. Never infer the target from inherited CWD, a directory basename,
or the most recently active project.

Give each independent reviewer one exact artifact set and one verdict scope.
Declare which later action depends on each review. Record each verdict
separately; missing evidence blocks only the action that consumes it. A missing
scanner review can block a remote scan while a complete governance review still
passes. Do not make one reviewer wait on a separate review whose result is not
an input to its assigned verdict.

For revisioned work packages, resolve execution commands and inputs from the
current package definition and its bound receipts. Verify the exact path and
revision before execution; historical or unversioned summaries are not command
authority. Bind each review and validation to that revision's input hashes, and
check the binding before execution and when recording the result. If a shared
projection changes mid-run, preserve the earlier receipts, register a new
package revision for the new bytes, and rerun only checks that consume changed
inputs. Do not repeat remote or device work whose inputs remain unchanged.

For long-running validation, keep per-test progress visible. A runner's JSON
mode may suppress that stream, so use it only when a machine-readable result is
consumed. If output is quiet, inspect the owning runner and process once before
classifying a stall or restarting. Preserve timeout evidence and narrow to the
closest changed-boundary check before considering a broad retry.

## Efficiency Limits Breadth, Not Required Depth

A concrete repair still requires owner inspection, a falsifiable cause,
implementation and meaningful proof. A smaller path removes unrelated work;
it does not permit a shallow answer or early completion.
Optimize time to first concrete action and evidence, not time to final response.

## Solution Sufficiency Ladder

Choose the first sufficient layer, in this order:

1. **No new implementation:** existing behavior, configuration or operation.
2. **Existing repository owner:** the current helper, type, schema or component.
3. **Standard library or native platform:** a supported native capability.
4. **Already-installed dependency:** its declared supported public surface.
5. **Minimum new code:** one cohesive addition at the existing owner.

Preserve requirements, conventions, maintainability, safety, authorization, data integrity,
accessibility and operational behavior. A shorter implementation is not simpler
when it distributes policy across callers or adds hidden effects or contracts.
Line count remains a review signal, never the selection oracle. Do not create a
comparison report or search the ecosystem for an ordinary local change.

## Supporting Change And Safety Admission

Uncertainty is not a product requirement. Add a fallback, guard, retry,
configuration, abstraction, compatibility path, test or gate only for an
explicit current contract, a reproduced failure, a real affected boundary,
observed variation or an applicable repository-owned gate.

Trust repository-owned types, schemas and framework guarantees. Repair a false
invariant at its owner. Do not silently substitute a default or wrap internal
calls in generic handling. Minimal implementation never means removing necessary validation or allowing a
program to crash, corrupt data, violate authorization
or hide a security failure. Validate untrusted input and admitted failure states;
use visible controlled errors at runtime boundaries and reserve assertions for
internal invariants where fail-fast is safer.

- A regression test is warranted when it would fail against defective behavior,
  preserve observable behavior in a refactor or cover a consequential contract.
  Otherwise reuse the closest existing proof.
- A fallback names the product outcome for a known failure. A retry needs
  transient-failure evidence, idempotency, bounds, backoff, cancellation and
  observability.
- Configuration and abstraction reflect current variation or responsibility.
  Compatibility follows the current-version convergence contract below.

Resolve uncertainty with a targeted read or probe. Generated variation belongs
only to changed input-variation contracts, such as parsers or state machines;
it is not a universal companion to executable code changes. Retain registered
oracles and replayable seeds when it is needed.

## Current-Version Convergence Default

Every affected feature change and upgrade includes migration as part of the
feature, without a separate user request. Preserve effective data, project
customizations and required behavior, then move supported old representations
to the current contract. The normal result has one active structure and one
current write format. An old reader is a migration entrance, not a permanent
second writer or an excuse to leave obsolete active instructions in place.

Use the existing feature, task or delivery evidence; do not add a new migration
state machine or a plan file. Before changing a format, path, entry, ownership
or behavior, identify the affected historical inputs and current destination.
Choose a disposition for each affected item:

- Transform valuable state or customization into the current representation.
- Regenerate disposable derived content from its current authoritative source.
- Retire verified obsolete managed files, references and code paths after their
  required content and consumers have moved.
- Preserve unresolved or unknown bytes for bounded Agent review; name the
  affected requirement and next action instead of claiming convergence.

The Agent compares old content, current authority and actual consumers. Routine
semantic migration inside the authorized change proceeds automatically.
Protect unrelated task bytes and user-owned invariants. A filename, age or
missing current-template entry alone is never deletion evidence. Unique or
uncertain content uses the recoverable deletion policy in
`rules/safety-bottom-line.md`; backups stay outside active discovery/context
paths and are not alternate runtime truth. Unknown future schemas fail closed.

Normalize at the existing read/adoption/update boundary and persist through its
current writer, lock and transaction owner. Complete required migration before
activating dependent behavior or reporting that surface current. An unattended
updater handles only deterministic transformations; semantic conflicts defer
their affected module for Agent resolution under the same upgrade workflow.
Do not silently turn obsolete shared content into project ownership to make an
update pass. Independent safe modules may still converge.

Temporary support for a real external consumer or staged rollout names that
consumer, supported inputs, removal condition and owning change. Keep the
adapter at the boundary and the internal representation current. An explicit
project contract can retain such support; historical variation alone cannot.

Completion evidence observes representative supported old input reaching the
current form, effective data and behavior surviving, obsolete active artifacts
being absent, and a repeated migration changing no bytes. For a consequential
write or deletion, prove failure recovery and preservation of unresolved bytes.
Cover skipped versions when the owner supports them. Reuse sufficient existing
proof; verify only the affected family, not every untouched historical record.
Migration debt remains an unmet affected criterion until resolved or covered
by the explicit temporary-consumer contract.

## Evidence-Triggered Contract Closure

Do not run a sibling sweep by default. Inspect callers, adapters, platforms or
negative paths only when evidence connects them through the same observable
contract, owner, shared type/schema or failing nearby proof. Include only the
connected paths that would otherwise leave the same current behavior inconsistent;
stop at the stable owner boundary. Similar names and framework symmetry are
insufficient. Check deletion and negative behavior only when the contract
includes them.

A user report of one instance of an explicit class is current evidence for that
class: handle all members of the named family within scope. A different owner's
verified defect uses the disposition below, not a repository-wide cleanup.

Load additional guidance only for the observed consequence:

| Evidence | Existing owner |
| --- | --- |
| Unclear ownership, cross-module behavior or a changed shared/public contract | `workflows/architecture-change-review.md` |
| A failure needs causal diagnosis | `workflows/debug-root-cause.md` |
| Changed data, trust, concurrency, compatibility, provider or platform behavior | The matching routed specialist |
| Production, release, destructive, financial or credential/privacy action | The existing owner of that protected action; preserve its authority and gates |
| A material source copy, build tree or test sandbox | `rules/device-resource-safety.md` |
| Structure or interface changes | Update the owning contract and README anchor |

For those cases, state the affected done criteria and inspect only the connected
boundary. Wording, file counts and subjective confidence do not justify extra
work. Ordinary edits need no artifact inventory or new sandbox.

## Discovered Defect Disposition

Use `rules/goal-first-autonomous-continuation.md` (Discovered-Problem Closure)
as the single admission authority. In existing task evidence bind the parent
criterion, owner, reproduced cause, reversible fix and closest proof.
When required evidence fails, do not end the task at the first gate; do not
default to report-only. Repair task-owned causes and admitted adjacent defects.
Isolate an admitted different-owner defect as one bounded child unit, commit, or
stacked PR, subject to the host's delegation authority. Then rerun the exact
failed command and affected non-interference proof, and resume the parent.
Pause only the real protected action; continue unaffected authorized work.
A suspicion is not a verified defect. Mention verified defects only with their
closed disposition under the admission owner.

## Fast Feedback And Completion Proof

Before an expensive build, resolve new external imports against declared
dependencies and public exports. A familiar library name or transitive install
is not proof of availability.

Run the shortest existing check that reaches the changed behavior. A fixed stack
of test, lint, typecheck, build, health audit and full suite is unnecessary when
a smaller proof suffices. Mandatory repository gates remain mandatory when
applicable. Run `code-health.mjs audit` only for a declared gate or observed
health pressure in touched code.

Read the result; a successful process, test count or report alone does not prove
the requested effect. For multi-claim feature, phase, candidate, audit or release
acceptance, use `rules/outcome-evidence-governance.md`.
Treat the selected completion evidence set as closed: add checks only when a
failure or new fact exposes another boundary. Reuse valid evidence until its
relevant source, inputs, configuration or environment changes. Once sufficient
proof and applicable gates pass, verification is closed; review the diff and stop.

Use existing task-delta state for multi-stage, handed-off or structurally
significant work that needs durable traceability. Do not create a plan file.
If a managed worktree omits the local devrules projection, invoke the verified
canonical checkout's `devrules/scripts/task-delta.mjs` with `--repo` pointing to
the task worktree. Preserve canonical project/device identity; do not copy the
rule tree, register a second project or retry a missing worktree-relative script.

## User-Visible Delivery

For a change to an app, plugin, CLI or device build, the closest proof is the
user's running instance, not the build artifact:

1. Follow declared release and test-run modes. Give development builds a
   distinct identity and keep exactly one installed release registration.
2. Stop only the exact old instance of the same variant, install where the user
   runs it, relaunch and confirm one instance per variant. Restart caching hosts.
3. Observe the effect in that instance. For UI, capture it freshly;
   do not present source code as the result.
4. If installation is unavailable, say the user will not see the change yet
   and what remains. A build, test or install exit status is not runtime proof.

Run interactive programs during verification only with a time bound and
scripted capture. Watchers notify on new errors or state changes, not repeated
lines.

## Executable Terminal Gate

Finish only after implemented behavior has meaningful proof, evidence shows no
change is required, or a real external/protected boundary prevents the remaining
action and unaffected work is completed or exhausted.
A hypothesis, explanation, plan, review comment, likely root cause or proposed
patch is not completion.
Do not ask the user to repeat a repair request already authorized.

Record exact checks and any material limits in the repository's technical evidence.
Follow the User-Facing Communication Contract in `always-readme.md`
for the result, consequential problems and required user action. A passing
receipt cannot override a known failure or contradictory observation.
