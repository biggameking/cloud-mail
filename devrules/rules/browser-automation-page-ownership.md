---
description: Shared safety rules for in-app and Chrome browser page ownership, concurrent-worker isolation, tab-group restraint, and cleanup.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: devrules
side_effects: none
maturity: validated
evidence_basis: scripts/repeatable-task-automation-selftest.mjs
review_after: 2026-12-19
escape_condition: No browser target is controlled or cleaned up; unrelated work continues.
escape_scope: rule-applicability
---

# Browser Automation Page Ownership

Use this rule whenever an Agent controls the Codex or ChatGPT Desktop in-app
browser or the user's interactive Chrome session through the direct ChatGPT
route or an allowed fallback.
Apply `browser-execution-lane.md` first; page ownership does not authorize
skipping the applicable lane gate. This rule applies to tabs, windows, page
targets, and tab groups created or reused by browser automation. Disposable
headless contexts may close completely, but must still isolate concurrent
workers while they are active.

The goal is not a permanently empty browser. The goal is an explicit ownership
boundary: active workers do not fight over one page, obsolete automation pages
do not accumulate, and user-owned browser state is not mistaken for cleanup
material.

## Ownership Model

- A **user-owned page** existed before the current task, was opened manually,
  or cannot be proven to have been created by the current automation. It stays
  user-owned unless the user explicitly transfers cleanup ownership. Selecting
  it for requested interaction does not grant permission to close, move, or
  regroup it.
- An **automation-owned page** has an exact browser/session binding plus a
  window, tab, or page-target identifier recorded by the current task when it
  was created or explicitly handed over with cleanup authority. URL and title
  alone do not prove ownership because either may change during navigation.
- A **primary page** is one active worker's long-lived target. An **auxiliary
  page** is a temporary popup, OAuth page, comparison page, download surface,
  or other flow-required target.
- A **handoff page** is the one useful page intentionally left visible after all
  workers finish.

## Required Invariants

1. Before opening, reusing, closing, moving, or grouping pages, inventory the
   controllable windows and page targets and distinguish the pre-existing set
   from pages created by the current task.
2. Assign each active automation worker its own primary page target. Two workers
   must not concurrently navigate, click, type, reload, close, or otherwise
   control the same page.
3. If a target is already owned by another active worker, allocate a distinct
   tab, window, or isolated browser context. If no safe target is available,
   wait or report the contention; do not steal the page or repeatedly take
   foreground focus from the other worker.
4. One page per worker prevents page and focus collisions, but separate tabs do
   not isolate cookies, local storage, downloads, or server-side account state.
   Use separate contexts/profiles or serialize the work when those shared
   surfaces can conflict. Foreground-only control may require separate windows
   even when separate tabs exist.
5. Keep one primary page per worker by default. Open an auxiliary page only
   when the product flow requires it, attach it to the owning worker, and close
   it as soon as its last required step completes.
6. Treat a page as unused from task state, not elapsed time: it has no active
   owner, no planned next step, and no handoff value. Age, background position,
   a duplicate-looking title, or a familiar URL is not sufficient evidence for
   closure.
7. In external Chrome, do not create tab groups merely to separate transient
   automation workers. Do not move, rename, ungroup, close, or bulk-clean a
   user-owned or unknown group. Create a group only when the user explicitly
   requests it or it has durable organizational value beyond the current
   automation.
8. Never use global cleanup shortcuts such as Close All Tabs, Close Other
   Windows, or Close Group unless every affected target is proven owned by the
   current task and the user explicitly requested that exact scope.

## Finalization

Finalize pages only after every concurrent worker has completed or explicitly
handed off its target:

1. Close each worker's automation-owned auxiliary, duplicate, failed, and
   obsolete pages by exact identifier.
2. Leave user-owned, unknown, and still-active pages unchanged. If ownership is
   uncertain, preserve the page and report it instead of guessing.
3. For a persistent in-app or external Chrome automation lane, converge the
   task-owned set to one useful handoff page and return focus to it. This
   one-page target applies only to pages created by the task; it never
   authorizes reducing the user's whole browser session to one tab.
4. For an isolated disposable context with no requested handoff, close the
   context instead of preserving a blank page. Preserve more than one task page
   only when the user explicitly asks for multiple results or the unfinished
   flow still requires them.
5. As the final browser action, re-list the relevant window/page targets and
   verify that no active workers share a target, no automation-owned obsolete
   pages remain, and the intended handoff page is still controllable.

Use `workflows/browser-automation-fix.md` for generic browser failures and
`workflows/codex-browser-automation-fix.md` for Codex.app route or helper
failures. A stale route may justify obtaining a fresh owned page; it does not
justify closing unrelated pages.
