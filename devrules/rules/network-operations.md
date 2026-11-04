---
description: Stable safety and evidence rules for proxy, VPN, DNS, TUN, egress, and network-performance work.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: project
side_effects: local
maturity: validated
evidence_basis: scripts/network-troubleshooting-selftest.mjs
review_after: 2026-12-19
escape_condition: No network configuration or network-diagnostic branch is involved; an isolated task-local retry grants no shared network mutation.
escape_scope: rule-applicability
---

# Network Operations Rules

These rules apply to network troubleshooting and configuration work. The
network module is a reasoning and documentation layer; it does not grant
permission to change a provider, install a VPN, expose credentials, or make a
background connection.

## Three hard gates before touching network state

These rules are deliberately plain because a network test can kill the
conversation that is trying to run the test:

1. **Network is the last hypothesis.** One timeout, one reconnect, one HTTP
   error, one model-location error, or one slow request is not proof that the
   device network is broken. First make a bounded retry of the same operation
   and inspect task-local code, CLI/session state, authentication, account,
   model, runner, lease/artifact state, provider state, and transient external
   state with read-only evidence. Only a persistent, reproducible failure
   after those causes are ruled out may promote network to the primary
   hypothesis.
2. **The current conversation must stay alive.** The route carrying the
   active Codex/ChatGPT Desktop conversation is a protected dependency. A
   test that can disconnect it is not a valid test, even if it might prove a
   route. During another task, do not toggle TUN/VPN or system proxy, reload
   Mihomo/Clash, change DNS, rewrite subscriptions/overrides, or switch a
   live group/dialer. If the test cannot be isolated to a child process/profile
   or a genuinely independent control channel, do not run it; stop and report
   the network as unverified.
   When the failing service is itself the conversation's connector or tunnel,
   use a control-plane-preserving bypass first: a process-scoped HTTP/SOCKS
   egress, an isolated child profile, or an exact destination rule owned by the
   client. Keep TUN/VPN, the system proxy, the active group, and unrelated DNS
   policy unchanged. A target-domain rule is a last resort and must be backed
   by a merged-config readback, an independent rollback path, and an explicit
   user-authorized network task; it must never become a global route change.
3. **The task must remain the same task.** A creative, frontend, coding, or
   model task does not become a network-maintenance task because one substep
   failed. Pause only the blocked action, preserve its inputs and artifacts,
   solve the smallest proven prerequisite, and rerun the same action. Do not
   optimize routes, rewrite the workflow, change content, or start unrelated
   cleanup. If the prerequisite is still blocked, report the exact resume
   point instead of expanding the branch.

## Control-plane and task-boundary protection

Network state is shared, high-blast-radius state. It is never an incidental
dependency repair for a creative, frontend, coding, or model task.

1. Freeze the caller task, its current stage, and its known-good network
   baseline before opening a network diagnostic branch. A branch may inspect
   status, logs, merged configuration, and route evidence; it must not silently
   become a network migration project.
   A proven shortest stable path is the baseline, not an invitation to
   “optimize” by changing nodes, chains, or global settings; optimization
   requires an explicit measurable target and a reversible experiment.
2. Treat the active Codex/ChatGPT Desktop conversation and other user sessions
   as the control plane. Do not reload Mihomo/Clash, toggle TUN/VPN or the
   system proxy, rewrite DNS, edit a subscription/override, or switch a live
   group/dialer while an unrelated task is in progress.
3. For provider A/B or model preflight tests, prefer a process-scoped proxy or
   isolated child CLI/profile. Never use a global route mutation to prove a
   hypothesis about a child request.
4. Only an explicitly requested standalone network task may change an owned
   live configuration, and only when the active conversation is not the test
   target and an independent control/restore path exists. Before that change,
   record the final merged baseline, the single hypothesis, expected
   pass/fail evidence, exact rollback, and the control-plane preservation
   plan. Exercise the independent restore path before applying the change: a
   saved rollback script that can only be invoked through this conversation is
   not an independent path. Do not force-stop or restart the proxy client or
   core carrying the conversation merely to load an override. Do not combine
   the change with an active creative or frontend call.
5. If a permitted change causes reconnects, traffic loss, or control-plane
   instability, stop all exploration and restore the exact pre-change state.
   Verify the control plane read-only before resuming; never keep changing
   routes while the conversation is disconnected.
