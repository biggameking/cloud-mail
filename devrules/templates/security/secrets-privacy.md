---
title: Secrets And Privacy
description: Pattern for secret storage, private content handling, logging redaction, retention, and data minimization.
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
applies_to:
  - AI provider keys
  - payment secrets
  - OAuth tokens
  - local credentials
  - private user content
use_when:
  - A feature handles secrets, tokens, private data, prompts, files, or logs.
do_not_use_when:
  - The feature is purely public content with no sensitive data.
outputs:
  - secret inventory
  - redaction policy
  - retention policy
  - privacy checklist
case_sources:
  - reusable mechanisms abstracted from project-local evidence retained outside the managed template payload
related_workflows:
  - devrules/workflows/developer-service-api-credential-automation.md
  - devrules/workflows/release.md
last_reviewed: 2026-06-11
---

# Secrets And Privacy

Security design starts with an inventory.

## Secret Inventory

List:

- provider API keys
- OAuth tokens
- session cookies
- payment secrets
- webhook signing secrets
- local encryption keys
- user BYOK keys
- signing keys
- signing-keychain passwords

For each secret define storage, access boundary, rotation, logging policy, and deletion path.

## Developer Automation Credentials

For developer-service API tokens, keys, OAuth credentials, and private keys:

- keep the long-lived value in one approved encrypted secret authority;
- keep each project signing-keychain password as its own credential, separate
  from the project's Apple `.p8`; related credentials may be grouped in the
  same encrypted vault/profile but must not be stored as plaintext sibling
  files;
- distinguish provider login account, project/resource boundary, environment,
  purpose, and consumers through non-secret references;
- use controlled browser automation only for login, consent, first credential
  bootstrap, one-time download, or a verified current API gap;
- move a newly revealed value directly into the encrypted store without
  returning it through logs, screenshots, clipboard reads, or the Agent
  transcript;
- inject only the required variable into one child process or use a protected
  temporary file, then clear it;
- treat an ignored plaintext `.env.local` file as a compatibility surface, not
  the preferred durable store for a privileged management credential.

Follow
`devrules/workflows/developer-service-api-credential-automation.md` for the
secure capture/storage/activation leaf only after the existing registry,
configuration, and provider owners have selected the exact account, target,
scope, consumers, and lifecycle action.

## Private Data Handling

Private data may include:

- prompts and generated outputs
- uploaded files
- email bodies
- user documents
- analytics identifiers
- billing records
- local paths

Minimize what crosses process, network, and logging boundaries.

## Redaction Policy

Redact:

- keys and tokens
- authorization headers
- private file paths when not needed
- raw provider payloads
- full prompts or documents unless explicitly captured under policy

## Review Checklist

- Secrets never enter client bundles.
- Logs are redacted by default.
- Sensitive debug capture is permissioned and retention-limited.
- User data deletion/export rules are known.
- Provider data retention terms are considered for AI and email integrations.
