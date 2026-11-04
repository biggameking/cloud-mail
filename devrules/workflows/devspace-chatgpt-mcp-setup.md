---
description: Set up and verify a local DevSpace MCP server through a user-owned HTTPS tunnel and an eligible ChatGPT remote MCP connector.
ownership: shared
governs: external_service
activation: explicit
enforcement: gate
decision_owner: user
side_effects: external
applies_to: local DevSpace MCP exposure, Cloudflare Named Tunnels, cloudflared, and ChatGPT remote MCP setup
---

# Local DevSpace to ChatGPT MCP Setup

Use this workflow when a user wants a local DevSpace server to be reachable by
ChatGPT through a stable HTTPS endpoint, especially when the endpoint uses a
Cloudflare Named Tunnel and `cloudflared`. It coordinates the local server,
the tunnel, browser-backed account setup, and the ChatGPT connector gate. It
does not replace the provider-specific identity, Cloudflare, browser, or
release workflows that it composes.

This is an end-to-end setup workflow, not a permission to expose an arbitrary
local service. The local shell has the user's authority, the tunnel is a
user-owned external resource, and DevSpace's shell/MCP surface is powerful.
Keep every boundary explicit and prove the real path before claiming that
ChatGPT is connected.

## Goal, Constraints, And Done

**Goal:** a local DevSpace MCP server listens on the intended loopback port,
the exact user-owned HTTPS hostname forwards to it, DevSpace derives the
correct public host and OAuth metadata, and ChatGPT either has a verified
connector or has a precise plan/UI blocker recorded.

**Constraints:**

- Use a domain and Cloudflare account the user controls. A random hostname from
  an anonymous tunnel provider is suitable only for a short-lived experiment,
  never as the durable ChatGPT endpoint.
- Keep the tunnel token, DevSpace Owner password, browser session, cookies,
  clipboard contents, and private account data out of source, logs, screenshots,
  receipts, transcripts, and this workflow.
- Store only the public origin in DevSpace's `publicBaseUrl`; the MCP client
  receives the origin plus `/mcp`.
- Do not install a Windows service, schedule a process, or persist a tunnel
  credential unless the user explicitly chooses that persistence boundary.
- A successful local/public HTTP probe proves transport only. It does not prove
  ChatGPT plan eligibility, connector creation, tool scanning, authorization,
  Deep Research availability, or safe use of the exposed shell surface.
- Remote DNS, tunnel, or ChatGPT writes require explicit user authority at the
  action boundary unless a current, exact authorization receipt already covers
  that mutation.

## Device, Account, And Endpoint Isolation

The repeatable unit is a **device/account profile**, not a hostname copied
between machines. Give each pairing a stable non-secret `profileId`, for
example `device-01-chatgpt-a`, and allocate a separate two-digit
`deviceCode` such as `01`. Keep the following mapping in a private local
inventory or approved registry:

| Field | Meaning | Secret policy |
| --- | --- | --- |
| `deviceId` | Stable physical-device label | Non-secret; never infer from a display name that can change. |
| `deviceCode` | Stable two-digit endpoint code, such as `01` | Non-secret; unique in the device registry, never reused after retirement. |
| `profileId` | Device plus ChatGPT account pairing | Opaque, non-secret label; do not use a raw email as the shared identifier. |
| `codexAccountRef` | Logical Codex client account on that device | Verify from the visible signed-in UI; store only the logical alias. |
| `chatgptWebAccountRef` | Logical ChatGPT web account used to authorize the connector | Verify from the visible Apps/Developer Mode UI; never copy OAuth material. |
| `cloudflareAccountRef` | Cloudflare account that owns the zone/tunnel | Read back the account and immutable IDs before every remote write. |
| `hostname` / `tunnelId` | Public endpoint identity for this profile | Public identity only; the tunnel credential stays in the local secure store. |
| `localService` / `allowedRoots` | Loopback port and filesystem boundary | Explicit allowlist; never widen roots to repair a routing failure. |
| `credentialRefs` | Logical references to Owner, tunnel, and OAuth custody | References only; never record values, cookies, or auth files. |

Allocate device codes before publishing an endpoint. Start the current
physical device at `01`, then assign `02`, `03`, and so on to additional
devices. A code belongs to a physical device, stays stable when its ChatGPT
account changes, and is never reused while an old endpoint or credential may
still exist. The code is an identifier, not an access control or a secret.
Use it in the public name so deployments are unambiguous:

```text
deviceCode: 01
profileId: device-01-chatgpt-a
hostname: https://devspace-mcp-01.<user-owned-domain>
tunnelName: devspace-mcp-01
```

The default topology is one profile, one local DevSpace instance, one Named
Tunnel, one hostname, and one ChatGPT connector authorization. The setup steps
are the same on every device, but the public URL and credentials are not
implicitly shared:

- A single Cloudflare account may own several profile hostnames, such as
  `devspace-mcp-01.<domain>` and `devspace-mcp-02.<domain>`. The Cloudflare account does not
  have to be the same identity as the ChatGPT account.
- Reusing one hostname for two machines or two unrelated data boundaries is
  **shared-backend mode**. It is allowed only after the user explicitly accepts
  that both clients can reach the same local roots and that a connector request
  may be served by whichever tunnel replica is active. It is not account or
  tenant isolation.
- Running several `cloudflared` connectors for one hostname creates replicas or
  failover for the same published application. It must not be used to make
  different ChatGPT accounts appear isolated.
- A different ChatGPT account must complete its own OAuth/connector
  authorization. Never reuse a connector token, Owner password, browser
  session, `auth.json`, or tunnel credential from another profile.
- If the user requires independent data boundaries, use distinct hostnames,
  tunnel IDs, local roots, Owner credentials, and connector authorizations.
  If a device is offline, only that profile becomes unavailable.

When the user asks whether URLs should be the same, first classify the
topology. “Same configuration method” is the normal answer; “same URL” is only
safe for an intentionally shared backend with the same trust boundary.

## Transport, Encryption, And Trust Boundary

The expected data path is:

```text
ChatGPT account
  -- HTTPS/TLS --> Cloudflare edge
  -- Cloudflare Tunnel connection --> cloudflared on the device
  -- loopback HTTP --> DevSpace MCP server
  -- allowedRoots --> selected local files/tools
```

