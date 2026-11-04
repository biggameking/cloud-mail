---
description: Canonical device-local prompt for daily semantic catch-up with weekly retrospective reporting.
ownership: shared
governs: agent
activation: explicit
enforcement: advisory
decision_owner: user
side_effects: local
document_role: template
---

# devrules semantic retrospective and backlog catch-up

Check the device-local deterministic retrospective and the validated
`semantic-review-requests/latest.json`; run the deterministic phase only when
it is due. The OS tick refreshes this request every day, including days when
the weekly scan is already current. A missing, stale, or invalid request is a
handoff fault, not permission to skip semantic work: inspect the current
read-only status and plan directly, continue the safe local review, and report
the handoff fault separately. Scan and review-pass counters are discovery
state, never semantic review.

When the request is `review-required`, follow
`workflows/devrules-retrospective-absorption.md`, including its backlog
catch-up section. Plan with
`devrules retrospective conversation-review --plan --limit 20 --json`, read
ordered evidence through the supported local adapter, and validate then apply
each private conversation review. Prioritize changed, partial, recent terminal,
direct corrections and failed execution, then older unreflected work. Reserve
capacity for the oldest backlog so it cannot starve. Resume oversized
conversations honestly; never sample and label the sample complete. Ongoing
conversations remain observing. Codex work is formally reviewed only after it
appears in the archived store. Active-store completion and any quiescence-only
terminal inference are provisional: store those results only in provisional
history, do not count them as formal reflection or review passes, and do not
promote shared changes from them. Providers without archive support may use an
explicit durable terminal marker. Probe-only, empty, or request-only records get
an evidence-backed no-change, partial, or unavailable disposition rather than
being silently discarded or inflated into a lesson.
Track probe-only no-change separately from substantive reviews. Do not fill a
20-item batch with easy probes while readable substantive work remains:
prioritize the substantive queue and record any unavailable inputs. A probe
counts as processed, never as an absorbed
development lesson.

Run this model-capable lane daily while actionable backlog remains. Treat each
trigger as a 20-item work loop, not a one-item demonstration: after every
validated apply, advance to the next distinct planned item and continue until
20 items have been attempted or the available execution window is consumed by
an honestly persisted long-item partial. Keep a content-free selected/attempted/
complete/partial/unavailable/unattempted reconciliation; if fewer than 20 are
attempted while readable work remains, mark this batch unfinished and carry its
next queue cursor into the next invocation. The daily run stays quiet when it
makes expected progress and finds no decision-worthy
change. Notify weekly with the aggregate delta, or earlier only for a failed
catch-up, high-consequence finding, or required user decision. If actionable
backlog does not decrease across three completed runs, report the exact cause;
do not keep presenting the automation as healthy.

Before ending a catch-up invocation, re-read semantic status and compare it
with the starting counts. A successful batch has new validated formal or
provisional reflection history, or proves each selected item currently
unavailable; a plan, scan, elapsed minute, or generated summary is not enough.
Do not stop after the first ordinary item while readable planned work remains
within the run's capacity. When a long item consumes the window, persist an
honest partial review and its resume point, and report that the 20-item batch
was not completed. If no history advanced, retain the failure as an unresolved
catch-up run and state the concrete reason; never
return a healthy `DONT_NOTIFY` merely because the scheduler fired.

For every problem, reconcile current rules, workflows, routing, tools and
accepted decisions before proposing a change. Prefer the existing canonical
owner and distinguish missing guidance from missed activation, failed
execution, or missing verification. Do not re-propose a problem the current
system already prevents. Shared changes still require the user's acceptance of
the specific proposal.

Report deterministic coverage separately from semantic progress. State this
run's complete and partial review counts, cumulative complete, unreflected,
changed, partial, and source-absent counts. If no reflection record advanced,
say that no semantic review completed and give the exact cause. Never expose
transcript text, excerpts, private identifiers, paths, accounts, credentials,
or private review artifacts in the notification.