6. When the branch's oracle passes, return to the caller's exact blocked stage.
   When it does not, preserve parent artifacts and report the blocker and
   resume condition instead of continuing into adjacent infrastructure work.

## Control-plane-preserving bypass contract

If a network service carries the active conversation, the goal is to repair
that service without first cutting the route that carries the repair dialogue:

1. Capture a content-free baseline for the local service, public endpoint,
   authentication challenge, external metadata, tunnel identity, and current
   route/chain. Record one hypothesis, one target, and one rollback reference.
2. Prefer a process-scoped proxy or child profile. If that is unavailable, use
   the smallest exact destination class (for example, the tunnel provider's
   edge domain) with real-IP DNS when the client uses fake-IP. Do not disable
   the TUN, system proxy, or current group to create a control variable.
3. Read back the final merged client configuration and the live connection
   chain after the change. Source YAML, a configured local port, a dashboard
   timer, or a connectivity pre-check alone is insufficient.
4. Require the application-level oracle and a bounded stability window. For a
   DevSpace connector this is the local/public health, OAuth metadata, expected
   unauthenticated MCP `401`, fresh tunnel registration, and one real
   `open_workspace` or equivalent tool call.
5. If the scoped change causes conversation reconnects or traffic loss, stop
   exploration. Restore the exact pre-change state through the independent
   control path, verify read-only, and do not continue route experiments while
   the conversation is disconnected.

This contract separates four claims: rule selection, packet capture path,
physical-interface bypass, and application availability. A direct rule proves
only the first until the live chain and application oracle prove the rest.

## Evidence and ownership

1. Diagnose in layers: host connectivity and VPN state, client/runtime state,
   subscription and override composition, DNS/rule order, selected chain, and
   observed egress. A dashboard timer, a local proxy port, or a configured
   script is not proof that the device traffic is tunneled.
2. Read the final merged runtime configuration and live connection evidence
   after reload. Source YAML/JavaScript alone is not an acceptance proof.
3. Preserve the user's subscription and unrelated overrides. Make the smallest
   reversible change that tests the current hypothesis; do not rotate nodes,
   rewrite all DNS, or enable a global proxy merely to hide an unknown cause.
   A requested country outcome or a reference to an endpoint inventory does
   not by itself authorize a new proxy object or a new external egress chain.
   First inspect the active subscription, its existing nodes and selected
   chain; use a policy-only override that refers to those nodes when it can
   satisfy the request. Introduce a credential-backed endpoint only when that
   topology is explicitly requested and its role, scope, and effect on
   unrelated traffic are clear.
4. Disable or unregister an obsolete override before deleting it. Delete only
   after ownership, replacement behavior, and rollback evidence are explicit.
5. Separate transport proof from application eligibility proof. A successful
   TLS/HTTP response, OAuth response, model list, or HTTP `404` proves
   reachability only; it does not prove that a provider will permit a model or
   agent operation.
6. A measurement belongs to the environment it was taken in. A reachability
   result collected while the capture path was broken describes that broken
   state, not the network; re-measure after the repair before promoting it to a
   fact, and label each observation with the state it was collected in. The same
   target can measure reachable and unreachable on one device at different times
   without either result being wrong.
7. Classify a non-success response before treating it as a fault. A
   bot-management challenge, and an authorization requirement returned to an
   unauthenticated request, both prove the route reached the service; a
   provider-side location or reputation rejection does not. Only the last is a
   routing concern, and only the last may justify changing an egress. Read the
   response headers and the body marker rather than the status code alone.
8. Keep process attribution separate from symptoms. No crash dump and a log
   ending abruptly can justify investigating an external termination, but
   temporal overlap with an Agent session does not identify the actor. Require
   an exact command, process/audit event, or other direct evidence before
   assigning cause; otherwise report it as unresolved.

### Configuration authority across instances

Treat a host configuration file, a workload-mounted file or ConfigMap, and a
chart/operator template as distinct instances unless the deployment graph proves
they are linked. A matching filename or current text does not show which
instance the running core consumes. Classify each relevant instance as the
authoritative input, a generated projection, or an independent instance; require
parity only where the intended policy is actually shared.

Change the authoritative owner, not a generated projection that a controller
will overwrite. Use a unique anchor and expected match count; render/reconcile
and compare only the intended semantic fields, preserving unrelated
configuration. If policy is intentionally duplicated across independent
instances, make a bounded change in each owning source and verify the rendered
values.