Use HTTPS, a user-owned Named Tunnel, and DevSpace OAuth/Owner approval. This
encrypts traffic in transit between the client and Cloudflare and across the
Cloudflare Tunnel connection, while keeping the origin bound to loopback. It
does **not** create provider-blind end-to-end encryption: Cloudflare terminates
the public TLS connection, and ChatGPT/OpenAI necessarily processes the MCP
requests and returned tool data. The workflow must record those providers as
trust boundaries instead of promising that no external party can observe any
data.

The secure baseline is:

1. public origin is HTTPS and the MCP client uses only `https://<host>/mcp`;
2. the route is a user-owned Named Tunnel, never an anonymous or disposable
   Quick Tunnel for a durable connector;
3. DevSpace listens on `127.0.0.1`, keeps `allowedRoots` narrow, and requires
   OAuth/Owner approval; an unauthenticated `/mcp` response of HTTP 401 is
   positive evidence of the gate;
4. request/tool logging, screenshots, shell history, and durable run records do
   not contain private files or credential material;
5. any optional Cloudflare Access, WAF, rate limit, or IP policy is tested
   against the connector's OAuth flow before it is treated as an added control;
6. the workflow distinguishes encrypted transport, provider visibility,
   authorization, and filesystem least privilege as separate claims.

If the requirement is that OpenAI and Cloudflare must not receive the content
at all, a remote ChatGPT MCP connector cannot satisfy it. Use a local-only MCP
client or another execution model whose provider/data boundary is explicitly
acceptable, and do not label the remote connector “end-to-end private.”

## Cost And Connector Metadata Boundary

Treat cost and presentation as separate gates from transport and identity:

- Do not create an OpenAI API key, enable API billing, upgrade a ChatGPT plan,
  purchase Cloudflare Access seats, or add Workers/Argo/other paid products as
  an implicit workaround. The remote ChatGPT connector uses the signed-in
  ChatGPT Apps/MCP capability; an API key is not part of this local DevSpace
  setup.
- The research path selected for these profiles is the ChatGPT web Deep
  Research capability. It is submitted through the recorded browser profile
  and follows the account's existing web-plan allowance. Never substitute the
  Responses API or Deep Research API, create an API key, or enable API billing
  when the web feature is unavailable; classify that state as blocked and
  report the visible reason.
- Before a paid feature is proposed, read back the current account plan and
  the exact product/seat/usage consequence, then stop at the explicit billing
  authorization boundary. A free-tier tunnel path and a paid Access policy are
  different decisions.
- A connector name, description, and optional 256×256 PNG icon are presentation
  metadata only. Keep the icon free of secrets and misleading trust claims;
  upload it only through the visible Apps/MCP UI when that surface exists. An
  icon upload does not prove ownership, encryption, or tool safety.
- For a personal ChatGPT account, inspect the visible Data Controls and Memory
  settings before using private files through the connector. If the user's
  privacy requirement calls for minimization, disable model-improvement use and
  Memory for this workflow where the current UI provides those controls, then
  record the setting class without copying conversation data. Business,
  Enterprise, and Edu workspaces have different defaults and administrator
  controls; the current workspace policy is the authority.

**Done:**

1. The repository's local build and the DevSpace CLI health checks pass.
2. The selected account, zone, hostname, tunnel, and local service target are
   read back and match before remote mutation. When a project is handed to
   DevSpace, its concrete path also passes the workspace path preflight.
3. Local health, public health, expected MCP authentication, and OAuth metadata
   are independently checked.
4. Cloudflare tunnel health and DNS/hostname routing are read back.
5. ChatGPT connector creation is either independently verified or returned as a
   blocked action with its owner and exact unblocking condition.
6. The handoff states whether processes are session-bound and contains enough
   non-secret information to repeat or clean up the setup.

## Endpoint Readiness Contract For Composed Workflows

Cloudflare configuration and tunnel health are part of this workflow whenever
another workflow depends on ChatGPT reaching the local DevSpace service. A
project match, a successful local `doctor`, or a running `cloudflared` process
alone is not an endpoint proof. The consumer must receive a fresh, non-secret
readback for the same profile:

```text
profileId: <opaque-profile-id>
deviceCode: <two-digit-code>
cloudflareAccountRef: <logical-account-ref>
tunnelId: <immutable-tunnel-id>
hostname: https://<public-host>
localService: http://127.0.0.1:<port>
topology: isolated-profile|shared-backend
endpointStatus: ready|degraded|down|unverified|blocked
checks: local-health=<pass|fail>, public-health=<pass|fail>, mcp-auth=<pass|fail>, oauth-metadata=<pass|fail>, dns=<pass|fail>, tunnel=<healthy|degraded|down|unknown>, connector=<verified|blocked|not-attempted>
observedAt: <timestamp>
```

Classify the result as follows:

- `ready` requires the exact profile/account/zone, tunnel, hostname, loopback
  target, and topology to agree, with the local/public/auth/metadata/DNS
  matrix passing and a fresh tunnel connection readback.
- `degraded` is usable only when the public probes pass and the task explicitly
  accepts the recorded transport degradation, such as an HTTP/2 fallback.
- `down`, `unverified`, or `blocked` stops only the endpoint-dependent action.
  Unrelated cloud implementation and a local project handoff may continue,
  but no workflow may claim that ChatGPT can reach DevSpace.
- A Dashboard `Down` label is counterevidence until a fresh provider readback
  and public probe explain it; never rotate credentials or recreate a tunnel
  from a stale label alone.

When the endpoint itself carries the active conversation, endpoint recovery
must preserve that control plane. Do not toggle the host TUN/VPN, system proxy,
DNS, or active group as a first diagnostic. Prefer a process-scoped proxy or
isolated child route. If the client requires a policy change, target only the
observed tunnel-edge destination class, save an exact rollback, read back the
merged config and live chain, and stop immediately if the conversation starts
to reconnect. A Cloudflare connectivity pre-check is only a transport hint;
it is not tunnel registration or DevSpace readiness.

`cloud-github-development.md`, `cloud-feature-delivery.md`,
`chatgpt-web-pro-delegation.md`, and the multi-device handoff workflows consume
this contract. Their completion receipts must retain the endpoint status and
verification time without recording tunnel tokens, Owner passwords, OAuth
values, cookies, or raw provider payloads.

## Workspace Path Preflight

`open_workspace` has a separate filesystem authorization gate. It validates the
requested path against the `allowedRoots` loaded by the running DevSpace
profile before it creates a checkout or worktree. A reachable MCP endpoint does
not imply that every local path is available.

Before calling `open_workspace` for a project, read the same running profile:

