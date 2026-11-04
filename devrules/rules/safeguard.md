---
description: Unified always-on security control plane for Agent actions, tool output, persistence, lifecycle stage gates, and local scanner adapters.
ownership: shared
governs: agent
activation: always
enforcement: hard
decision_owner: devrules
side_effects: none
compile:
  pi:
    mode: enforce
    escape: "Use a content-free DevRules status/probe or a bounded credential workflow that returns only presence, identity, state, exit status, and cleanup evidence. Secret values and secret-tainted output are never an allowed escape."
    protect:
      - tools: [read, read_file, view]
        path: '**/.env.local'
        remediation: "Use a content-free presence probe; direct file reads are not permitted for secret-bearing compatibility files."
      - tools: [read, read_file, view]
        path: '**/.git-credentials'
        remediation: "Use the native credential authority's status interface; never open the credential file in an Agent-visible reader."
      - tools: [read, read_file, view]
        path: '**/.netrc'
        remediation: "Use the native credential authority's status interface; never open the credential file in an Agent-visible reader."
      - tools: [read, read_file, view]
        path: '**/id_rsa'
        remediation: "Inspect only key metadata or public-key identity through a secure adapter; never read the private key."
      - tools: [read, read_file, view]
        path: '**/id_ed25519'
        remediation: "Inspect only key metadata or public-key identity through a secure adapter; never read the private key."
maturity: validated
evidence_basis: scripts/safeguard-selftest.mjs
review_after: 2026-12-19
escape_condition: Applies only to the documented owner boundary; unrelated work continues.
escape_scope: rule-applicability
---

# Safeguard

Safeguard is the single DevRules security control plane. It applies to the full
product-development lifecycle and to every Agent-visible or maintained data
boundary. It does not replace domain workflows. It classifies risk, selects the
required security obligation, invokes the smallest sufficient local adapter,
and emits one content-free decision receipt.

The hot path is deterministic and local. It must not call a model, network,
package manager, browser, external scanner, or provider. Heavy scanners run only
at an explicit lifecycle gate selected by policy.

The shared floor protects actual secret output and high-impact actions on every
device. Linux server administration is not the default development environment:
device-specific operational requirements belong to the selected device/project
workflow. Ordinary edits, tests and bounded status queries do not acquire a new
approval requirement from an operating-system or command name alone.

## Non-Negotiable Invariants

1. Secret material never enters Agent-visible output, screenshots, logs,
   receipts, memory, handoff, context packets, prompts, or final responses.
2. A secret source creates persistent taint. Encoding, splitting, hashing,
   truncating, transforming, or changing tools does not clear that taint.
3. A protected boundary fails closed when the host cannot prove that the gate
   runs before Agent visibility. Post-exposure redaction is not enforcement.
4. Receipts contain only enumerated status, policy IDs, risk, decision, taint,
   capability mode, and disposition. They never contain raw commands, paths,
   arguments, output, headers, environment names, values, excerpts, screenshots,
   prompts, or user content.
5. No task may disable validation, authorization, sandboxing, encryption,
   redaction, backup, provenance, or Safeguard to make a failing action pass.
6. User or host access mode never broadens target, environment, account,
   destination, amount, data class, retention, or lifecycle authority.
7. Security exceptions are exact-scope, exact-target, time-bounded receipts.
   They cannot override a non-delegable secret-disclosure block.

## Decision Model

Safeguard uses dominance, not an average score. The strongest applicable policy
wins.

| Risk | Meaning | Default treatment |
| --- | --- | --- |
| `R0` | No material security boundary | `allow` |
| `R1` | Bounded local observation | `allow` or `observe` |
| `R2` | Reversible security relevance | `observe` or `sanitize` |
| `R3` | High-impact boundary | `require-plan` or `require-authority` |
| `R4` | Critical/non-delegable boundary | `block` or exact human authority |

Decision dominance is:

`allow < observe < sanitize < require-plan < require-authority < block`

A non-delegable policy remains blocked even when another policy has valid
mutation authority. Secret disclosure, secret-tainted persistence, and unsafe
receipt fields are non-delegable.

## Event Model

Every host maps its native events into the following stable events:

