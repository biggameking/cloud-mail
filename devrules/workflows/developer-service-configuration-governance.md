---
description: Apply external-service safety gates and maintain the lightweight project service-account ledger; when explicitly selected, maintain the detailed developer-services registry.
ownership: shared
governs: external_service
activation: conditional
enforcement: gate
maturity: validated
evidence_basis: audit:devrules-agent-system-2026-07-31
review_after: 2026-10-31
escape_condition: task does not read or change an external developer service
escape_scope: rule-applicability
decision_owner: project
side_effects: external
---

# Developer Service Configuration Governance

Use this workflow only when the task reads or changes an external developer
service: for example a store portal, cloud account, payment provider, source
host, analytics service, notification provider, or deployment platform. The
mere presence of an SDK, config file, or old inventory does not authorize an
external operation.

Provider-specific workflows own provider commands and resource semantics. This
workflow owns the cross-provider safety boundary, the always-on lightweight
project service-account ledger, and the optional detailed registry profile.
Resolve host permission-mode semantics through
`../rules/agent-access-mode-authorization.md`.

This workflow is a prerequisite, not a coordinator. The router selects the
provider workflow from the user's requested outcome. Return the resolved
safety/binding result to that provider and do not invoke it from here. When
credential value capture or activation is required, the provider coordinator
may invoke `developer-service-api-credential-automation.md` as a leaf and
receive its non-secret result. Load each owner at most once per task.

## Universal Safety Contract

These gates apply whenever the Agent operates an external service, whether or
not the project uses a devrules inventory:

1. **Authorization:** distinguish read-only inspection from mutation. When the
   host reports unrestricted/full/dangerous access, the current task
   pre-authorizes its bounded non-production Development/test/sandbox writes;
   do not ask for a duplicate confirmation. Production, publication,
   destructive/irreversible, credential, billing, legal, ambiguous-target, and
   scope-expanding actions retain their explicit authority gates. In a
   constrained mode, obtain the approval required by the host and selected
   provider workflow.
2. **Exact target identity:** before a write, read back the active account,
   organization/team, provider project/app, environment, and immutable target
   identifier needed to disambiguate the destination. Do not trust a display
   name, browser tab, CLI last-link state, or cached default by itself.
3. **Secret containment:** never put secret values, private keys, credentials,
   cookies, recovery codes, authorization headers, or customer data in source,
   devrules memory, registry records, logs, screenshots, or task handoffs. Use
   an approved encrypted secret store or verified secure credential profile and
   record at most a logical reference. A plaintext ignored environment file is
   not the durable authority for a long-lived management credential.
4. **Smallest authorized change:** use the least privilege and the narrowest
   provider action that achieves the requested result. Never create a duplicate
   merely because the intended resource is difficult to locate.
5. **Authoritative readback:** after a mutation, read the provider's current
   state and compare the exact account, target, environment, and changed fields
   with the requested result before reporting success.
6. **Deletion and rotation proof:** enumerate consumers before revocation or
   deletion. For rotation, validate the replacement and switch consumers before
   revoking the old credential. A missing local reference is not proof of zero
   use.
7. **No silent authority switch:** authentication failure, quota pressure, an
   unavailable tool, or a missing credential must not trigger an automatic
   account, environment, database, repository, or data-authority switch.

These are Agent conduct rules. They do not choose a vendor, account topology,
credential-sharing strategy, CI platform, naming convention, or product data
architecture for the project.

## Lightweight Project Service-Account Ledger

Every centrally registered project that uses an external developer service
must record which non-secret login identity is used for that service. This
ledger is part of the device/project portfolio even when the project remains
in `safety-only` mode; `safety-only` means that the detailed target/resource
inventory is optional, not that the account landmark may be omitted.

The authority is `registry/project-records/*.json`, under
`project.serviceAccounts`. Each entry is unique by `provider + deviceId` and
contains:

- `accountRef` such as `supabase:jojoeyred` or `vercel:team-main`;
- `loginIdentity.email`, `username`, or `label`, with an email preferred when
  the provider login has one;
- the logical device, mapping status/source, and optional browser
  `profileRef`/`sessionRef` needed to resume the exact login lane;
- safe relative evidence references and the last verification time, never
  configuration contents.