```bash
devspace config get
devspace doctor
```

Record a content-free path result in the task receipt:

```text
workspacePathStatus: allowed|blocked_root|unverified
requestedPath: <absolute-project-path>
matchedRoot: <absolute-allowed-root>|none
```

Resolve `~` locally for diagnosis, but pass the concrete project path to
`open_workspace`. In this implementation `~` expands to the user's home
directory; it is not an alias for the first configured project root. A path is
`allowed` only when its canonical form is the root itself or a descendant of
one configured root. Do not retry a rejected path with `/`, the whole home
directory, or a symlink that escapes the root.

When the project is outside the current roots, either choose a project already
under an allowed root or, with the user's explicit scope, rerun the ChatGPT
branch of `devspace init --force` and enter the smallest required root. Keep the
existing Owner credential and public origin, restart the server, and read the
configuration back. `init --force` is not a URL-edit command, and selecting
only Coding Agents skips the ChatGPT branch and may finish without printing an
Owner password.

The connector's display name or description can lag behind a changed server
allowlist (for example, it may still say “test directory only”). Treat the
running `config get` result and a successful `open_workspace` response as the
filesystem evidence; refresh presentation metadata through the visible
connector UI when convenient. Metadata never authorizes a broader root.

A successful workspace open proves only the local path boundary. Continue to
run the endpoint readiness matrix before claiming that a remote ChatGPT client
can reach that workspace.

## Ownership And Composed Workflows

| Boundary | Owner | This workflow's responsibility |
| --- | --- | --- |
| Local DevSpace config, allowed roots, Owner approval, and server lifecycle | DevSpace/project | Run the CLI, keep roots narrow, set the public origin, restart, and verify. |
| Cloudflare account, zone, Named Tunnel, public hostname, DNS, and tunnel credential | `cloudflare-project-operations` plus the user | Resolve the exact account/zone, perform the approved remote change, and read back the result. |
| Browser tab/session allocation and visible account interaction | `codex-browser-execution` plus the user | Use account-paired Chrome directly for ChatGPT web and the in-app-first lane for other sites; preserve user pages and act only on fresh visible state. |
| ChatGPT Apps/MCP connector and plan/workspace eligibility | ChatGPT/OpenAI surface plus the user | Create and authorize the connector only when the current UI exposes that capability. |
| Tunnel and Owner credentials | User's secure authority | Keep values ephemeral or in an approved protected store; this workflow records only logical names and status. |

Read the applicable provider workflows before their actions:

- `developer-service-configuration-governance.md` for account, identity, and
  credential selection;
- `cloudflare-project-operations.md` for Cloudflare resource and route work;
- `codex-browser-execution.md` and `rules/browser-execution-lane.md` for
  browser-backed setup;
- `developer-service-api-credential-automation.md` only when a credential value
  must be captured, stored, rotated, or activated through its governed adapter.

Use `chatgpt-web-pro-delegation.md` only after the connector/endpoint work is
ready and the user explicitly asks for a ChatGPT web Pro or Deep Research task.
That workflow owns the browser research submission and result handoff; this
workflow owns the local server, tunnel, endpoint, and connector setup. A remote
MCP connector and a browser Deep Research submission are separate claims.

## Inputs And Safe Defaults

Resolve these inputs before creating a remote resource. Placeholders are
deliberate; never copy a prior user's account, zone, hostname, token, or
private path into a shared record.

| Input | Example shape | Default or rule |
| --- | --- | --- |
| Repository | `<absolute-repo-path>` | Must be the concrete checkout, not a workspace parent. |
| Local service | `http://127.0.0.1:<port>` | DevSpace defaults to `127.0.0.1:7676`; confirm the actual port. |
| Cloudflare account/zone | `<account-ref>` / `<user-owned-domain>` | Must be read back from the currently authenticated account. |
| Tunnel | `<tunnel-name>` | Prefer one descriptive Named Tunnel per intended boundary. |
| Public hostname | `https://<subdomain>.<user-owned-domain>` | Must be HTTPS and DNS-routable to the Named Tunnel. |
| MCP endpoint | `https://<host>/mcp` | Derived from the public origin; do not save `/mcp` in `publicBaseUrl`. |
| ChatGPT surface | `<current account/workspace/plan>` | Re-check the current Apps/MCP UI; Developer Mode alone is not sufficient. Web Deep Research is a separate visible capability. |
| Persistence | `session` or `service` | Default to `session`; service installation is an explicit separate choice. |

For a durable handoff, a non-secret profile record may look like this (the
angle-bracket values are placeholders, not fields to fill with secrets):

```text
profileId: <opaque-device-account-label>
deviceId: <stable-device-label>
deviceCode: <two-digit-device-code>
codexAccountRef: <logical-codex-account>
chatgptWebAccountRef: <logical-chatgpt-account>
cloudflareAccountRef: <logical-cloudflare-account>
hostname: https://<profile-host>.<user-owned-domain>
tunnelId: <immutable-tunnel-id>
localService: http://127.0.0.1:<port>
allowedRoots: [<explicit-local-root>, ...]
connectorStatus: <verified|blocked|not_attempted>
persistence: <session|launch-agent|service>
trustBoundary: <cloudflare-edge-and-openai-visible>
researchTransport: chatgpt-web-deep-research-browser-only
apiAllowed: false
```

Keep this record separate from the secret store. A profile is not complete
until the account pair, endpoint identity, data root, credential references,
and persistence owner all resolve to the same device. The Codex and ChatGPT web
account identities are paired by profile but do not have to be the same email.
The reviewed private mappings live in
`personal-records/devspace-chatgpt-profiles.json`.

## Repeatable Automation Contract

Treat a new-device setup as a resumable state machine. Every phase begins with
a readback, is idempotent when the exact profile already exists, and records
only a non-secret status. A later Agent can therefore resume from the last
verified state instead of replaying every mutation or guessing which account a
browser happens to use.