A ConfigMap update alone proves neither that the consuming workload mounted the
new data nor that Mihomo reloaded it. Verify the actual workload/mount and its
reload mechanism; use the owning platform's controlled rollout only when the
application needs one. Then read back the live merged config, provider load
status, and a representative rule match before claiming the change took effect.

## Policy plane and subscription data plane

Keep the routing policy separate from the subscription and node data that
executes it:

- **Policy plane:** stable traffic classes and their required outcomes, such as
  domestic/local `DIRECT`, ordinary overseas through the current airport/front
  path, large static assets through that same front path, and identity-sensitive
  AI through an eligible static egress chain.
- **Subscription data plane:** the current subscription, nodes, proxy groups,
  and front candidates. It may change without changing the policy classes.
- **Static-egress authority:** the user-authorized credential/reference that
  supplies the concrete residential/static endpoint. It stays outside this
  repository and is not inferred from a node label or a country name.

A node or subscription switch must not silently replace the policy. Prefer a
single stable include, module, or override attachment that is automatically
reapplied to every eligible subscription. If the client only supports a
subscription-bound override, verify that the binding is present after every
eligible subscription switch; a rule attached to one profile or one current
subscription is not decoupled. A named AI/static node may be a concrete chain
target required by the client, but it is not a second subscription and must not
force unrelated traffic through it.

The minimum route contract is:

| Traffic class | Required path | Acceptance evidence |
| --- | --- | --- |
| domestic, local, or private | `DIRECT` | exact rule match, direct DNS/connection log |
| ordinary overseas | current airport/front path | live group and connection log |
| identity-sensitive AI | current front path -> authorized static egress | live chain plus fresh egress check |
| large static asset | current airport/front path | exact host rule and front-group match |

If the authorized static egress cannot be constructed or verified, fail closed
for the identity-sensitive class and report it as unverified. Do not silently
fall back to the airport, `DIRECT`, another country, or an unapproved node and
then claim the static egress contract passed.

Apply this contract to TCP and UDP separately. In Mihomo, a UDP request whose
selected proxy cannot carry UDP may continue to a lower rule, even when the
proxy group itself has no fallback. For protected AI hosts, either verify that
the static endpoint carries UDP and enable it on the node, or place a targeted
UDP `REJECT` rule before the static route and any ordinary airport rule. Check
fresh browser TCP and QUIC/UDP connections against the intended chain; a TCP
IP check alone does not establish the browser's complete route.

### Claude: fixed final egress, flexible front transport

For the user's explicitly selected Claude policy, the final egress must remain
the existing authorized US static IP, not merely any US node. This is a user
policy, not a claim about Anthropic's universal eligibility requirements.

- Airport/front nodes and subscriptions may fail over automatically, provided
  every Claude request still traverses that same authorized static endpoint.
  Do not pin the front node or its country to enforce final-egress stability.
- Static-endpoint failure, timeout, failed authentication, expiry, or an
  unverified final IP must stop Claude traffic until that same exit is repaired
  and verified. Never bypass the static hop with `DIRECT`, an airport-only
  route, another static IP, or a temporary/bootstrap/emergency exit. A country
  match or successful connectivity check does not authorize replacement.
- Apply the policy to Claude login, web conversations, API and attachment/
  content hosts, including `anthropic.com`, `claude.ai`, `claude.com`,
  `claudeusercontent.com`, `claudemcpclient.com`, and `claudemcpcontent.com`.
  Verify additional hosts from actual requests. Keep protected rules ahead of
  ordinary subscription/GEOIP rules; reject protected UDP before those rules
  unless UDP is independently proven to use the same final static exit.
- Keep watchdogs, automatic repair, subscription refresh and profile changes
  within this boundary. They may repair or replace front transport, never
  replace or skip Claude's final static exit without a new explicit user
  decision. Do not apply another service's bootstrap bypass to Claude.
- Verify merged policy, a fresh Claude connection chain and the final IP, plus
  an isolated static-hop failure case that cannot fall through to another
  exit. Store concrete IPs and credentials only in their device-private owner.
  Rule-mode/TUN checks are not an OS kill switch: if capture is stopped or
  bypassed, report coverage as unverified and do not continue Claude use over
  the bare network. Claim protection during proxy shutdown only after an
  independently verified device-level blocking mechanism exists.