The ledger is intentionally provider-neutral, so Supabase, Cloudflare,
Vercel, Netlify, Firebase, AWS, Google Cloud, Azure, Stripe, and another
provider selected by the project use the same shape. A project can have a
different account mapping on different devices; an Agent must not silently
reuse an ambient browser or CLI login. Use:

```bash
devrules projects service-account set --project <project> \
  --provider <provider> --account-ref <provider:alias> \
  --login-email <address> --device <device> --apply
devrules projects service-audit --strict --json
```

The audit is bounded and non-secret: it checks provider marker files,
dependency names, and non-sensitive variable names in example environment
files. Sensitive variable names are redacted in audit evidence. It does not
read `.env`, `.env.local`, `.dev.vars`, token/key values, cookies, or browser
databases, and it never derives a login email from project config.
When usage is detected without a mapping, the project is `needs-review` and
browser/provider automation must pause for an explicit account designation.

### 自动对账优先，按需确认，不要求批量补录

全局 `service-audit` 只用于发现线索和复核，不要求用户一次性提供所有
项目的登录账号。进入一个具体项目的开发任务时，Agent 必须先自动完成一次
有界对账，再决定是否需要用户参与；“项目级 `serviceAccounts` 暂时为空”
本身不是外部输入缺失，也不是立即提问的理由。

对账固定按以下顺序执行，并且只保留非敏感身份结果：

1. 读取 `devrules projects inspect --repo . --json`，解析逻辑项目、逻辑设备、
   checkout 角色和当前远端/目标；
2. 读取 `devrules projects service-account --json`、全局开发者账号目录和
   `devrules services inspect --provider <provider> --json`（若该 provider 有目录）；
3. 调用当前 provider 的只读身份/目标回读，例如 GitHub 仓库发布预检、Apple
   signing-registry 校验或对应 provider 的等价 identity readback；不读取或输出
   token、cookie、密钥或 secret-bearing 环境值；
4. 仅当同一逻辑项目 + provider + 逻辑设备存在唯一候选，并且 provider 回读与
   账号/远端身份完全一致时，自动运行 `projects service-account set --apply`，
   `source=provider-readback` 或 `browser-readback`，然后继续原任务；不得从全局
   账号目录单独推断项目归属，也不得从 ambient 浏览器/CLI 默认账号猜测；
5. 若没有唯一候选、回读不可用、记录冲突或身份无法匹配，才将受影响 provider
   记录为 `needs-review`/`unobserved`，写入去重的维护队列。普通产品任务继续进行，
   不得在任务正文中反复追问；确实触及受保护 provider 操作时，才向用户询问一次
   当前 provider 所需的非敏感身份或明确决策。

在对账完成前，只暂停该服务的登录、Dashboard/CLI 自动化和远程写操作；不阻止
与该服务无关的普通本地代码工作。对账成功后的映射必须写回全局项目台账，避免
子任务、worktree 或后续会话把同一已验证身份重新当成“缺失输入”。

### 子任务必须重新读台账，但不能把已登记当成未登记

子任务、分叉任务和临时 worktree 不继承源对话的记忆，因此进入后必须重读
当前全局项目表和账号台账，再按 `逻辑项目 + provider + 逻辑设备` 对齐：

```bash
devrules projects inspect --repo . --json
devrules projects service-account --json
```

worktree 路径、目录名或当前 CLI/浏览器会话不是项目身份，也不能推翻已经
登记的 `project.serviceAccounts`。如果当前台账存在同一项目、同一设备、同一
provider 的可用映射，Agent 必须继续工作，不能因为新子任务显示
`project-unregistered`、`location-unclaimed` 或当前页面未登录就再次询问用户。
只有确实缺少当前 provider 映射、台账记录明确为 `needs-review`，或新鲜证据
与台账冲突时，才暂停受影响的 provider 工作；冲突要报告具体的项目、设备和
provider 边界，不得创建重复项目、猜账号或要求用户重复提供已记录的信息。

## Governance Modes

### `safety-only` (default)

Apply the universal safety contract and the selected provider's own workflow.
No detailed devrules Markdown or JSON service inventory is required. The
lightweight `project.serviceAccounts` ledger remains required for every
detected external provider. Respect an existing project system such as
infrastructure-as-code, a platform catalog, a password manager, or repository
documentation for detailed resource facts instead of duplicating it.