| State | Agent-owned automation | Protected handoff | Resume evidence |
| --- | --- | --- | --- |
| `profile-resolved` | Allocate the next unused `deviceCode`, derive `profileId`, hostname, tunnel name, local port/root, and logical account aliases. | User resolves any ambiguous Codex, ChatGPT, or Cloudflare identity. | Non-secret profile fields agree with the visible account and zone. |
| `local-ready` | Run `doctor`, `config get`, set the origin with `config set publicBaseUrl`, ensure the loopback listener, and choose the persistence owner. | User chooses whether a LaunchAgent/service may survive reboot. | Local `/healthz` is 200 and the allowed roots are narrow. |
| `route-ready` | Reuse or create the exact Named Tunnel, add one numbered hostname route to the loopback service, and read back DNS/route identity. | Cloudflare login and each remote write remain visible user actions. | Hostname, tunnel ID/name, zone, and service target match the profile. |
| `public-verified` | Run public health, MCP auth, OAuth metadata, DNS, and bounded tunnel-status probes. | Stop if the account, host, or route is ambiguous. | Expected 200/401/200 matrix and an explicit transport status. |
| `connector-awaiting-user` | Open the current ChatGPT Apps/MCP settings surface, prepare the endpoint, and preserve the OAuth/Cloudflare handoff pages. | User enters the Owner password and approves OAuth; the Agent never reads or transports the secret. | The exact connector account and endpoint are visible before approval. |
| `connector-verified` | Re-read the connector detail, tool list, URL, and connection time; optionally verify the icon. | User decides whether to retain or revoke the connector. | Connector detail shows a connection time and the expected OAuth URL. |
| `research-ready` | Route an explicitly requested research task to `chatgpt-web-pro-delegation.md`, resolve the exact Chrome profile, and prepare a browser-only Deep Research handoff. | User completes any web login, plan, allowance, or human-presence step. No API key or API billing is allowed. | The selected account pairing, visible Deep Research mode, and task-owned page are recorded. |
| `research-artifact-ready` | Read the bounded completed web result from the local task artifact and validate it against the original request. | User decides whether additional research turns or external changes are authorized. | A local artifact exists, the answer is independently validated, and no API path was used. |
| `handoff-recorded` | Write the non-secret profile/run record and cleanup owner, then stop. | User owns future credential rotation and destructive cleanup. | No secret-bearing file, screenshot, clipboard value, or browser storage was recorded. |

The automation loop follows this order:

1. Evaluate the route and read the selected workflow before touching a provider.
2. Resolve the device/account profile and check for an existing exact tunnel,
   hostname, local service, and connector before creating anything.
3. Run local checks and set the public origin with the dedicated config command.
   Never call `init --force` merely to change a URL.
4. Perform the Cloudflare and browser phases only after the exact account,
   zone, profile, and target are read back. Reuse an existing matching resource
   instead of creating a duplicate.
5. Run the full verification matrix. A failed phase blocks only that phase;
   unaffected local readbacks may continue and the last handoff page stays open.
6. Stop at the credential/OAuth, Deep Research allowance, or billing boundary,
   wait for the user's visible action, then resume by re-reading the current
   page. Do not replay a stale form or assume that a closed temporary OAuth tab
   means failure.
7. If the user requests web Deep Research, continue through the composed
   browser workflow and write its bounded result to a local task artifact. Do
   not create an API key, call an API, or use an API fallback.
8. Finish with a non-secret status record and an explicit `verified`,
   `blocked_*`, or `not_attempted` connector state.

This contract makes the procedure reusable across devices while keeping the
endpoint, filesystem roots, tunnel credential, Owner password, browser session,
and OAuth authorization profile-specific.

## Entry Gates

### 1. Resolve project and local prerequisites

Read the repository's `AGENTS.md` and nearest project instructions. Confirm
the local toolchain and inspect the repo before changing it:

```powershell
Set-Location -LiteralPath '<absolute-repo-path>'
git status --short --branch
node --version
git --version
bash --version
```

For a source checkout, install and verify the declared dependencies using the
repository's own scripts. For DevSpace's current Node project, the normal
sequence is:

```powershell
npm ci --include=dev --no-audit --no-fund
npm run typecheck
npm test
npm run build
```

Warnings are recorded but do not override a non-zero exit. Do not hide a
failed build behind a prebuilt `dist` directory. If the repository defines a
different package manager or check sequence, use that project-native contract.

### 2. Initialize DevSpace once, without accidental credential rotation

Run the local checkout's CLI or the installed package's equivalent:

```powershell
node dist\cli.js init
node dist\cli.js doctor
node dist\cli.js config get
```

During `init`, select only the surfaces the user actually needs and configure
the narrowest allowed roots. Keep these files private and outside the
repository:

```text
%USERPROFILE%\.devspace\config.json
%USERPROFILE%\.devspace\auth.json
```

If the files already exist, do not use `init --force` merely to add a tunnel
URL. The current CLI re-runs the setup prompts and rewrites `config.json`; when
`auth.json` already exists it keeps the existing Owner token, but it can still
accidentally clear `publicBaseUrl` or change the selected agent surfaces. Set
the public origin with the dedicated config command instead, then restart the
server.

If the user needs to recover the existing Owner password, `init --force` only
prints that value when **ChatGPT** (or ChatGPT plus Coding Agents) is selected.
When `publicBaseUrl` is empty, the CLI may default to Coding Agents and finish
without a password, which is expected. Re-run it with ChatGPT selected and
keep the current roots and URL. The password is shown only in the user's own
terminal; never copy it into Agent-visible output, a chat message, a log, or a
devrules record. A pasted value must be the password alone, without a label,
backticks, spaces, or a trailing newline. If it still fails, stop guessing and
use the user's secure credential recovery/rotation path.

### 3. Resolve the external identities before any write

For Cloudflare, use the current authenticated in-app browser session or a
governed API/CLI identity check. Read back the account name/ID, active zone,
domain ownership, and existing tunnel list. Do not infer the zone from a typed
hostname or from a previously open tab. If the zone is absent, inactive, or
belongs to another account, stop before creating DNS or tunnel state.

For ChatGPT, read back the current account/workspace and the visible Apps or
Developer Mode capabilities. Treat the plan, workspace, and Deep Research UI as
runtime facts; do not infer connector or research eligibility from the presence
of a Developer Mode toggle. Match the visible web identity to the profile
registry, even when it differs from the Codex client email.

### 4. Declare the profile before allocating an endpoint

Create or read back the non-secret profile record before a DNS, tunnel, browser,
OAuth, or local-persistence mutation. Check all of the following:

1. `deviceId`, `profileId`, Codex account alias, and ChatGPT web account alias
   describe the same intended pairing; the two account emails may intentionally
   differ;
2. the selected Cloudflare account owns the zone and the proposed hostname is
   not already bound to another profile;
3. the local `allowedRoots` are the smallest roots this profile needs;
4. a credential reference exists for each required secret without exposing the
   value; and
