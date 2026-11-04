---
description: Portable report projection of the existing active Phase Goal Card for bounded cloud runs.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
---

# Cloud Phase Report

Keep this section in the existing research artifact or Delivery Packet `report.md`.
It projects the current workflow session and Phase Goal Card; it is not another
mutable task registry. Persist it where the next run can actually read it.

## User-facing report

At every cloud-development result/status boundary, answer these four facts in
the user's language. These are required facts, not four mandatory headings.
Group them into a few short paragraphs; add a problem or user action only when
it changes the result. Do not dump the technical record below into chat.

```text
本轮做了什么：<actual new change and actual checks; distinguish historical work>
GitHub：<已提交/部分提交/未提交/本轮无新增提交>；<owner/repo + verified PR link + latest submitted short SHA + Draft/merged state>
下一步：<one concrete action, executing Agent/environment, repository-owned entry; or none within this completed scope>
收尾：<云端未收尾 + missing work / 云端已收尾，交本地 + unverified remainder / 本次约定范围全部完成 + evidence>
```

Never infer GitHub delivery from a local file, write acknowledgment or previous
report. Link the actual independently read-back PR; branch-only preservation
must be labeled PR missing, not completed delivery. If only part was pushed,
name what remains unsaved. A ZIP is supplementary, not the primary cloud handoff.
An in-flight update may state “尚未提交，正在验证”; the final result cannot leave
required deliverables only in session storage. Reports with no new commit must
say what was rechecked or why the scope is unchanged, not recycle earlier work.

For local handoff, say explicitly that cloud work is closed but the overall
product/native acceptance remains pending. “Draft” alone does not explain
whether the cloud Agent has finished. Keep the original phase/acceptance state
truthful; this report projection does not add a manifest-v2 status or field.
Use the workflow's **Cloud closeout decision** before choosing a phrase.

## Technical record in the existing artifact

The sections below remain in the existing report/Phase Goal Card, not a new
mutable registry. Required source and next-step instructions must be committed
and read back before cloud closeout. Do not store secrets, raw private history
or irrelevant device paths in shared artifacts.

## Current phase

- Initiative / objective / latest user constraint revision:
- Canonical state reference / snapshot revision:
- Phase ID / outcome / criterion IDs:
- Authorized scope / protected invariants / starting source revision:
- Status: incomplete | complete | awaiting-user-presence | awaiting-external-change
- Criteria passed and fresh evidence references:
- Remaining criteria / counterevidence / exact unblock condition:
- Artifacts and content or commit identities:
- Code delivery: not involved | branch-only | verified Draft PR | accepted PR
- Actual repository / PR URL / base and head refs and SHAs / tested SHA:
- Deferred validation and the claim or action it protects:

## Continuation

- Current slice first action, if incomplete:
- Next phase ID / outcome / required inputs / acceptance, if complete:
- Exactly one selected next action, or none with a stop reason:
- Scope of that action and current authorization reference:
- Scheduling: manual | configured-unobserved | observed | awaiting-user-presence
- Actual schedule/run identity and latest observation, if available:
- Required user action: none | one concrete item
- Cloud closeout assessment: original request rechecked; available cloud work complete or exact remainder:
- GitHub persistence: complete | partial | not submitted | unchanged; actual unsaved required paths, if any:
- Local handoff entry / next executing Agent / first action / expected evidence / repair and rollback owner:
- Observed missing capability and explicit resumption condition, if handing off:

An incomplete phase resumes its current slice; the next-phase plan is not an
instruction to skip criteria. A complete research phase ends at its research
outcome unless implementation is already authorized. Completion, pause and new
user constraints invalidate the old continuation. On recovery, read the newest
user direction and canonical state, verify artifact/PR revisions and choose only
the selected action after reconciliation. Missing or conflicting state means
reconcile first, never infer a successful PR or repeat an uncertain write.

After a workflow/rule repair, return to the original user task and recheck its
requirements against its own repository and evidence. Do not substitute the
repair PR for the original task. If only unavailable local work remains, record
that disposition and close this cloud run; do not invent another cloud phase.