The shared template declares this default as:

```json
{
  "developerServices": {
    "mode": "safety-only",
    "managedProviders": []
  }
}
```

Absence of this block also means `safety-only`.

A provider-specific workflow may require a managed binding for its own remote
mutation safety. The project then selects `managed-registry` and lists only
that provider in `developerServices.managedProviders`; this does not change the
shared template default or activate adapters for unrelated providers. Apple
Developer/App Store Connect API automation requires this because account-level
keys can span apps while project-level operations must resolve exact Bundle ID
and App Store Connect resource IDs. Authenticated Supabase and Cloudflare
project automation also requires a provider-scoped managed binding because
their credentials and dashboard sessions can span multiple accounts, projects,
deployables, and data authorities.

### `managed-registry` (explicit profile)

Use the devrules registry only when at least one of these is true:

- project configuration sets `developerServices.mode` to `managed-registry`;
- the repository already designates its developer-services inventory as an
  authority and the task is to maintain it;
- the user explicitly asks to create or adopt the managed registry.
- a selected provider workflow explicitly requires a managed binding for remote
  automation, including Apple Developer/App Store Connect and authenticated
  Supabase or Cloudflare project operations.

The project selects the providers covered by this profile through
`developerServices.managedProviders`, repository instructions, or the actual
bindings already recorded. An empty provider list does not activate every
provider adapter.

When selected, the managed surfaces are:

- `registry/project-records/*.json` for the lightweight project/device/login
  ledger described above;
- `devrules/memory/developer-services-inventory.json` for non-secret,
  machine-readable bindings and target-selection preflight;
- `devrules/memory/developer-services-inventory.md` for rationale, lifecycle,
  drift, and verification notes;
- `devrules/registry/developer-account-records/*.json` only when the workspace
  intentionally maintains shared non-secret account records.

Start from the templates under `devrules/templates/ops/`. Provider dashboards
remain authoritative for live state, and the selected secret manager remains
authoritative for credential values. The registry is not a reason to copy the
same identifiers into unrelated documents.

## Managed Registry Contract

This section applies only in `managed-registry` mode.

For each binding that the project chooses to manage, record only the fields
needed to prevent target confusion and make lifecycle decisions reviewable:

- provider and logical account reference;
- immutable target identity or a non-secret source reference;
- environment, role, status, and consumers;
- data authority when the target stores application data;
- automation identity and expected provider readback;
- logical secret-storage references, never values;
- last verification, rotation/revocation owner, and unresolved drift.

The detailed Markdown sections and JSON schemas are available for projects that
benefit from them; unused sections may be marked `N/A` or removed. A project is
not non-compliant merely because it does not need a product map, entitlement
map, multi-binding group, or workspace catalog. A detected provider login
mapping is different: it belongs in the project portfolio even when no
detailed resource inventory is needed.

## Missing Or Unresolved Binding Bootstrap

An authenticated provider task that finds no project inventory, no selected
provider binding, or no resolvable account automation profile enters bootstrap;
it must not guess from the current browser, CLI default, or similarly named
remote resource. The missing binding blocks provider mutation, but it is not a
terminal task failure.

Create the local non-secret inventory when absent:

```bash
devrules services init --project <project> --apply
```

Record the provider in `bootstrap.pendingProviders`, set the current status and
`nextAction`, and use this fixed discovery order:

1. **Project-local evidence:** inspect provider configuration, Git remotes,
   non-secret environment names/URLs/IDs, deployment files, and existing
   logical credential references. Treat linked/default tool state as a hint
   only.
2. **Recorded API or CLI:** when an existing secure account profile can perform
   a bounded read-only identity call, compare its account, organization, target,
   and environment with the local evidence.
3. **Selected browser lane:** when dashboard discovery or login is still necessary,
   follow `../rules/browser-execution-lane.md`: account-paired Chrome directly
   for ChatGPT web, the Desktop in-app browser first for other sites. Reuse a healthy
   persistent session and read only non-secret account/organization/project
   landmarks.
4. **Exact Chrome fallback for other sites:** use Chrome after the browser fallback gate
   proves an in-app capability gap or an exact non-transferable Chrome session.
   The authoritative profile must already be recorded or the account holder
   must select it once; never guess a default, recent, or ambient profile.
