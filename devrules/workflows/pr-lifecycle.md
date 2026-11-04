---
description: One PR lifecycle from local or ChatGPT Web development through local handoff, merge, branch cleanup, and the next release.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: external
---

# PR Lifecycle: Development To Release

Use this page when creating, accepting, merging, inventorying, or cleaning up a
PR. It joins the existing owners; it does not replace their checks or create a
new PR state machine. GitHub owns live PR/branch state, the committed Delivery
Packet owns requirements and deferred work, and the dated PR/branch ledger owns
maintenance history. Read live state again before acting on an old record.
This workflow grants no
commit, push, merge, cleanup, or release authority beyond the current user scope.
Complete authorized local preparation before asking once for any missing
protected external action.

## Two everyday entry paths

| Work starts | Delivery path | Record of origin |
| --- | --- | --- |
| On a local device | Follow `git-multi-device-sync.md`: ordinary work uses the configured default branch; a PR branch is used only when repository policy, a registered replica, or justified concurrent work requires it. A direct-main commit has no fictional PR. | Local task/commit and device evidence; if there is a PR, add `local-device` and the non-secret device code to its packet report. |
| In ChatGPT Web cloud development | Follow `cloud-github-development.md`: create a real Draft PR early, commit the packet and source, and keep later work on that PR. | Add `chatgpt-web` to the packet report and an opaque conversation locator ref when known. The device-private `chatgpt-cloud` index maps that ref to the verified ChatGPT account alias and exact conversation; the private profile record supplies the account/device pairing. |

The ChatGPT account that ran the conversation and the GitHub account that
submitted the PR are separate facts. Read the GitHub author/repository from
GitHub and the ChatGPT account/device from the reviewed private profile and
conversation index. A PR author, browser profile name, `➡️` title, device guess,
or previous run does not prove the ChatGPT account. Never put login emails,
conversation URLs/titles, browser profiles, tokens, or raw transcripts in Git.
If the cloud account or conversation cannot yet be verified, record `unknown`
and the exact local lookup needed; do not invent an attribution or block safe
source review. The `➡️` title is a discovery hint for related conversations,
not a requirement, identity proof, or reason to repeat accepted work. Before
reopening one, use `chatgpt-web-pro-delegation.md` and its private index to
check whether it was already processed.

`requirementLineage.origin` describes **why the requirement exists**, not which
machine executed it. Keep that field's user-need meaning. Put execution origin,
verified account locator, and handoff state in the existing packet `report.md`
and a short PR-body pointer. The `change-effectiveness-ledger.json` may keep the
opaque locator ref and accepted requirement/PR links; exact private lookup stays
in the device-private index. Do not add account fields or a parallel status to
Delivery Packet schema v2.

## Cloud-to-local handoff

Cloud work should finish everything it can actually do. If a needed local
check or repair cannot be done through an available, authorized DevSpace path,
keep the PR **open and Draft**, and record in the packet:

1. The exact PR URL, repository, base, head SHA, original need, and current
   cloud result. Point to the `REQ-*` and `VAL-*` that remain unproved.
2. The first local command or device procedure, required environment, expected
   result, and what failure means. Name the next executing owner; preserve the
   same PR for repair.
3. The observed DevSpace result: available and used, unavailable, path denied,
   transport failure, or not needed. Do not call a failed connection a failed
   product check; do not call an unrun local check passed.

The plain-language label is **“云端已做完，等本地检查；PR 仍是 Draft”**. This is a
handoff, not a request for repeated “继续” messages and not permission to mark
the PR ready. If cloud implementation itself remains, keep working on the PR;
do not mislabel it as local work merely to stop.

The local Agent reads the packet and current PR, checks that the solution still
answers the original request, completes or repairs each outstanding item on the
same PR head, then records what ran and the tested SHA. A failed check leaves
the PR Draft. Only after required proof passes does the Agent mark it ready,
merge the accepted head, and verify that the merge reached current `main`.
Dependent PRs remain Draft and merge in parent-first order.

## Merge, cleanup, and release are different results

| Item | After a verified merge |
| --- | --- |
| PR page, comments, packet, and merge commit | Keep as durable history. Do not close, delete, or recreate a merged PR to make the list look clean. |
| Source branch | Normally delete after the accepted head is on remote `main`, no open PR depends on the branch, and no active worktree/task owns it. Preserve it while any of those facts is unresolved. Check the exact head before deletion and read back after. |
| Temporary local branch/worktree | Remove only when clean, no longer used, and its unique work is safely represented on `main` or intentionally retained elsewhere. Never remove another task's or an unknown worktree. |
| Host task PR attachment | Detach or refresh a merged or closed PR shown on the host's task or session view (for example a desktop app's PR pane) when the host offers that operation, then read the view back. A stale attachment makes the user think the PR is still open. |
| Next version | Include the merged change, plus accepted direct-main local commits, in the next release under `shared-source-safety.md` and `rules/update-convention.md`. A merge alone does not prove a tag, installed runtime, or device rollout. |

An open Draft is unfinished, even if cloud work is done. A ready PR is awaiting
merge. A merged PR is complete as a PR even if branch cleanup or release is
pending. Closing without merging is an exception: record why the requirement
was abandoned or identify the replacement merged PR. Branch deletion never
deletes the PR record or its discussion.

## Routine inventory and durable records

For a PR review or release, list live GitHub open PRs (including Draft), recent
merged/closed PRs since the last recorded checkpoint, and remote non-default
branches. Compare by **PR number and exact head** with the latest relevant
checkpoint in `registry/devrules-pr-branch-ledger.json`; also inspect newly
noticed `➡️` conversations through the private index. A missing PR number may
never have been assigned. A missing branch may have been deleted after merge.
Neither absence proves that a requirement was accepted or lost.

For authorized local branch/worktree disposition, use `devrules repo carry-over`
with exact observed revisions. Record `retain`, `candidate`, or a verified
`released` decision in that existing Git-private store; a candidate is not
accepted or guaranteed inclusion. Finish available review, validation, and
local integration preparation before ending the task. A retained Draft or an
unrelated active worktree does not authorize taking over its implementation.

For each new or changed PR, retain one decision in the existing packet and
append a dated ledger checkpoint when the devrules PR/branch maintenance ledger
is in scope: origin locator or `unknown`, current PR state, remaining local
work, merge SHA or replacement PR, branch cleanup decision, and next release
inclusion. Preserve historical rows. For other repositories, use their own
existing PR/task record; do not copy the devrules-only ledger into every repo.
The shared `change-effectiveness-ledger.json` tracks retained ChatGPT-origin
needs and PR implementation links; the private locator index prevents the same
conversation from being processed twice. GitHub remains the live authority.

Before reporting completion, say separately: **PR merged? Branch cleaned?
Included in a published version? Installed on this device?** Report only the
answers actually observed. Technical SHAs and commands stay in the packet or
ledger; the user report stays short and in ordinary language.