## Traffic classification

Use the observed request's purpose rather than a keyword-only global proxy:

- identity-sensitive AI login, conversation, model API, and risk-control
  traffic may use an egress class that has passed the provider-specific
  eligibility check (often a static residential egress through a real
  airport/front proxy) when the user has authorized that credential source;
- domestic APIs and local/private ranges stay `DIRECT`, and their exact rules
  must precede broad AI rules;
- installers, updates, model files, and other large static assets should use
  the ordinary airport/front path when the residential path is bandwidth
  constrained; an exact host rule must precede a broad suffix rule;
- ordinary overseas traffic uses the user's normal airport path; this is not
  evidence that every connection should use the residential path.

The chain is conceptually:

```text
device -> selected airport/front node -> static residential proxy -> service
```

The front group must be derived from the current subscription or verified
group, not from a provider-specific hard-coded name. Filter pseudo-nodes such
as traffic, expiry, reset, plan, and website entries.

## Service-specific egress eligibility

- Egress quality is a property of `service + account + operation + egress +
  time + client/session`, not of a country name or a node label. “Clean IP” is
  a provider-specific, time-varying observation, not a universal node class.
- When authentication and model discovery succeed but the requested operation
  returns a location, abuse, reputation, or eligibility rejection, classify it
  as `upstream_route_eligibility`. Do not misclassify it as missing login,
  quota exhaustion, or a reason to rotate accounts.
- Prove that classification with the same account, model, runner, auth policy,
  request class, and bounded preflight while varying only the egress. Read the
  selected chain and live connection evidence for both sides.
- Do not persist a country-specific route from one successful comparison. Keep
  the result as a provider-specific route class and revalidate after material
  subscription, egress, client, account, or provider changes.
- If both candidate egresses fail, stop changing countries and inspect the
  provider operation, CLI/session layer, orchestration/lease state, and local
  contract instead.

## Tunnel and client boundaries

- Desktop baseline: rule mode with TUN enabled and system proxy disabled when
  TUN is stable. TUN is a traffic-capture mechanism, not a residential-egress
  selection. If TUN is incompatible, use the explicitly justified system
  proxy or scoped CLI variables instead. Force-killing the desktop client is
  not a DNS repair; a TUN start can then fail with `missing interface address`.
  Recover from the UI (dismiss the dialog, turn TUN on), not with another kill.
- Android: the UI or core process is insufficient. Require the target
  `VpnService`, `VPN CONNECTED`, a `tun0` interface, and a default route (or
  equivalent current evidence) before claiming system VPN coverage. A
  dashboard IP check may use a different route.
- iOS: verify the system VPN state and the underlying-proxy relationship; do
  not import a desktop file path or TUN conclusion mechanically.
- A mobile subscription is data-plane input, not the policy authority. Prefer a
  stable include/module/override layer that survives subscription changes. A
  subscription-bound JavaScript override is acceptable only when the client
  reapplies it to every eligible subscription and the final merged config is
  read back after switching; one-profile-only attachment does not satisfy the
  decoupling contract. Verify the actual client behavior and current UI/version
  before relying on either pattern.

### TUN runtime durability and the config/runtime divergence

A client's source file is a request, not an observed state. After any restart,
resume from sleep, subscription reload, or override change, the capture path
must be re-read from the running core before it is treated as working.

- **All runtime indicators must agree.** The runtime switch is on, automatic
  route installation is on, the runtime address list is non-empty, the device
  interface actually carries that address, and the route table carries entries
  for it. A device that exists and counts packets while its address list is
  empty and automatic routes are off is a shell: the interface is visible,
  traffic may even be counted, and nothing is captured. The runtime switch
  alone is never proof of capture.
- **Two observations are not failure evidence.** The runtime interface name
  differing from the configured name is normal, because the core allocates an
  interface index per start. A system identity/continuity daemon holding tunnel
  units is normal operating-system behavior, not a capture conflict. Treating
  either as the fault sends the diagnosis in the wrong direction, and both have
  cost real time in the absorbed cases.
- **A partial settings write may not be able to rebuild the capture path.** If
  the writable settings object does not carry the address/prefix field, the path
  can be re-enabled with every other value correct and still come up with an
  empty address list. Prefer a full merged-configuration reload through the
  client's control channel, then re-read the runtime object together with the
  interface and the routes. A settings echo is not a repair.