5. the user has chosen `session` or an explicit persistent service boundary.

If any item is ambiguous, keep the local read-only diagnosis and stop only the
affected external or credential action. Do not silently attach the profile to
the last-used ChatGPT, Cloudflare, browser, or tunnel identity.

## Execution Sequence

### Phase A — Choose an endpoint with an ownership boundary

1. Prefer a user-owned Cloudflare Named Tunnel with a user-owned domain for a
   stable endpoint. Route the hostname to exactly the local loopback service,
   normally `http://127.0.0.1:7676`.
2. A Cloudflare Quick Tunnel or another temporary tunnel may be used for a
   short smoke test when its limitations are accepted. Record it as temporary
   and never call it a stable ChatGPT integration.
3. Reject anonymous random hostnames such as a transient `lhr.life` address for
   a durable connector. The hostname is not owned by the user, the provider
   terminates TLS, the URL may disappear, and the tunnel can expire or be
   reclaimed independently of the local server.

Use this topology decision before creating the hostname:

| Topology | URL shape | Isolation | Default |
| --- | --- | --- | --- |
| One endpoint per device/account profile | one unique hostname and tunnel per profile | Separate roots, Owner secret, tunnel credential, and OAuth authorization | **Recommended** |
| One backend shared by several ChatGPT accounts | one hostname, several connector authorizations | No filesystem/data isolation; every authorized account reaches the same service | Only with explicit shared-backend acceptance |
| Several devices running the same hostname | one hostname with multiple tunnel replicas | Replica/failover behavior, not account isolation; requests may reach an unintended device | Reject by default |

The Cloudflare account may remain the same across the first topology; the
hostname, tunnel, local root, and credentials remain profile-specific. Record
the chosen topology and its trust boundary before continuing.

### Phase B — Configure the Cloudflare Named Tunnel through fresh UI state

When Cloudflare Dashboard interaction is required, follow the in-app-first
browser lane; any ChatGPT interaction uses the separate account-paired Chrome
route selected by `rules/browser-execution-lane.md`:

1. Inventory existing tabs and claim only the exact user-owned Cloudflare tab
   and any task-owned ChatGPT tab. Preserve unrelated user pages and drafts.
2. Take a fresh visible snapshot before each important click. Use semantic
   labels, visible names, and current page landmarks; never reuse stale dynamic
   DOM node IDs or blindly retry a click after navigation.
3. Verify the visible account and zone again immediately before creating a
   tunnel, DNS route, or public hostname. Obtain action-time confirmation for
   each external mutation when the active authorization does not already cover
   it.
4. Create or select a Named Tunnel, configure its public hostname, and route it
   to `http://127.0.0.1:<port>`. Read back the tunnel ID/name, hostname, DNS
   target, service URL, and current health. These are non-secret identity facts.
5. Copy the `cloudflared` run token only through the controlled secret path.
   Keep it in memory or the provider's protected authority; never paste it in
   chat, a source file, a durable receipt, or a terminal transcript. The
   browser's isolated clipboard may not be the system clipboard; verify the
   clipboard boundary without displaying the token.

6. If the user still has a required Dashboard or OAuth action, keep that exact
   page open as the handoff page. Conversation completion does not authorize
   closing it. Close only an auxiliary page created by this task after its last
   required step, then re-list the relevant pages and confirm the handoff page
   remains controllable. Follow `rules/browser-automation-page-ownership.md`.

If the Dashboard changes shape or a click lands on an unrelated page, treat
that as a stale-observation failure: re-read the current page, confirm no
unintended external resource was created, and continue from the verified
landmark. Do not broaden selectors or retry the same stale action.

### Phase C — Install and run `cloudflared` locally

1. Prefer the official Cloudflare release for the host architecture and keep a
   portable binary outside the repository, for example
   `%USERPROFILE%\.devspace\bin\cloudflared.exe`. Record the version, source,
   and (when the environment requires it) a checksum without recording the
   tunnel token.
2. If an `npx`-based download hangs or leaves an ambiguous process, stop that
   attempt and use the official release artifact. Do not keep retrying an
   unchanged installer path.
3. Run the token command in an intentionally bounded terminal session. Keep
   the token out of shell history, process logs, screenshots, and task output
   as far as the host supports; recognize that a command-line token can still
   be visible to local process inspection. A Windows service is not the default.
4. Confirm the connector registers with the expected tunnel and read back
   healthy connections. If QUIC/UDP is unavailable but `cloudflared` falls back
   to HTTP/2, record the degraded transport and verify the public path again;
   do not claim the transport is fully healthy.

The conceptual command is:

```powershell
& '<cloudflared-path>' tunnel run --token '<token-from-protected-path>'
```

The token placeholder must never be replaced in a shared document or emitted
to a log. Prefer the host's protected execution mechanism when one exists.

### Phase D — Configure and start DevSpace

Save only the public origin, without `/mcp`:

```powershell
Set-Location -LiteralPath '<absolute-repo-path>'
node dist\cli.js config set publicBaseUrl https://<public-host>
node dist\cli.js config get
node dist\cli.js doctor
node dist\cli.js serve
```

If the server was already running when the URL changed, restart it so the
derived allowed hosts, resource domains, and OAuth base URL are recomputed.
The client URL is then:

```text
https://<public-host>/mcp
```

Do not set `publicBaseUrl` to the `/mcp` path. Do not use `allowedHosts: ["*"]`
as a routine tunnel fix; repair the exact public origin/host allowlist instead.

### Phase D.1 — Choose a bounded persistence owner

The default remains session-bound processes. If the user explicitly wants the
endpoint to survive terminal closure or reboot, use the host's service owner
without moving secrets into the repository:

- On macOS, a per-user `LaunchAgent` may own the DevSpace and `cloudflared`
  processes. Its `ProgramArguments` should point to protected scripts, its
  environment should set an explicit `HOME`/`PATH`, and its credentials should
  be referenced from mode-600 files or an approved secure authority. The plist
  must not contain a tunnel token, Owner password, OAuth value, or private
  endpoint payload.
- Verify the exact labels with `launchctl print gui/<uid>/<label>`, confirm the
  local listener with a bounded port probe, and read the Cloudflare tunnel
  identity separately. A Dashboard `Down` label without a fresh connector
  readback is stale evidence; reload the page or use the provider's status
  command before changing credentials.
- On other hosts, use the platform service manager only after the same explicit
  persistence decision. A service restart must be scoped to one `profileId` and
  must not silently reuse another device's credential files.