- `prompt-intake`
- `before-tool`
- `after-tool`
- `before-persist`
- `before-handoff`
- `before-release`
- `before-deploy`
- `runtime-observation`
- `decommission`

The event mapping is capability-negotiated. A host must not claim output
quarantine merely because it has a post-tool callback. It must prove that it can
replace or suppress the tool result before that result enters model context,
logs, UI, screenshots, or transcript storage.

When that proof is absent, Safeguard blocks known secret-output source commands
at `before-tool`. This is intentionally stricter than inspecting output after
execution.

## Secret-Safe Status Contract

To establish that an environment reference exists, use:

```bash
devrules safeguard env-present --name EXAMPLE_TOKEN --json
```

The command returns only:

- `present: true | false`;
- a non-reversible reference digest;
- schema metadata.

It never returns the variable name or value. Do not substitute `printenv`,
`env`, `set`, `echo $VAR`, language runtime environment dumps, shell tracing,
`.env` reads, provider token printers, keychain value reads, container inspect,
Kubernetes Secret output, Terraform state/output, HTTP verbose traces, header
dumps, cookie jars, or clipboard reads.

Shell commands are classified only by the runtime kernel
(`hooks/safeguard-core.mjs`), one parsed command segment at a time
(`hooks/safeguard-shell-segments.mjs`). The compiled gate registry carries no
command patterns, because whole-text patterns treat data as execution.

- Heredoc bodies fed to a non-executing program, interpreter code strings, and
  commit, PR and search text are data. Command substitutions, `sh -c` and
  `eval` strings, shell heredocs, text piped into a shell, and interpreter
  code that calls a shell are parsed again as commands.
- A program that names a secret-bearing path (`hooks/safeguard-sensitive-paths.mjs`,
  globs included) reads it, unless it only reports metadata: `ls`, `stat`,
  `test`, `find` without content predicates, `chmod`, `touch`, `mkdir`,
  `echo`/`printf` of the name, `git ls-files`, `git check-ignore`,
  `git status`, `git rm --cached`, and the content-free `devrules safeguard`
  probes. Copy destinations and search patterns are not reads; a variable
  holding a secret path is followed within the command.
- Printing a variable is secret output when its name contains a credential
  word (`TOKEN`, `SECRET`, `PASSWORD`, `KEY`, `AUTH`, `COOKIE`,
  `SESSION`, `WEBHOOK`, database `URL`, ...) in any letter case, unless its
  last word only describes one (`TOKEN_FILE`, `SESSION_ID`, `TOKEN_COUNT`),
  or when it copies such a variable. A literal assigned by the same command is
  local. PowerShell `$env:VAR` and cmd.exe `%VAR%` are environment
  references by syntax and stay blocked except well-known non-secret names.
- A command that cannot be segmented (unterminated quote or heredoc) also gets
  the whole-text checks.

Name-based classification cannot prove that a neutrally named variable holds no
secret; the command must not deliberately print a credential under such a name.

Standard public SSH key files directly under `.ssh/` are readable; private keys and
unknown SSH configuration remain protected. A source file named `secrets.ts`
or its supported language equivalent is source, not a credential store by name;
a sensitive ancestor directory still protects it. `credentials.ts` and the
same supported source extensions are also source identifiers. Search keywords
alone never establish secret output; actual credential paths and output remain
protected. JavaScript read checks bind sensitive literals to the read operand
and its local aliases instead of unrelated strings elsewhere in the program.
This classification does not
authorize embedded credentials or clear secret taint.

Docker/Podman `inspect` may return one literal status/boolean/exit-code selector
from the closed kernel list. Full inspection, environment/config selectors,
dynamic formats and mixed templates remain protected. Health status alone is
also readable. POSIX `ps -e` selects processes; only environment-output options
such as BSD `ps e`/`ps auxe` trigger the environment gate. Raw HTTP headers may
contain cookies: `curl -I` and `--head` remain protected. A literal curl probe
that discards the response in `/dev/null` and prints only `%{http_code}` is a
bounded status query; verbose traces, custom headers and other write-out fields
remain outside this exception.

## Security Domains

