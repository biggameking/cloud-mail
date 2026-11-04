---
description: Generated leaf card for the browser-automation routing domain, one line per leaf with id, when and primary target.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---

# browser-automation leaf card (generated)

Generated from `routing/domains/browser-automation.json` by `node scripts/routing-catalog.mjs compile --apply`; do not edit by hand.
In-app browser execution, exact-session Chrome exceptions, and browser-route repair.
Choose every leaf whose line fits the current request, or none. Record the choice with
`devrules routing query --repo <repo> --prompt "<task>" --select <leaf-id> --json`;
the selected leaves keep their normal dependencies and obligations.

- codex-browser-automation-health: A Codex or ChatGPT Desktop task needs browser-backed navigation, login, testing, interaction, page… → workflows/codex-browser-execution.md
- chatgpt-web-pro-delegation: The user explicitly asks the Agent to send, delegate, hand off, submit, ask, or use a task through… → workflows/chatgpt-web-pro-delegation.md