Persistence changes availability, not trust. A LaunchAgent or service does not
make the endpoint private, and it must be included in cleanup and rotation.

### Phase E — Verify transport, auth, and metadata independently

Use a fresh verification run after both the DevSpace server and tunnel are
running. Keep response bodies bounded and redact any credential-like content.

| Claim | Probe | Expected evidence |
| --- | --- | --- |
| Local server is alive | `Invoke-RestMethod http://127.0.0.1:<port>/healthz` | HTTP 200 and the expected DevSpace health body. |
| Public route reaches the same server | `Invoke-WebRequest https://<public-host>/healthz` | HTTP 200; do not infer this from the tunnel process alone. |
| MCP is protected | `Invoke-WebRequest https://<public-host>/mcp` | HTTP 401 before Owner approval is expected. |
| OAuth discovery is reachable | `Invoke-WebRequest https://<public-host>/.well-known/oauth-authorization-server` | HTTP 200 with issuer/authorization/token metadata bound to the public origin. |
| Host derivation is correct | `node dist\cli.js doctor` and server startup output | The public hostname appears in the allowed-host/readback view. |
| DNS points at the intended tunnel | Cloudflare readback or `Resolve-DnsName <public-host>` | Exact hostname and intended tunnel CNAME/route. |
| Tunnel is attached | Cloudflare status plus bounded `cloudflared` output | Expected tunnel identity and healthy or explicitly degraded connections. |
| ChatGPT can use the connector | ChatGPT's actual Apps/MCP scan and authorization UI | Separate positive evidence; transport success alone is insufficient. |
| Profile identity is aligned | Non-secret profile record plus visible account/zone readback | `deviceId`, ChatGPT account alias, Cloudflare account/zone, hostname, tunnel ID, local roots, and connector status agree. |
| Persistence owner is alive | `launchctl print`/platform service status plus local port probe | Only the selected profile owns the process; no second profile or stale process is serving the port. |
| Encryption/trust claim is accurate | Workflow trust-boundary record | HTTPS/Tunnel encryption is recorded separately from Cloudflare TLS termination and OpenAI request/result visibility. |

If `/.well-known/oauth-protected-resource` returns 404 while the authorization
server metadata returns 200, record a compatibility warning and inspect the
current DevSpace/OpenAI contract. Do not turn that one response into either a
false “everything is broken” or a false “ChatGPT is connected” claim.

### Phase F — Add the ChatGPT connector only when the UI allows it

1. Use the current ChatGPT settings/workspace Apps surface. The endpoint is
   `https://<public-host>/mcp`.
2. If the UI exposes `Apps` → `Create` (or the current equivalent), add the
   remote MCP server, scan the advertised tools, choose the narrowest available
   permissions, and complete the intentional Owner/OAuth approval.
3. Treat connector presentation metadata as a separate optional step. If the
   UI accepts an icon, upload a secret-free PNG at or above 256×256 pixels and
   within the current size limit, then verify the image is visible in the
   connector detail. An icon is not proof of authorization, encryption, or
   tool safety; a missing icon does not block the MCP connection.
4. The Owner password field is a human-presence boundary. Keep the exact
   authorization page open and let the user enter the password directly. Never
   read the system/browser clipboard, put the value in a prompt, or paste it on
   the user's behalf. A successful submission may close the temporary OAuth
   tab during the callback; re-open or refresh the connector detail and use its
   connection time, expected URL, and OAuth mode as the positive evidence.
5. If the account shows Developer Mode but no custom Apps/MCP `Create` entry,
   classify the protected action as `blocked_chatgpt_capability`:

   - **Protected action:** create and authorize the ChatGPT remote MCP app;
   - **Remediation owner:** the user/account or workspace administrator;
   - **Unblocking condition:** an eligible plan/workspace and a visible current
     custom MCP creation surface;
   - **Unaffected work:** local install, tunnel, DNS, health, auth, and metadata
     checks may still complete;
   - **Do not do:** fall back to the legacy Plugins directory, silently change
     the endpoint, or call a transport failure without UI evidence.

Plan availability changes over time. Re-check the current official OpenAI help
page and the actual account UI at execution time rather than hard-coding a
plan promise into a receipt.

### Phase G — Repeat safely on another device or account

When a second device uses a different Codex or ChatGPT account, repeat the
workflow from the profile gate instead of copying the first device's private
state:

1. Assign a new `deviceId`, `deviceCode`, and `profileId`, verify the visible Codex client
   account and ChatGPT web account pair, and keep the pair as non-secret
   aliases.
2. Use the same setup sequence and security baseline, but allocate a distinct
   local port/root, Owner credential, Named Tunnel, hostname, and tunnel
   credential. Name the public endpoint `devspace-mcp-<deviceCode>.<domain>`.
   The Cloudflare zone/account may be reused when the user owns it.
3. Authorize the connector from the second ChatGPT account. A connector that
   is visible in one account is not proof that the other account is authorized.
4. Run the complete local/public/auth/metadata/tunnel/connector matrix for the
   new profile. Do not mark the profile ready because the first profile is
   healthy.
5. If the user deliberately chooses a shared backend, record
   `shared-backend` in the topology field, list every ChatGPT account that can
   invoke it, and state that all of them share the same DevSpace roots and
   blast radius. Do not call that arrangement isolated or tenant-safe.

Do not synchronize `~/.devspace/auth.json`, `.cloudflared` credential files,
browser profiles, cookies, OAuth tokens, or clipboard values through Git,
Nutstore, iCloud, screenshots, or a devrules handoff. A new device performs a
fresh secure credential bootstrap or uses its own approved encrypted store.

## Failure And Recovery Matrix