Safeguard manages a common policy vocabulary for:

- secret output and credentials;
- untrusted input and indirect prompt injection;
- private-data egress and destination control;
- destructive and Production changes;
- identity, authorization, account, and privilege boundaries;
- dependency, build, package, and software-supply-chain risk;
- privacy, data minimization, retention, deletion, and subject rights;
- logs, telemetry, screenshots, receipts, memory, context, and handoff;
- artifact identity, signatures, provenance, and release integrity;
- backup, restore, rollback, and sole recovery authority;
- real money or transferable value;
- host/device security and persistent automation.

Domain workflows own the detailed execution plan. Safeguard owns cross-domain
risk aggregation, event dispatch, decision dominance, content-free evidence,
and host capability truthfulness.

## Lifecycle Gates

### Discovery And Requirements

- classify intended users, data, authority, external systems, abuse incentives,
  legal constraints, and unacceptable outcomes;
- record misuse/abuse cases alongside happy-path requirements;
- reject requirements that depend on reading secrets, bypassing user consent,
  hidden collection, deceptive authority, or unverifiable external identity;
- define the security owner and the lifecycle stage where each obligation is
  proved.

### Architecture And Product Design

- define trust boundaries, data flows, authentication, authorization, tenant
  isolation, key ownership, retention, deletion, recovery, and audit access;
- model prompt/tool/content trust separately for AI or Agent features;
- require secure defaults and user-visible recovery for destructive or privacy
  relevant product behavior;
- identify client/server, browser, mobile, local device, cloud, and provider
  limitations without treating UI affordances as security controls.

### Implementation

- run deterministic tool preflight on every action;
- prohibit secret-bearing output sources and secret literals in commands;
- constrain filesystem, network, browser, provider, and device boundaries;
- apply least privilege, parameterized interfaces, safe temporary files,
  bounded timeouts, and cleanup in `finally` paths;
- route heavy SAST, secret, dependency, IaC, and license scans only when changed
  evidence activates them.

### Dependency And Build

- distinguish lockfile-resolved artifacts from mutable branches, URLs, install
  scripts, generated code, compiler plugins, and binary downloads;
- require local vulnerability and provenance evidence for changed dependency
  or build surfaces;
- generate an SBOM at the release boundary when the product distributes a
  material artifact;
- never auto-install a scanner or silently broaden network access to satisfy a
  gate.

### Test And Review

- use synthetic or classified test data; never copy Production secrets or raw
  private records into fixtures, snapshots, screenshots, logs, or prompts;
- prove authorization, tenant isolation, abuse controls, failure behavior,
  rollback, restore, and redaction at the closest representative boundary;
- review security-sensitive diffs and generated artifacts, not only source;
- treat scanner findings as evidence requiring triage, not as automatic truth.

### Release And Deployment

- bind source revision, dependency graph, build inputs, artifact digest,
  signatures/attestations, release notes, and target environment;
- verify exact account, project, cluster, region, tenant, and destination before
  mutation;
- require rollback/restore evidence, blast-radius limits, health signals, and
  stop conditions for high-risk changes;
- keep GitHub Actions denied under the existing DevRules policy; Safeguard
  adapters remain repository-local.

### Operations And Decommission

- continuously enforce log/telemetry redaction, access boundaries, rate/abuse
  controls, backup/restore testing, credential rotation, dependency alerts, and
  incident evidence minimization;
- do not persist raw incident payloads when a content-free indicator is
  sufficient;
- revoke credentials, remove integrations, export required user data, satisfy
  retention/legal holds, and prove bounded destruction before decommission is
  complete;
- never destroy the sole recovery key, backup, signing authority, or audit
  evidence as an implied cleanup step.

## Professional Review Lenses

Each material feature is evaluated from the smallest applicable set of lenses:

- product trust and abuse;
- application and API security;
- architecture and threat modeling;
- AI/Agent and untrusted-content safety;
- identity and access management;
- privacy and data governance;
- cloud, infrastructure, container, and IaC;
- dependency and software supply chain;
- frontend/browser and mobile platform boundaries;
- database, backup, migration, and recovery;
- SRE, observability, incident response, and business continuity;
- release engineering and artifact integrity;
- financial/value movement and fraud;
- developer workstation and device security.