5. **Manual account-holder handoff:** if neither browser lane can establish the
   identity, ask the account holder for the minimum non-secret account,
   organization, target, and environment identifiers. Any credential value
   moves only through the native secure prompt or approved secret adapter,
   never chat, source, screenshots, clipboard reads, logs, or memory.

The inventory's `discoveryOrder` stores the generic lane identifiers. It is
not permission to enter a forbidden lane: skip `in-app-browser` for ChatGPT web,
record that policy decision in `nextAction`/`lastAttempt`, and use the exact
Chrome profile paired to the current Codex login. Do not probe the skipped lane.

Browser discovery creates a draft candidate, not authority to pick among
multiple plausible accounts or targets. Before marking the binding active,
write the complete account/target/environment chain, attach ordered
API/CLI/browser automation profile references, and prove it through provider
readback. Update `bootstrap.lastAttempt`, `nextAction`, and status after every
lane so a later Agent resumes the recorded step instead of restarting
discovery.

Passkey, Touch ID, MFA, CAPTCHA, secret-store unlock, and similar native
user-presence prompts are deliberate human gates. Never script, disable, or
bypass them. Set bootstrap to `awaiting-user-presence`, preserve the same
task-owned page and candidate identity, let the user complete the prompt, then
resume from visible provider readback. A user-presence prompt does not itself
justify Chrome fallback, and Chrome cannot be assumed to remove it.

For each browser automation profile, record:

- `browser.lane` as `in-app-browser` or `chrome`;
- a stable non-secret logical `sessionRef`, never cookies, tokens, a browser
  database path, or an ephemeral tab ID;
- the exact `profileRef` for Chrome;
- expected `humanGates` and a `resumePolicy`;
- bounded capabilities and fallback reasons.

Successful browser bootstrap should normally create or connect the narrowest
approved API/CLI/OAuth credential, store it behind a structured encrypted
`credentialRef`, and make routine work use that profile. Browser sessions are
reusable convenience state, not durable automation credentials.

### Classification And Naming Aids

Resource classifications such as account-shared, project-specific,
environment-specific, and ephemeral are decision aids, not universal provider
facts. Confirm the provider's actual scope before reuse.

The optional display-name pattern
`<owner>/<product>/<service>/<environment>/<purpose>` can improve a managed
dashboard, but existing provider conventions and immutable identifiers take
precedence. Renaming is never required solely to satisfy this template.

### Intentional Multiple Bindings

Use selection groups only when one project intentionally supports multiple
targets for the same provider concern. Each alternative needs a unique binding
and selector, an explicit data relationship, an authority statement, a switch
procedure, and provider readback. Do not infer synchronization from a shared
schema or application code.

## Conditional Provider Adapters

Load a provider adapter only after the project or task has selected that
provider. The table does not prescribe a vendor or require these records in
unrelated projects.

| Selected provider or concern | Additional route | Conditional checks |
| --- | --- | --- |
| API credential bootstrap, secure capture, activation, reuse, or rotation | Selected provider coordinator; it may call `developer-service-api-credential-automation.md` only for value capture/storage/activation | Bind the credential to the exact `accountRef`, narrowest supported project/resource/environment/purpose boundary, structured encrypted `credentialRef`, consumers, and activation interface. Browser may bootstrap the API lane but must not become the routine credential. |
| Apple Developer or App Store Connect | `apple-developer-api-automation.md`; add `apple-app-store-launch.md` only when product/release readiness is in scope | Require an Apple managed binding for remote work; keep Team/Issuer/Key IDs and readiness at account scope, Bundle/App/resource IDs at project scope, `.p8` only behind `credentialRef`, API/CLI first, and browser only for classified bootstrap/manual/API-gap steps. |
| RevenueCat | `revenuecat-integration.md` | Confirm RevenueCat project/app, platform bundle/package, environment, entitlement/product mapping, and whether any Apple credential scope intentionally spans the selected apps. |
| Supabase | `supabase-project-operations.md` | Authenticated remote automation requires a provider-scoped managed binding. Compare project reference and API URL; distinguish client-safe and privileged credentials; confirm migration and data authority before writes or target switches. |
| Cloudflare | `cloudflare-project-operations.md` | Authenticated remote automation requires a provider-scoped managed binding. Confirm account, zone/deployable/resource ID, environment, routes, and bindings; keep deployable secrets outside source and plain configuration. |
| GitHub publication | `git-multi-device-sync.md` | Confirm exact login/organization, `owner/repository`, branch, remote divergence, and requested visibility before a remote write. |
| GitHub Actions | project automation policy below | Universally denied. Projects never create, change, run, or depend on hosted workflows; GitHub remains for source history, backup, synchronization, review metadata, and development records. |