| Symptom | Root-cause boundary | Recovery |
| --- | --- | --- |
| Random tunnel URL expires or changes | Anonymous/temporary provider lifecycle | Stop using it as a stable connector; reset `publicBaseUrl`, choose a user-owned Named Tunnel, and reverify. |
| `npx cloudflared` hangs | Installer/download path, not DevSpace | Stop the unchanged attempt and use the official pinned release artifact. |
| Local `/healthz` fails | DevSpace process, port, build, or local config | Run `doctor`, inspect the exact server process/port, repair the local cause, and rerun the local probe. |
| Local works but public `/healthz` fails | Cloudflare hostname, DNS, connector, or service route | Read back the exact account/hostname/service and tunnel connection; do not change DevSpace auth first. |
| Public `/mcp` returns 401 | Expected DevSpace Owner approval gate | Treat as positive transport/auth evidence; approve only an intentional client. |
| Public host returns 403/host error | Stale `publicBaseUrl` or derived allowlist | Save the origin-only URL, restart DevSpace, and verify allowed hosts. Do not use `*` as a shortcut. |
| `open_workspace` returns `Path is outside allowed roots` | The requested path resolves outside the running profile's `allowedRoots` (including `~` resolving to the home directory) | Read `devspace config get`, pass an absolute project path under a matched root, or rerun the ChatGPT branch of `init --force` with the smallest approved root. Do not widen to `/` or the whole home directory. |
| The connector description still says “test only” after roots were expanded | Connector presentation metadata is stale; it is not the live filesystem policy | Trust the running config and an actual `open_workspace` readback, then refresh the connector label/description through the visible UI if needed. |
| DevSpace returns an internal error after a root/config change | The generic error does not identify whether transport, path validation, or application handling failed | Check local/public health, MCP 401, OAuth metadata, and a fresh `cloudflared` readback; correlate the failed request with privacy-safe server diagnostics before selecting a repair. Restart a task-owned server/tunnel process only when evidence identifies that layer, then re-read the matrix. Do not infer a transport failure or rotate credentials from the generic error alone. |
| QUIC path fails but HTTP/2 connects | Network transport degradation | Keep the fallback only with an explicit degraded status and fresh public verification. |
| `cloudflared` pre-checks pass but edge registration/TLS still fails | The pre-check used a different path or only proved reachability; the active TUN/fake-IP/proxy chain still breaks the real connector | Preserve the conversation. Try a process-scoped proxy or an exact tunnel-edge direct/real-IP rule, read back the merged client config and live chain, then require fresh registration plus the full local/public/auth/MCP matrix. Never disable the global TUN as the first test. |
| Cloudflare account/zone is unexpected | Identity or browser-session mismatch | Stop all writes, re-read visible account/zone, and resume only from the exact target. |
| Dashboard click goes to the wrong page | Stale browser observation or dynamic DOM | Verify no unintended mutation, refresh state, and use current semantic landmarks. |
| Dashboard says `Down` while local/public probes succeed | Stale UI or delayed metrics | Reload the exact tunnel page and compare a fresh `cloudflared` identity/connection readback; do not rotate a credential on stale evidence. |
| ChatGPT has Developer Mode but no `Create` | Plan/workspace capability boundary | Return `blocked_chatgpt_capability`; do not misdiagnose the endpoint. |
| `devspace init --force` finishes without an Owner password | The setup selected Coding Agents only; ChatGPT setup was skipped | Re-run with ChatGPT selected (or both), keep the existing roots/URL, and let the user copy the password from their own terminal. Use `config set publicBaseUrl` for URL changes instead of forced init. |
| Owner password is rejected | Stale clipboard, copied label/whitespace, wrong local profile, or a different `auth.json` | Stop repeated guesses. Re-open the exact profile's authorization page, let the user recover/rotate the credential through a secure local path, and re-run OAuth. Never print or compare the secret in Agent-visible output. |
| OAuth page closes after approval | Normal authorization-code callback completed | Inspect the connector detail for connection time, endpoint URL, and OAuth mode; do not treat the temporary tab's closure as failure. |
| Connector has no logo | Optional presentation metadata was skipped or the PNG failed the UI limit | Keep the connector functional; retry only through the visible upload control with a secret-free PNG and verify the image in the detail card. |
| MCP scan sees an unexpected tool | Server/tool surface or connector trust problem | Stop authorization, inspect the advertised tool list and DevSpace config, and narrow the surface before continuing. |
| Two devices/accounts need “the same setup” | Confusing procedure reuse with endpoint sharing | Reuse this workflow, allocate a new profile and endpoint by default, and record shared-backend acceptance only when explicitly chosen. |
| A browser page disappears before the user can finish | Page ownership or premature finalization | Preserve the user/handoff page, re-list pages, and resume from visible state; conversation end is not cleanup authority. |
| Shared devrules source is dirty and behind | Multi-device source safety boundary | Create/retain the source checkpoint; do not reset, force checkout, or overwrite. Reconcile only when the source-safety gate proves it safe. |

For every blocked or failed gate, report the exact protected action, the
remediation owner, the new evidence required before retry, the unaffected work
that may continue, and the terminal unblocking condition. Never retry an
unchanged attempt from a blocked state.

## Handoff And Cleanup

The normal handoff is session-bound unless the profile explicitly selected a
LaunchAgent or another service owner. Record `profileId`, non-secret
process/session references, persistence state, and the public origin; never
record the tunnel token, Owner password, OAuth value, or browser storage. A
persistent service is still one profile's owner and must be stopped or rotated
through that profile's lifecycle.

To stop a temporary setup:

1. Stop the task-owned DevSpace and `cloudflared` processes through their
   process/session owners.
2. Clear the local public origin without regenerating credentials:

   ```powershell
   node dist\cli.js config set publicBaseUrl null
   ```

3. Re-run `node dist\cli.js doctor` and confirm the server no longer advertises
   the public origin.
4. Remove the Cloudflare hostname/DNS route or Named Tunnel only after a fresh
   identity readback and explicit destructive-action authority. Do not delete a
   tunnel merely because its local process is currently stopped.

For a profile rotation or decommission, use this order:

1. disconnect or revoke the ChatGPT connector authorization for that account;
2. stop the profile's DevSpace and tunnel owner, including its LaunchAgent if
   present;
3. rotate or revoke the Owner credential and tunnel credential through their
   secure authorities, recording only the resulting status;
4. remove the exact hostname/route only after confirming no other profile uses
   it; and
5. rerun the profile matrix to prove that the old endpoint is no longer
   reachable or authorized.

Never rotate a shared tunnel token or delete a shared hostname as if it were a
single-profile cleanup. Enumerate consumers first and use a replacement
endpoint when another profile still depends on the resource.

## Non-Secret Run Record

When a durable handoff is required, record only:

- repository identity and the exact local port;
- `deviceId`, opaque `profileId`, logical Codex/ChatGPT account aliases, and
  the selected topology (`isolated-profile` or `shared-backend`);
- Cloudflare account/zone logical identity, tunnel name/ID, hostname, and
  service target;
- allowed roots and persistence owner (`session`, `launch-agent`, or another
  named service manager);
- workspace path status and the matched allowed root for any project opened by
  the connector;