- **A resume-driven rebuild is its own failure mode.** Some clients recreate the
  capture device after a sleep/wake or device-loss event and come back with
  defaults: automatic routing off, the address list empty, the stack replaced,
  and the MTU reset. Record the resumed state separately from the configured
  state; the divergence itself is the evidence.
- **Enumerate control sockets by time and probe each one.** Interface indices
  and temporary control sockets are per-run artifacts. A stale socket from an
  earlier run answers for a dead or superseded core and silently misdirects
  every later readback. Take the newest, then confirm core identity before
  concluding anything from it.

### Mobile shortest-path evidence

- A `DIRECT` rule (and a client's `skip-proxy` equivalent) proves only the
  selected rule-engine action. It does not prove that the application bypassed
  TUN, an iOS local HTTP proxy, or the system VPN, nor that packets used the
  primary physical interface. Keep these claims separate: rule action, system
  capture path, physical-interface bypass, and upstream egress.
- For a mobile shortest-path or domestic-performance complaint, use the same
  application, host, request and timing bounds in a direct control and a VPN-on
  candidate. Read back system VPN state, the application/local-listener path,
  the client's live connection chain, and the observed egress. If the VPN-on
  request still shows a loopback/local proxy or tunnel path, report
  `engine-direct / physical-bypass-unverified`; do not call domestic traffic
  physically direct from a rule match alone.
- Domain rules do not create kernel route exclusions. IP exclusions require
  resolved real IPs plus verified DNS, IPv6 and client semantics. Test a small
  bounded set one change at a time; do not bulk-import a full geolocation CIDR
  list or a synthetic fake-IP pool into a mobile tunnel. If a route experiment
  breaks the packet tunnel, restore the exact known-good snapshot before any
  further optimization.

### iOS/Shadowrocket policy-module boundary

- Explain the policy as four traffic classes: domestic/local direct, ordinary
  overseas through the selected airport, OpenAI through the front path to the
  chosen UK exit, and explicitly selected other AI services through the same
  front path to the chosen US exit. Country choices are user policy, not a
  universal default. Keep one module and symmetric exit objects; do not add a
  second intermediate node merely for one country or select a static exit as
  the everyday global airport.
- Verify service coverage by hostname, not app name. Gemini web rules alone
  do not cover Antigravity/Code Assist. Compare the desktop and mobile service
  maps, including explicitly required endpoints, before declaring parity.
  Keep X/Twitter on the ordinary airport unless the user requests otherwise;
  `x.ai` and `x.com` are different service boundaries.
- Keep a stable, rule-only global module above the replaceable subscription
  data. A visible static/AI node is a real chain target, not a virtual policy
  node or a second subscription; its proxy-through/dialer must resolve to the
  built-in active `PROXY`/front group or a dynamically derived equivalent.
- For a VPN-on domestic-latency regression, `DIRECT` proves only rule
  selection. After the same-request A/B and DNS checks, a client-supported
  `tun-excluded-routes` (or equivalent) experiment may prove physical bypass
  for verified domestic IPv4 prefixes. Keep its source, size and reload
  evidence outside the shared template; do not treat a domain rule as a kernel
  exclusion.
- If IPv6 exclusions are not independently verified, preserve the tested
  `ipv6=false` and `prefer-ipv6=false` baseline (or record the explicit IPv6
  experiment and limitation). Preserve tested system/direct DNS settings and
  require the final four-class matrix before removing duplicate temporary
  entries.

### Proxy-only transport and update-source drift

- A repeated failure for ordinary overseas traffic after policy and chain
  readback is a transport signal, not a reason to send that traffic through an
  identity-sensitive static/AI route. Keep domestic `DIRECT` and AI/static
  egress classes unchanged.
- Inspect every file-backed update source and the final merged configuration.
  A stale source can silently restore removed proxy groups or dialer targets
  after a reload, making a fixed module appear ineffective. Keep rule policy
  separate from subscription node data and verify the post-reload composition.
- When fresh proxy-path evidence shows repeated QUIC/UDP transport stalls, a
  client-supported proxy-only control such as `block-quic=all-proxy` may be
  tested as one reversible variable. Verify its effect after reconnect; do not
  make a global UDP/443 rejection or fallback route the default repair.
- Compare the same cold-start request before and after the control, including
  bounded success/failure counts and transport errors. A passing sample is
  time- and node-specific evidence, not proof of permanent service or node
  fitness.

### Health-check pacing and connection storms

- Client-generated probe and retry traffic is part of the fault budget on a
  lossy path. Before adding groups, startup tests, or short intervals, count
  the periodic probes the config will generate (`groups x checks/interval`
  plus failure-triggered full-group re-checks) and treat that volume as load
  the worst path must carry.
- Change pacing only after observing excessive probe load. Choose interval,
  timeout, failure threshold and supported hysteresis against measured
  handshake behavior and acceptable detection lag; verify failure and recovery
  after each bounded change. Disabling a startup sweep or raising every value
  is not a universal repair.
- Resolve the actual group type, provider health-check owner and selection
  behavior before changing `lazy`. Check scheduling, node health and selected
  traffic are distinct; a non-lazy interval does not guarantee failover or
  restored application traffic. Measure the intended recovery boundary without
  increasing unused-group load unnecessarily.
- A subscription switch under a subscription-independent override chain is
  not an A/B test of the provider. Read the final merged config and identify
  the actually selected chain before interpreting "same failure after
  switching".
- "Another device works" is route evidence only from a device on the same
  network path at the same moment. Cellular or a different egress proves a
  different path, not this one.
- Collect reachability evidence with spaced repeated by-IP probe rounds split
  across destination classes; do not run parallel TCP sweeps as evidence —
  they contaminate the measurement and can trip rate limiting. Judge DNS
  upstream reachability per protocol and port (UDP 53 and DoH TCP 443 can
  differ on the same IP).
- Treat "all nodes timeout at once" as an overdetermined presentation, not a
  diagnosis. Before touching pacing, nodes, or subscriptions, run the cheap
  ordered differential: core/helper liveness (the privileged helper outlives
  the GUI app and proves nothing), direct path with proxy bypassed, TCP
  reachability of the subscription's shared entry hosts, then per-node delay
  tests via the API socket, then log taxonomy. A subscription whose nodes
  terminate on one or two entry hostnames converts any entry-level outage
  into simultaneous all-node failure; entry reachability is a resilience
  metric, and entry SPOF is provider-side — document it and keep a second
  active subscription instead of rotating nodes.
- Health checks with a non-2xx `expected-status` against an auth-gated
  endpoint pass by design but are not free: every member probe on every
  interval produces runtime log noise (for example unsolicited `407 Proxy
  Unauthorized` lines) and background bandwidth. Give probe-only groups
  `lazy` so they check only while in use, prefer longer intervals for them,
  and rely on failure-triggered forced re-checks for detection. Quantify the
  unsolicited-response rate per hour before and after; log volume from
  periodic probes is not evidence about user-traffic health.
- A subscription update failure (timeout, 400/401 from a converter chain)
  with a still-working cached profile is data-plane rot, not a transport
  failure: the live traffic proves only that the last good snapshot still
  works. Record it as its own risk with an owner and a resume condition,
  read the error body to name the failing hop, and never let passing
  per-node tests or live traffic clear the staleness risk.
- While a TUN capture path is active, inventory coexisting tunnels (other
  VPN/TUN clients, tunnel daemons, mobile-Hotspot-style system network
  services) before attributing path behavior to the primary client; one
  active TUN at a time is the default, and a second tunnel is a hypothesis
  to test, not a constant to ignore.

### Local fault budget: logging, resolvers, concurrency

The core's own work is part of the fault budget on a weak path. Before adding
retries, nodes, or pacing changes, account for what the client spends by itself:

- **Logging is load.** At the most verbose level, some transports log once per
  packet rather than once per connection, so a download or a browser holding
  many long-lived connections multiplies write volume into the core's event
  loop. The presentation is a core that looks slow or unresponsive, which is
  easily misread as a network fault. Choose the level by measuring the
  composition of a real day, not by assuming.
- **The quietest level is not automatically the safe choice.** It can drop the
  per-connection line that records the matched rule and the selected node — the
  most valuable record for attribution — while saving only a small fraction of
  the total volume. Prefer the level that keeps attribution evidence and drops
  per-packet noise, and record which evidence the chosen level gives up.
- **Measure a concurrency multiplier before calling it an amplifier.** A switch
  that dials every resolved address in parallel multiplies attempts by the
  number of addresses a name resolves to, which is a property of the
  destination class. The multiplier can be large for cheap domestic
  destinations and small for the protected class, so the added load can land
  entirely on the path that is not the bottleneck. Decide from per-class
  measurement, not from the setting's reputation.
- **Count by severity, not by message text.** One fault can change its wording
  across a client upgrade while remaining the same fault, so a search for the
  previous string returns nothing and looks like a repair. Tens of thousands of
  error-severity lines above a handful of normal lines is a storm regardless of
  the words used. Report the window's first and last occurrence as the boundary,
  because the count alone does not say whether it is still happening.

## DNS and transport

- `fake-ip-filter` is an exception list. A wildcard `*` disables the intended
  fake-IP behavior and can send foreign domains to polluted or slow DNS.
  Remove the wildcard while preserving only justified local, captive-portal,
  time, or device-specific exceptions.
- `dns-hijack` captures only DNS packets that enter the TUN. An OS resolver on
  the LAN (for example the router's DHCP address) is on-link and bypasses the
  TUN, so applications receive the upstream, possibly polluted answer and dial
  a real IP. When a fake-IP desktop log shows a real public IP for a blocked
  domain, read the OS resolver **and** the TUN interface address before
  changing nodes, chains, or rules. The oracle is a fake-IP answer plus a
  live TUN, not the Wi-Fi DNS number. A public resolver such as `223.5.5.5`
  shown while TUN is on is Clash Party's managed value (`autoSetDNS`); the
  same address used as a real upstream from China pollutes blocked names.
  Keep `autoSetDNS` enabled and `originDNS` as `Empty`. Do not pin the OS resolver,
  do not disable client-managed DNS toggling, and do not enable
  `sniffer.override-destination` as a default repair: re-resolving every
  sniffed flow can deadlock Clash DNS against node dials and present as
  all-node timeouts. Do not force-kill the desktop client to repair DNS.
- Check IPv6, DNS leakage, and resolver reachability from the final runtime.
  Enable TCP concurrency or reject selected Google QUIC/UDP traffic only when
  the device evidence supports it; record the trade-off.
- Preserve the known-good mobile baseline while adding route policy. When the
  verified baseline uses `ipv6=false`, `dns-direct-system=true`, and
  `dns-direct-fallback-proxy=false`, keep those values unless a separate,
  measured experiment proves a change is needed. Do not send domestic DNS
  through a proxy as a generic fallback or replace a complete built-in client
  baseline with a reduced custom profile.
- Do not treat retry, fallback, `FINAL`, or global proxying as root-cause
  proof. Any fallback must be an explicit known product behavior with a
  bounded scope.

### Mihomo rule-provider format and payload diagnostics

A rule-provider's filename suffix does not select its parser. Mihomo accepts
`yaml`, `text`, and `mrs`; omitted `format` defaults to `yaml`. For binary Meta
Rule Set data, declare `format: mrs` explicitly and use the supported
`behavior` (`domain` or `ipcidr`). See the [Mihomo rule-provider format
documentation](https://wiki.metacubex.one/en/config/rule-providers/).

`file must have a payload field` on an MRS source is a clue that the response
may be taking the YAML parser path, often because `format` was omitted; it is
not a reason to wrap binary bytes in a fabricated `payload`. Verify the fetch
result and that the body is actually the expected MRS, not an HTML error/login
page, stale cache, or wrong endpoint. For a YAML file provider, check the
fetched document's top-level `payload`; a `payload` field in Mihomo's provider
configuration is only effective for `type: inline`.

Validate the provider with the same core version in an isolated configuration.
After any controlled reload, read back provider load status and a
representative rule match. A valid file or updated ConfigMap alone does not
prove that the live core parsed or used the rules.

### Mode, rule inertness, and the resolver self-loop

Global mode is not a stronger form of the rule list; it replaces it. The rule
list is never consulted, so every authored rule becomes inert and every traffic
class — including domestic and private destinations — is sent to the currently
selected group. "My rule edits have no effect" is the expected presentation of
this mode, not evidence of a rule defect. Confirm the runtime mode before
reviewing rule order.

Global mode also turns the core's own resolver queries into proxied traffic. If
the resolver is configured to respect the rules and its upstream is reachable
only through the proxy, resolution and proxying become mutually dependent: the
core cannot resolve a name without a proxy, and cannot use the proxy without
resolving a name. The signature is exact and cheap to read — the runtime
resolver fails for **every** name, including domestic ones, while a direct
egress delay test still passes. That pair is a self-loop, not resolver
pollution and not a dead upstream.

Test a mode change in memory first, then persist it and confirm from the runtime
readback that the mode changed, that the resolver answers again, and that rules
are being consulted. An in-memory mode change is not persistence; say so
explicitly when reporting it.

### Resolver upstream audit

An exception or fallback resolver list is not neutral configuration: it names
the destinations that matter. Audit its domain set against the traffic classes
actually in use. When that set is exactly the identity-sensitive AI class, every
resolution of those names starts an additional query on the cross-border path,
so the risk is not "the upstream is unreachable" but "an extra query rides the
unstable path and its latency stacks onto the critical one". A passing
reachability check does not clear this class of risk. Prefer a resolver upstream
that does not cross the border for the names resolved constantly, or narrow the
exception set to what genuinely needs it.

## AI CLI and artifact boundaries

- For a workflow that already authorizes file-backed token refresh, use the
  exact isolated credential store and fail closed if refresh cannot complete;
  never open an interactive Keychain/OAuth path as an implicit fallback.
- A non-empty model response is not proof that the requested artifact changed.
  Verify final response text, target-file bytes, and downstream validation
  separately.
- A timeout must release the owned process and lease before account-pool or
  capacity status is interpreted. Do not retry an unchanged attempt key or
  switch account, model, runner, or route merely to hide an unknown failure.
- Workflow/skill hash drift is a contract failure. Synchronize and verify the
  contract before invoking the model; do not use a passing exit code as proof
  that the active copies are current.

## Credentials and evidence hygiene

- Residential credentials belong to the user's existing credential authority
  (the absorbed notes used a local `IP列表.json`-style source as an execution
  input). Read them only when the user has identified the source; never copy
  values into devrules, templates, commits, logs, shell history, screenshots,
  or case records.
- Redact usernames, passwords, bearer material, private endpoints, and
  sensitive exit-IP details from diagnostics. Delete temporary mobile scripts
  and screenshots containing credentials after readback.
- A credential file is not an experience document. Preserve it in its
  approved location unless the user separately authorizes credential
  migration or deletion through its owning authority.

## Desktop feature gates with a hard bootstrap timeout

- ChatGPT Desktop / Codex (bundle `com.openai.codex`) loads post-login
  feature gates with a single bootstrap POST to `chatgpt.com`. The client
  timeout is about five seconds and does not retry except on HTTP 401.
  A timeout disables Browser Use / Computer Use even when the account is
  allowed and the exit country is already in the provider's enabled region.
- Nested airport-front plus residential egress can spend most of that budget
  on handshakes. A cold start also opens many `chatgpt.com` connections at
  once, so a lone `curl` under five seconds does not prove the desktop
  bootstrap will succeed.
- For TCP-only OpenAI web/API hosts, HTTP CONNECT to the same residential
  exit can remove SOCKS5 round-trips. Keep SOCKS5 on LiveKit/TURN hosts that
  need UDP. Large Sparkle/static downloads stay off the residential path.
- When the residential hop cannot reliably beat the five-second gate, a
  two-phase OpenAI policy is valid: the bootstrap window may use a UK
  airport node, then new connections return to the UK residential HTTP
  exit. Other AI services keep their existing US residential policy. Do
  not retarget the signed ChatGPT binary. A user-level watcher (LaunchAgent
  on macOS, logon Task Scheduler on Windows) is enough; bootstrap starts
  several seconds after the main process appears. gVisor TUN metadata may omit
  process names, so process rules are not a substitute. Follow
  `workflows/codex-desktop-openai-egress.md`. Copy-paste prompts for a
  machine without this repository: macOS
  `templates/network/codex-desktop-openai-egress/PROMPT-other-devices.md`,
  Windows
  `templates/network/codex-desktop-openai-egress/PROMPT-windows.md`.
- Inspect Clash/Mihomo through the control socket and metadata only. Never
  print residential usernames, passwords, or merged `config.yaml` secrets.

## Accumulation contract

After a resolved incident, create a sanitized record from
`templates/network/network-incident-record.template.md`. Record the symptom,
layered evidence, hypothesis, smallest change, final runtime proof, remaining
risk, and a candidate invariant. Promote a candidate into this rule, the
workflow, or a template only when it is general, repeatable, and reviewed;
keep provider- or device-specific facts in the local case record.