Any provider not listed above follows the same lightweight ledger rule: record
the provider login identity first, then add a detailed adapter only if the
requested operation needs provider-specific target/resource authority.

Provider documentation and the provider-specific workflow decide current
credential scope. Do not generalize an Apple, RevenueCat, Supabase, Cloudflare,
or GitHub table to another provider.

## Operation Sequence

1. Identify the requested outcome and whether the operation is read-only or a
   mutation.
2. Discover the project's existing authority and governance mode. Run the
   bounded service audit when the project is claimed, its provider setup
   changes, or account/browser automation is requested. Before asking for any
   external identity, run the automatic reconciliation sequence in the
   `自动对账优先` section: project inspection, project/global account ledgers,
   provider catalog inspection and provider identity readback. An unambiguous
   match is written back and consumed automatically; only a real missing,
   conflicting or protected decision enters the deduplicated maintenance queue.
   In `safety-only`, do not create the detailed inventory unless the selected
   provider workflow explicitly requires a provider-scoped managed binding. In
   that case, select `managed-registry` for the project and add only that
   provider to `managedProviders`; do not activate unrelated provider adapters.
3. Return this prerequisite result to the selected provider coordinator and
   relevant repository guidance. That coordinator may invoke the credential
   leaf only for secure capture/storage/activation, then resume provider
   execution. For Apple remote work, initialize or complete the provider
   `apple` managed binding before mutation; do not duplicate the account `.p8`
   per project.
4. Read back the exact active identity and immutable target fields.
5. Compare the intended target, environment, permission, consumers, and blast
   radius. Stop on ambiguity.
6. Resolve the concrete write through
   `../rules/agent-access-mode-authorization.md`. Continue without another
   question when unrestricted mode and the current task already authorize it;
   otherwise obtain the remaining explicit approval once.
7. Perform the smallest change and read back provider state.
8. Update the existing project authority. In `managed-registry` mode, update the
   affected binding and verification evidence; do not fill unrelated tables.

## GitHub Actions Policy

`automation.githubActionsPolicy` is permanently `deny`. DevRules does not
install, modify, or invoke GitHub Actions, and every project uses local,
portable verification instead of hosted workflows. Existing `.github/workflows`
files are audit errors and must be removed; GitHub remains limited to source
history, backup, synchronization, review metadata, and development records.
Legacy `project-owned`, `allow`, `inherit`, and `allowGitHubActions=true` values
are normalized to `deny`, as is `allowGitHubActions=false`.

## Done Criteria

For every external mutation:

- authorization came from the task plus unrestricted-mode execution authority,
  or from the remaining explicit gate, and covered the actual target and
  operation;
- account, target, and environment were verified before the write;
- no secret or private data entered source, logs, memory, or handoff artifacts;
- long-lived management credentials resolve from an encrypted store or verified
  secure profile and are injected only into an allowlisted process, tool
  profile, or protected temporary file;
- authoritative provider readback proves the requested result;
- destructive or credential lifecycle changes include consumer evidence.

For any detected provider use:

- the project portfolio contains a non-secret `serviceAccounts` mapping for
  the exact device and provider;
- the recorded login identity and browser profile references contain no token,
  key, cookie, password, private key, database URL, or browser database path;
- unresolved or unavailable project locations remain explicitly marked for
  review rather than being treated as proof that no provider is used.

Additionally, only in `managed-registry` mode:

- the affected non-secret binding matches provider readback;
- unresolved identity ambiguity or drift remains visibly blocked;
- optional sections not relevant to the selected provider are omitted or `N/A`;
- registry validation passes for the records actually maintained by the project.

For Apple remote work, completion also requires the project binding to reference
an account-level API profile and to record every browser action's bootstrap,
interactive, website-only, or verified current-API-gap reason.