- `cloudflared` version and transport status;
- DevSpace public-origin status and verification timestamps;
- ChatGPT connector status: `verified`, `blocked_chatgpt_capability`, or
  `not_attempted`;
- transport/trust statement: encrypted in transit, Cloudflare TLS termination,
  and OpenAI request/result visibility are recorded separately;
- process/session references and cleanup owner;
- the remaining risk, especially session-bound uptime or degraded transport.

Never record tunnel tokens, API tokens, Owner passwords, cookies, auth files,
browser storage, raw clipboard values, or unredacted provider screenshots.

## Lessons Learned From The Reference Setup

The following observations are preserved because they prevent common wrong
turns on the next run:

- A random `lhr.life` URL obtained through an anonymous localhost tunnel was
  not user-owned, was transient, and terminated TLS at a third party. It was
  useful only as a diagnostic experiment and was removed from `publicBaseUrl`.
- The stable path required re-authenticating to the Cloudflare account that
  actually contained the user's active zone. A domain shown in a remembered
  tab or another account is not target evidence.
- Once DevSpace was initialized, `init --force` was unnecessary for changing
  the endpoint. The safe operation was `config set publicBaseUrl <origin>` plus
  a server restart; forced init is reserved for intentional setup regeneration.
- When `publicBaseUrl` is empty, the current CLI defaults the first setup
  choice to Coding Agents. That path intentionally skips the ChatGPT prompts
  and does not print an Owner password. Selecting ChatGPT (or both ChatGPT and
  Coding Agents) is required when the user needs the approval page or the
  password reprinted; an existing `auth.json` keeps the current token.
- The browser clipboard and the system clipboard were different control planes.
  Secret handoff must stay in the controlled browser/process path and must not
  be printed to discover which clipboard is active.
- Cloudflare's Dashboard is a dynamic application. A stale node reference can
  land on an unrelated page; fresh state plus semantic landmarks are more
  reliable than selector retries.
- An official portable `cloudflared` binary was a reliable fallback after the
  `npx` download path hung. The binary belongs outside the repository and its
  version should be read back.
- The tunnel could register several QUIC connections while one UDP path failed
  and HTTP/2 became the fallback. That is a degraded transport observation, not
  proof that all network paths are healthy.
- The ChatGPT account could expose Developer Mode while the current Plus UI
  still lacked an Apps/MCP creation entry. The local endpoint was healthy, but
  connector creation remained a plan/UI blocker. The old Plugins directory was
  not a substitute.
- The current custom-connector flow can be reached from the ChatGPT settings
  Plugins/Apps surface even when the legacy directory is visible. A successful
  OAuth callback is evidenced by the connector detail's connection time and
  expected endpoint; the temporary authorization tab may close automatically.
- A generated 256×256-or-larger, secret-free PNG is optional presentation
  metadata. Verify the uploaded image in the connector detail rather than
  inferring success from the file picker alone.
- A healthy local server, a healthy tunnel, and a connected connector are three
  different claims. In particular, a stale Dashboard `Down` label must be
  reconciled with a fresh tunnel identity/connection readback before any token
  rotation or route change.
- A tunnel failure can be caused by a co-located TUN/fake-IP/proxy path even
  while the local DevSpace server and Cloudflare dashboard look healthy. The
  safe repair is process-scoped egress first; when that is unavailable, a
  narrowly targeted tunnel-edge direct/real-IP rule can preserve the global
  conversation route. A pre-check that passes without a registered connector
  is not acceptance evidence.
- The endpoint readiness proof must include the actual application oracle. For
  DevSpace, a fresh public `healthz`/OAuth/unauthenticated MCP matrix plus a
  real `open_workspace` or equivalent tool readback is stronger than a running
  `cloudflared` process or a Dashboard status label. Keep the rule match,
  packet path, physical-interface claim, and application result separate.
- A successful MCP connection can still reject `open_workspace` when the
  configured root is only a disposable test directory. The concrete absolute
  path and the running `allowedRoots` readback are the authority; `~` is not a
  project selector.
- The safest multi-device repeat uses the same procedure with a new profile and
  endpoint. Reusing one hostname or tunnel across different ChatGPT accounts
  shares the DevSpace root and blast radius; it is a topology decision, not a
  convenience setting.
- A macOS LaunchAgent can provide reboot-safe uptime when explicitly selected,
  but its plist and scripts must reference protected secret paths and never
  contain credential values. This changes availability only; it does not make
  provider-visible data end-to-end private.
- A public protected-resource metadata 404 was a separate compatibility signal;
  it did not negate the successful health, 401, and authorization-server
  probes, but it prevented an unconditional claim of ChatGPT compatibility.
- The reference setup initially ran session-bound processes; a later explicit
  macOS persistence choice may use per-user LaunchAgents. In either mode,
  process state and public reachability must be read back independently.

## When Not To Use This Workflow

- Use `cloudflare-project-operations.md` for Workers, Pages, storage, routes,
  migrations, deployment, or rollback that is not part of exposing DevSpace.
- Use `codex-browser-execution.md` for ordinary browser navigation or testing
  without a local MCP/tunnel lifecycle.
- Use the relevant production/release and security workflows before exposing a
  production or customer-facing service. This workflow is for a local
  development control plane, not an Internet-facing production deployment.
- Use a temporary-tunnel smoke-test branch only when the user explicitly accepts
  its unowned, ephemeral, and provider-terminated security boundary.

## Official References

- [DevSpace setup guide](../docs/setup.md)
- [DevSpace security guide](../docs/security.md)
- [DevSpace gotchas](../docs/gotchas.md)
- [Cloudflare Tunnel setup](https://developers.cloudflare.com/tunnel/setup/)
- [Cloudflare Tunnel routing](https://developers.cloudflare.com/tunnel/routing/)
- [Cloudflare published applications](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/)
- [Cloudflare Quick Tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/)
- [Cloudflare `cloudflared` releases](https://github.com/cloudflare/cloudflared/releases)
- [OpenAI MCP apps and developer mode](https://help.openai.com/en/articles/12584461-developer-mode-apps-and-full-mcp-connectors-in-chatgpt-beta)
- [OpenAI Apps and data controls](https://help.openai.com/en/articles/11487775-connectors-in)
- [OpenAI app security and compliance](https://help.openai.com/en/articles/11509118-admin-controls-security-and-compliance-in-connectors-enterprise-edu-and-team)

Last updated: 2026-09-06