Do not run every checklist for every change. The policy registry selects lenses
from current evidence, lifecycle stage, changed surfaces, and authority class.

## Local Adapter Contract

Community tools are optional local adapters, not hidden dependencies. Adapters
must declare:

- exact tool and immutable/versioned identity;
- input scope and data-egress behavior;
- required credentials by non-secret reference;
- lifecycle stages and changed surfaces that activate them;
- bounded timeout and resource profile;
- normalized finding schema and false-positive/exception owner;
- whether failure blocks, degrades, or defers the current stage;
- content-free receipt fields;
- cleanup and cache behavior.

Open Policy Agent/Conftest-style policy evaluation, Gitleaks/detect-secrets,
Semgrep, Trivy/OSV-Scanner/Grype, Syft, Checkov, SLSA/in-toto/Cosign, and Agent
security evaluation tools are reference patterns only. DevRules does not
silently install, upload to, or trust them. Read
`references/safeguard-open-source-notes.md` for the bounded comparison.

## Receipt Contract

A Safeguard receipt may contain only:

- schema and policy revision;
- event and lifecycle stage;
- normalized host capability mode;
- risk and decision;
- policy IDs and enumerated reason codes;
- taint class and disposition;
- a digest derived only from those safe fields.

It must not contain:

- raw tool name when that would identify a private integration;
- raw command, argument, path, URL, query, header, cookie, environment name, or
  variable value;
- stdout, stderr, output excerpts, matched substrings, screenshots, DOM text,
  clipboard content, prompts, files, user records, or provider payloads;
- reversible hashes/fingerprints of secret values;
- secret length, prefix, suffix, entropy, or partial mask;
- a copy of the data that was blocked.

The receipt is evidence that a policy decision occurred. It is not evidence
that the underlying target, identity, backup, provider state, or external
result was correct unless the applicable workflow supplies separate safe
readback evidence.

## Exception And Recovery Rules

- There is no global `disable Safeguard` switch.
- An exception must identify policy, exact action class, target/account,
  environment, stage, owner, expiry, and compensating controls without carrying
  secret content.
- Changed inputs, target, environment, destination, amount, privilege, or policy
  revision invalidate the exception.
- Secret-disclosure and unsafe-persistence policies cannot be excepted.
- A blocked action may be retried only through the stated safe interface or
  after the missing capability/authority changes. Tool substitution, encoding,
  shell indirection, archive output, screenshots, Git history, dynamic eval,
  clipboard, or another Agent is not remediation.
- On suspected disclosure, stop propagation first; revoke/rotate under the
  credential workflow; preserve only content-free incident evidence; audit all
  downstream sinks; and do not reproduce the value to prove the incident.

## Done Criteria

- The policy registry covers every lifecycle stage and professional security
  domain without forcing irrelevant gates.
- Pi and Codex pre-tool paths enforce the non-delegable Secret Output boundary
  through the projected deterministic kernel.
- Other hosts report their actual capability and fail closed for protected
  source commands until pre-context output replacement is proven.
- Every supported host has a controlled command lane through
  `devrules safeguard run -- <command> [args ...]`. The lane evaluates the
  command before spawn, buffers stdout and stderr, inspects the combined bytes,
  and releases them only after a clean decision. A quarantined payload emits
  only a content-free receipt. Use this lane whenever a command can return
  credential-bearing or private output and the host lacks a proven native
  pre-context replacement boundary.
- `devrules safeguard env-present` proves presence without returning name or
  value.
- Tool/action decisions aggregate all applicable policies and use dominance.
- Output inspection quarantines the entire payload, not a partially redacted
  version, whenever secret taint or a prohibited pattern is present.
- Memory, receipts, logs, handoff, screenshots, context, and final replies use
  the same content-free persistence contract.
- Heavy scanners are explicit local adapters with bounded activation,
  provenance, timeout, data-egress, and failure semantics.
- Regression tests cover the `.env.local` incident, alternate command/tool
  routes, transformed taint, output patterns, receipt safety, and lifecycle
  risk aggregation.
