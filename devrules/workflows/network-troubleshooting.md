---
description: Evidence-first network troubleshooting and configuration workflow for proxy, VPN, DNS, TUN, egress, and performance incidents.
ownership: shared
governs: agent
activation: conditional
enforcement: gate
decision_owner: project
side_effects: local
---

# Network Troubleshooting

Use this workflow when a device, application, Agent CLI, browser, or mobile
client cannot connect, is slow, reaches the wrong country/ISP, leaks DNS, or
needs a proxy/VPN/Clash/Mihomo/TUN configuration change.

The target outcome is not “a proxy is configured.” It is a bounded chain of
evidence:

```text
symptom -> layer evidence -> smallest reversible change -> reload/readback
        -> route-specific verification -> sanitized experience record
```

## 0. Three hard gates before any network side effect

This workflow must preserve the conversation that invoked it. That active
conversation is the control plane; a disconnected conversation cannot
reliably observe, finish, or restore its own network test.

1. **Treat network as the last possibility.** A single timeout, reconnect,
   HTTP error, model-location error, or slow request is not enough to change
   network state. First retry the same operation once within a bounded window,
   then check task-local code, CLI/session, authentication, account/model/
   runner, lease/artifact, provider/service, and transient external causes.
   Only a persistent and reproducible failure after those checks may enter the
   network diagnosis below.
2. **Keep the current conversation alive.** The active Codex/ChatGPT Desktop
   route is protected. Never use the current task as a reason to reload
   Mihomo/Clash, toggle TUN/VPN or system proxy, change DNS, edit a
   subscription/override, or switch a live group/dialer. A test that may
   disconnect the conversation is invalid. Run a probe only through a
   process-scoped/isolated child route or an independent control channel
   (an isolated process/profile route). If
   neither exists, stop and report `network-unverified`; do not touch global
   network configuration.
3. **Keep the parent task intact.** Freeze the exact caller phase, inputs,
   expected output, and resume point. Pause only the blocked operation. The
   side branch may solve one proven prerequisite, but may not become route
   optimization, content editing, workflow rewriting, or unrelated cleanup.
   After the side check passes, rerun the original caller operation and return
   to that exact phase; otherwise preserve artifacts and report the blocker and
   resume condition.

For a separately requested network-maintenance task, record the final merged
known-good baseline and exact restore reference, one hypothesis, one pass/fail
oracle, and an independent control/restore path before any live change. Prove
that the restore path can run without this conversation before restarting a
client or core that carries it; writing a local rollback script is only a
checkpoint. If the change causes reconnects or traffic loss, stop and restore the exact pre-change state,
verify read-only, and do not continue while the
conversation is disconnected.

### 0.1 Preserve the control plane when the failing endpoint carries it

If the service being repaired is the tunnel, MCP endpoint, proxy, or browser
route carrying this conversation, do not use a global disconnect as the first
control variable. The repair must keep the conversation alive:

1. Save the merged runtime baseline and a reversible file/settings checkpoint.
2. Try a process-scoped HTTP/SOCKS proxy, an isolated child profile, or the
   service's own per-process egress option. Keep the host TUN/VPN, system
   proxy, DNS policy, live group, and unrelated traffic unchanged.
3. If a process-scoped path is unavailable, an explicitly authorized client
   rule may target only the observed tunnel-edge domain or exact destination.
   Pair it with real-IP DNS when fake-IP is the failing layer. Do not broaden
   the rule to all Cloudflare, all HTTPS, or all traffic.
4. Read back the final merged configuration and live chain. A DNS/TCP/UDP
   pre-check can pass while the real edge registration still fails; require
   registration, public health, OAuth metadata, MCP auth behavior, and the
   original application call before declaring repair.
5. If the scoped change threatens the conversation, stop and restore the
   checkpoint through the independent control path. Resume only after a fresh
   read-only health check; never keep testing against a disconnected control
   plane.

This is a bounded bypass, not route optimization. The evidence must state
separately whether the rule matched, whether packets escaped the TUN, which
chain carried them, and whether the application completed its real operation.

## 1. Establish scope and data boundaries

Before touching a file or UI:

1. Identify device, OS, client and version, network type, affected
   application, exact failing host/operation, and whether the request is
   identity-sensitive, domestic, ordinary overseas, or a large static asset.
2. Locate the client's actual configuration and final runtime output. Treat
   subscription URLs, merged work configuration, connection logs, and mobile
   screenshots as potentially sensitive.
3. Use the existing credential authority only when the user has identified it.
   A local file such as `IP列表.json` may be an execution input, never a module
   asset. A reference to an endpoint inventory supplies data for evaluation;
   it does not select a new proxy topology. Do not echo credentials or
   unredacted endpoints.
4. Capture a reversible snapshot of the exact owned files or settings before a
   change. Do not snapshot secrets into the repository or a case record.

## 2. Diagnose by layer

Do not jump directly to a new node or a DNS rewrite. Check the layers in this
order and stop when the evidence proves a different boundary:

### A. Host and system tunnel

- macOS: inspect `scutil --proxy` and the active `utun`/TUN interface.
- Windows: inspect the user proxy state and the Mihomo/TUN adapter; use
  `curl.exe` in PowerShell when measuring HTTP behavior.
- Android: inspect the real `VpnService`, `VPN CONNECTED`, `tun0`, and the
  default route with ADB. A FlClash dashboard timer or a running core is not
  sufficient.
- iOS: inspect system VPN state and the configured underlying proxy; do not
  copy desktop TUN assumptions or paths.

### B. Client and runtime

Confirm mode, TUN/VPN switch, system-proxy switch, active subscription,
override attachment, reload/restart status, and application logs. For mobile,
an override existing in a global library is not proof that it is bound to the
current subscription.

If the client appears to have crashed or disappeared, separate a recorded
exception, a clean exit, an observed forced termination, and an unexplained
process loss. Missing crash reports or a coincident Agent session do not prove
who stopped it. Check exact tool commands and available process/audit events
before assigning an actor.

### C. Composition and chain

Inspect the final merged configuration, not only a source override:

- the front group points to real current subscription nodes;
- pseudo-nodes such as traffic, expiry, reset, plan, and website entries are
  excluded;
- the residential node's `dialer-proxy` points to that front group;
- the residential group is actually selected when residential egress is the
  intended outcome;
- repeated script application does not duplicate proxies, groups, or rules.

If the residential endpoint is unreachable directly from the current network,
the airport/front hop is a chain requirement, not a reason to enable a global
proxy or hide the failure.

### C.1 Policy, subscription, and profile are different objects

Before changing a mobile node or subscription, record the active policy
profile and the final merged rule set. Then distinguish these operations:

1. switching only the current node;
2. switching only the subscription/provider data;
3. switching the active configuration profile or override attachment.

The first two must preserve the same policy classes and rule order. After each
eligible subscription switch, confirm that the policy layer is still attached,
that the front group resolves to real current nodes, and that the static AI
group still points to the authorized static endpoint through that front group.
If the client cannot provide a stable common include/module, a
subscription-bound override is valid only when its attachment is reapplied to
every eligible subscription and is proven by merged-config readback. A rule
that works only while one subscription or one profile is selected is a binding
failure, not a reusable decoupled policy.

Do not replace a known-good built-in mobile baseline with a minimal custom
profile merely to add these classes. If the client supports an inherited
baseline such as `default.conf`, extend/include it and preserve its tested
IPv6 and direct-DNS behavior. `dns-direct-system` and
`dns-direct-fallback-proxy` values must be read back from the active profile;
proxying domestic DNS to hide an unresolved route can make domestic traffic
slow while leaving the real composition problem untouched.

### C.2 Mobile shortest-path A/B and claim boundary

When a domestic request feels slower with the VPN enabled even though the
matched rule says `DIRECT`, run a bounded same-request comparison before adding
routes or changing modes:

1. Use the same application, host, request shape and timing bounds with the VPN
   off (or another independently direct control), and record the physical
   interface/control path.
2. Repeat with the VPN on. Read back the system VPN state, the app-visible
   path or local listener, the client's rule/action and live connection chain,
   and the fresh upstream egress.
3. Classify the result independently as rule-engine direct, system/tunnel
   capture, physical-interface bypass, or upstream egress. `DIRECT` is not a
   synonym for physical bypass; if the observed path still enters a loopback
   proxy or tunnel, record `engine-direct / physical-bypass-unverified`.
4. Only after the failing layer is identified may an IP route exclusion or
   client mode change be tested. Use a small, reversible set and one variable
   per attempt. Domain rules alone cannot force the kernel to use the primary
   interface, and a large geolocation route list can exceed a mobile tunnel's
   practical limits.

A separately visible AI/static node can be a concrete chain target for
identity-sensitive traffic, but it is not evidence for the domestic path, a
replacement for the policy layer, or a reason to make every subscription
switch alter the rules. Preserve the known-good profile and restore it exactly
when the experiment weakens connectivity or increases latency.

### C.3 iOS/Shadowrocket policy-module and physical-bypass repair pattern

For a sanitized concrete case, acceptance ledger and failure analysis, see
[the September 2026 iPhone/Mac routing retrospective](../docs/shadowrocket-routing-retrospective-2026-09.md).

For iPhone Mirroring recovery, read the current window state after the user has
made the phone ready. If an enabled `Connect` control is visible, click it once
and verify the fresh mirrored state before declaring the device blocked or
asking the user to repeat a completed prerequisite. Treat instruction text
such as “Lock iPhone to connect” as a hint, not proof that no action is
available; stop only when the control fails or a fresh readback shows a
specific blocker.

Separate mirror-control failure from network-policy failure. Apple's mirror
uses a wireless connection; recognizing a USB-attached iPhone does not prove
the mirror switched to USB. Read bounded current system logs before blaming
the VPN: `inactivityTimeout`/`idleTimedOut` identify an idle-ended session;
AWDL `Resource busy` identifies resource contention but does not independently
prove another Mac is connected. Screenshots and successful event-post results
do not prove effective user input. Verify the next rendered page after an
action, keep work steps short, and resume an enabled control from a fresh
snapshot. Do not defeat the privacy timeout with a background keepalive.

Use the bundle identifier `com.apple.ScreenContinuity` across localized app
names. After an ordinary quit/relaunch, wait for the old process to exit,
verify the new process, and re-read window bounds before calculating any
coordinates. When focus fails, do not send keyboard input into the previous
application. Repair the owning input helper rather than testing clipboard
schemes indefinitely or requesting the same completed prerequisite again.
Short-lived helpers must allow pressed/released input events to be delivered;
activation needs the AppKit run loop and an observed active state. Concurrent
cold helper builds need isolated source/output paths before atomic cache
publication. A compiler race is not evidence of missing Command Line Tools.

Use one service matrix for desktop and phone. For a user-selected UK/US
policy, OpenAI hosts select the UK exit; Claude, Muse (`muse.ai`), Gemini and
explicit Antigravity endpoints select the US exit. Observed desktop
Antigravity targets include `cloudcode-pa.googleapis.com`,
`daily-cloudcode-pa.googleapis.com`, and `aisandbox-pa.googleapis.com`;
verify current requests and route them ahead of broad Google/subscription
rules. Do not route all of `googleapis.com` or a shared login/CDN solely to
cover one AI app. Preserve target-specific credentials on the device and
commit only sanitized policy/operational knowledge.

For intermittent X stalls, capture a bounded authorized session, cold-open
the app, exercise the timeline, inspect API/media rule and transport records,
then disable logging immediately and read back the disabled switch. Keep log
sharing/listeners off unless separately required. A passing short sample is
not a cure for an intermittent failure. Report rules installed, target
connectivity, live connection chain, observed country and sustained stability
as separate acceptance claims; disabled legacy copies are cleanup debt, not
evidence of multiple active policies. Retain a recoverable source before
removing them.

Before reporting an AI path missing, inspect the complete active module's
`[Rule]` section and resolve each target against the client's proxy objects and
groups; a node list or saved credential alone does not show which rule selects
the route. If one module already covers the traffic classes, reuse it and make
`#!name` and `#!desc` describe the whole policy rather than one country or AI
class. A static-egress object is a rule target, not the globally selected
airport; matching rules decide when it is used. When `#!url` or another update
source is present, edit that source and refresh the attached module instead of
editing only its downloaded projection, then read back the active attachment,
final rule and target. A checked module can still be serving cached text while
its `#!url` is unreachable. Verify the route to the source address as well as
the host and port: a TCP success through a proxy tunnel does not prove direct
LAN reachability. If the source is gone, preserve the cached policy and make
the conversion to a local module explicit before editing it. Do not report
refresh success without a fresh result.

When editing through iPhone Mirroring, verify the selected line and the text
inserted before saving. Clipboard transfer can fail and insert older clipboard
contents; undo that insertion immediately and use a verified input path.

For an always-on iOS client, keep the routing policy in one stable, rule-only
global module and keep subscription nodes as replaceable transport data. In a
Shadowrocket-style module, `[General]` may carry the tested tunnel/DNS settings
and `[Rule]` may carry the traffic classes; do not copy subscription nodes or
proxy groups into the module merely to make an AI rule visible. A real static
endpoint may remain in the client's global node library because it is a chain
target, but its proxy-through/dialer must resolve to the built-in active
`PROXY`/front group (or a dynamically derived equivalent), never to a stale
group name from one subscription. The module's attachment and the final
merged rules must be read back after every eligible profile or subscription
switch.

When the same-request A/B test proves that domestic traffic is slower with the
VPN on even though the rule action is `DIRECT`, the missing boundary may be
kernel/TUN capture rather than rule classification:

1. Preserve the complete client baseline and snapshot it before changing the
   route. Confirm real-IP DNS resolution and the exact rule match first.
2. Where the client exposes it, test a small, reversible set of verified
   domestic IPv4 prefixes in `tun-excluded-routes` (or its current equivalent).
   This is a physical-interface bypass experiment; `DOMAIN-SUFFIX,cn,DIRECT`,
   `GEOIP,CN,DIRECT`, or `skip-proxy` alone do not create a kernel route
   exclusion.
3. If a larger maintained domestic prefix set is necessary, record its source
   revision/fingerprint, accepted entry count, reload result and comparable
   latency result. Treat the filled list as an authorized runtime input, not a
   shared workflow asset, and do not bulk-import it without proving the mobile
   client's size and reload limits.
4. If equivalent IPv6 exclusions are not present and tested, keep the verified
   profile's `ipv6=false` and `prefer-ipv6=false`, or explicitly test and
   document the IPv6 route before enabling it. This prevents an unverified
   domestic IPv6 path from re-entering the tunnel; IPv6-only destinations then
   remain an explicit limitation rather than an unobserved claim.
5. Preserve system/direct DNS behavior from the known-good baseline, including
   `dns-server=system`, `fallback-dns-server=system`,
   `dns-direct-system=true`, and `dns-direct-fallback-proxy=false` when those
   values were tested. Do not proxy domestic DNS as a generic latency fix.

Reload and repeat the four-class matrix with at least three comparable
performance samples when making a speed claim: domestic/local direct,
ordinary overseas through the current front path, identity-sensitive AI through
the front-to-static chain, and (when relevant) a large static asset through
the front path. Remove temporary rules, duplicate virtual AI entries and
legacy groups only after the replacement passes; verify the final module,
active node, route action, connection chain and fresh egress together.

### C.4 Proxy transport stalls and stale update-source drift

When ordinary overseas traffic still stalls after the rule action and selected
chain are correct, treat it as a transport or source-drift hypothesis rather
than evidence that the request should use the static AI route:

1. Replay the same cold-start request with the same application, host, node and
   timing bound. Record transport symptoms such as repeated UDP/443 attempts,
   connection timeouts or resets, SYN retransmits, and data stalls.
2. Read every active file-backed `update-url`, include/module source, and the
   final merged configuration. A stale update source can reintroduce removed
   nodes, groups, or dialer names after reload. Normalize rule-only policy
   sources and keep subscription nodes/groups in the data plane; reload and
   read back the merged result.
3. If fresh evidence ties the failure to proxy traffic and repeated QUIC/UDP
   attempts, test one client-supported proxy-only QUIC control such as
   `block-quic=all-proxy` (or its current equivalent). Keep the control scoped
   to proxy traffic; do not turn a local transport symptom into a global
   UDP/443 rejection, global proxy, fallback node, or static AI route.
4. Reconnect/reload and rerun the same cold-start request. Compare bounded
   success/failure counts and transport symptoms. A clean result is evidence
   for that client, node and time window; retain residual node/upstream
   capacity risk. If it does not improve, restore the exact snapshot and
   inspect the current front node or upstream rather than adding retries.

### C.5 Android shared-script binding and cross-client migration

Use the same service matrix as iOS, but adapt it to the client's actual
composition model. A script library is not a global attachment: inspect each
eligible subscription's override mode and selected script. Where the installed
FlClash version lacks global script application, bind one shared script ID to
every eligible profile. Do not copy a script per subscription. Remove an older
script only after all references have moved and a recoverable source exists.
Read back profile bindings and the merged policy; do not infer them from a
selected library item or from the active profile alone.

For a client such as Clash Meta for Android whose global override editor only
exposes base/DNS settings, do not assume it executes a FlClash JavaScript
script. Generate a compatible full configuration with the same domain rules,
two symmetric static SOCKS5 exits, and a dynamically resolved airport front
through `dialer-proxy`. Keep airport transport in an HTTP `proxy-provider`
where supported so imports retain subscription refresh; a frozen node export
is not equivalent. Exclude subscription information pseudo-nodes from health
selection, preserve the user's subscriptions, and read back the loaded nodes
and active configuration after import. A raw FlClash profile export may omit
its script output; compare source and final policy before migrating it.

Use `adb -s <observed-serial>` for every device operation after matching model
and serial. USB authorization, unlocked screen, actual foreground page, and
VPN ownership are separate checks. If lock repeatedly interrupts work, record
the existing USB stay-awake and input-method settings, change only the needed
setting temporarily, and restore it after work. Commit composed input before
confirming dialogs and verify rendered names; an IME may retain the final word
or convert punctuation. Wait for page transitions before subsequent taps.
Never bypass the secure lock or repeat an unchanged failed input method.

Treat a configured controller or mixed port as unverified until it responds;
a mobile wrapper may use its own listeners. A missing desktop-forwarded port
does not prove the phone VPN failed. Verify Android `VPN CONNECTED` and owner,
then use phone-originated requests and bounded local client logs. Where the
service provides a trace endpoint, compare its fresh observed IP/country with
the user-authorized inventory. Rule matches, actual static egress, website
availability, and long-term stability remain separate claims. Stop temporary
logging, remove task-owned credential-bearing exports and ADB forwards, and
restore the previously active VPN client; Android normally has one active VPN.

Before moving from Android to an iPhone, identify the exact physical target.
USB device discovery does not change the iPhone Mirroring target or bypass its
same-Apple-Account requirement. Inspect the Mac's selected mirror device; do
not click Connect against the old phone. If the requested phone is not eligible,
prepare importable policy files and use an authorized transfer/manual import
path without changing either Apple Account or claiming phone acceptance.

### D. Rules, DNS, and transport

Check rule order and DNS together:

1. local/private ranges and observed domestic APIs use precise `DIRECT` rules;
2. an exact large-asset host such as `persistent.oaistatic.com` can use the
   ordinary front path before a broad AI suffix rule;
3. identity-sensitive AI hosts and explicitly selected IP-check hosts use the
   residential group;
4. ordinary overseas traffic remains on the normal airport path;
5. `fake-ip-filter` does not contain `*`; IPv6 and DNS behavior match the
   tested device; QUIC/TCP changes are evidence-based.

#### Mihomo `.mrs` provider parsing

1. Read the active provider's `type`, `behavior`, and `format`, plus the
   response metadata/body classification from its actual source. Mihomo
   supports `yaml`, `text`, and `mrs`; `format` defaults to `yaml`. For binary
   Meta Rule Set data, set `format: mrs` explicitly. MRS currently supports
   only `domain` and `ipcidr` behavior; do not pair it with `classical`.
2. Treat `file must have a payload field` as a parser/body diagnostic, not as
   proof that the rule list itself is empty. With an MRS source, first check for
   an omitted YAML-defaulted format; also rule out an HTTP error/login page,
   stale cached file, or wrong endpoint. Do not add a YAML `payload` wrapper to
   binary MRS bytes. If the returned source is YAML, validate its top-level
   `payload`; in Mihomo's provider configuration, `payload` is only effective
   for `type: inline`.
3. Check the exact rule-provider entry against the core version in an isolated
   configuration. After the owning client reloads it, read back provider load
   status and a representative rule match in addition to the source file. A
   successful download or ConfigMap update is not proof that the live core
   parsed the set.

For each protected AI class, inspect whether its static proxy actually carries
UDP. Mihomo may continue a UDP request to later rules when the selected proxy
cannot carry it. If UDP is unsupported, put exact protected-host UDP `REJECT`
rules ahead of the static and ordinary airport rules, then confirm the browser
retries over TCP on the intended static chain. If UDP is supported, verify a
fresh browser QUIC/UDP connection on that chain and its authorized egress.
Use the live connection's rule, chain, and transport together; a TCP-only IP
check cannot rule out a concurrent UDP route through another exit. Do not
reject UDP/443 globally for this case.

For a mobile node or subscription switch, run the same bounded route matrix
before and after the switch: one domestic request must match `DIRECT`, one
ordinary overseas request must match the current front path, one
identity-sensitive AI request must show the front-to-static chain and the
fresh authorized egress, and one large static asset may confirm the front-path
exception. A changed node is not a changed policy. A changed profile is a
configuration change and needs its own merged-config and rollback evidence.

The absorbed cases include `openspeech.bytedance.com` and
`api.shandianshuo.cn` as examples of domestic APIs that must precede broad AI
rules. Add other domains only from live connection/log evidence.

#### Claude fixed-final-exit acceptance

When the user requires Claude's existing US static IP to stay fixed, distinguish
front-hop failover from final-exit fallback. Read the
[Claude fixed-egress contract](../rules/network-operations.md#claude-fixed-final-egress-flexible-front-transport)
before modifying Claude rules or a watchdog that can affect them.

1. Resolve the existing authorized static endpoint from its device-private
   owner. Preserve it; any US country label or working alternative IP is not
   equivalent. Keep front selection dynamic across eligible subscriptions.
2. Inspect Claude web/login, API and content-host rules, their TCP/UDP actions,
   and every reachable selection, fallback, watchdog and bootstrap path.
   Remove any path that skips or substitutes the final static hop, not ordinary
   failover between airport/front nodes leading to that same hop.
3. In an isolated child configuration, make the static hop unavailable while
   a lower ordinary/direct route remains available. Require protected requests
   to fail with no alternate-egress connection; never inject this outage into
   the live conversation's route. Test protected UDP rejection separately.
4. After an authorized change, read the merged policy and a fresh Claude
   connection chain, then verify the final IP against the private authorized
   baseline. Repeat this check after a relevant front/subscription change;
   changing the front must not change Claude's final IP.
5. If the static hop is unavailable or final-egress proof fails, keep Claude
   disconnected and repair that same exit. Do not restore availability with
   airport-only, direct, other-IP, or temporary bootstrap traffic. If proxy
   capture is stopped/bypassed, do not claim shutdown protection from routing
   rules alone; name the missing device-level blocking boundary explicitly.

### E. Egress and application behavior

Verify the selected path with a fresh request and the client's live
connection view. Do not infer the route from a generic dashboard detector.
For an AI egress check, use a known IP-information endpoint; for ordinary
overseas traffic, use a separate non-AI endpoint; for domestic APIs, verify a
direct match; for large assets, verify the front-group match. When a service
has an application-level signal (for example, a response model field), use it
as an additional observation, not as a substitute for route evidence.

Separate an explicit local-listener probe from a host-path probe. A command-line
HTTP client can inherit proxy settings, making a request labelled "direct"
silently use the local listener. Check only whether those settings are present,
without printing their values, and force the host-path request to ignore
application-level proxies. Compare its result with the explicit-listener
request, the live TUN address and route table, and the connection chain.
After a reload, repeat the actual failing application request and at least one
unrelated ordinary-overseas and domestic request before claiming the device
network is healthy.

### F. TUN co-located with the service chain (2026-08-31 lesson)

When the TUN proxy runs on the same host as a service chain (for example a
k8s ingress gateway and DNS), the TUN can swallow **replies**, not just
outbound requests. On the olares server, mihomo TUN with
dns-hijack: any:53 captured coredns DNS replies (sport 53) re-entering the
host netns with iif=Meta and dropped them, so the gateway's per-request
resolver failed with "host not found in resolver" and proxied endpoints
(RDP on 47836) appeared hung while the endpoint was only a decoy. Check
route-exclude-address coverage for internal CIDRs, and read
server-vm-rdp-proxy-troubleshooting.md for the full probe playbook, including
the no-op MARK probe technique and the real-client verification gate.

### G. Connection storms, per-prefix path loss, and probe pacing (2026-09-08 lesson)

When opening the desktop proxy client makes the whole network unusable —
including domestic `DIRECT` destinations — and switching subscriptions
changes nothing, include "self-amplified probe/retry storm over a per-prefix
lossy path" among the hypotheses. The symptom alone does not identify the
cause or authorize a pacing change:

1. Read the core-log taxonomy before touching anything: nested chained-dial
   timeouts name the failing hop; DNS warnings name the resolver; domestic
   `DIRECT` dial errors name the local path. A storm window shows bursts of
   `failed multiple times, activate health check`, startup latency-test 504s
   in the app log. Missing domestic errors are not proof that domestic traffic
   succeeded; verify the original user-visible failure separately.
2. Collect destination-split evidence with the client closed: probe by
   resolved IP in spaced repeated rounds (never parallel sweeps — aggressive
   scanning contaminates its own measurements and can trip rate limiting),
   split destinations into domestic anchor / stable-foreign anchor / affected
   entries, and compare per-destination loss. Prefix-split flapping with clean
   domestic anchors narrows the affected destinations; distinguish path loss
   from endpoint rejection or rate limiting before assigning a network cause.
3. Census stuck SYNs (`SYN_SENT` count, destinations and owning processes).
   Attribute retries to the actual process and repeated observations; a backlog
   alone does not identify an AI client, a blocked destination or amplification.
4. Check DNS-upstream reachability per protocol and port: UDP 53 to an
   upstream can be dead while its DoH on TCP 443 answers. Cross-check
   resolution across resolvers before claiming pollution.
5. A subscription switch under a subscription-independent override chain is
   not an A/B test: the override rebuilds the same chain from every
   subscription, so "same failure after switching" means read the merged
   config, not "the line is hopeless".
6. A cross-device "works fine" is evidence only from a device on the same
   network path at the same moment; cellular is a different path.

If observations support excessive probe load, compare a bounded pacing change
against the original failure, detection lag and recovery behavior. Resolve the
installed version and the separate group/provider check owners first. Mihomo's
group URL check covers `proxies`, not entries supplied through `use`; `lazy`
can suppress checks for an unselected group, and `max-failed-times` triggers a
forced health check. These scheduling settings do not prove application recovery.
See the [official group fields](https://wiki.metacubex.one/en/config/proxy-groups/).

Selection depends on the group type: [fallback](https://wiki.metacubex.one/en/config/proxy-groups/fallback/)
and [url-test](https://wiki.metacubex.one/en/config/proxy-groups/url-test/)
have distinct policies. Do not promise immediate failover or one-interval
restoration for every group. Preserve control-plane connectivity, verify the
original application operation after the change, and retain unresolved path
problems as limitations. The historical containment case remains evidence for
its own observed environment:
`debug/cases/DBG-20260908-6DCABE3894.json`.

### H. "All nodes timeout at once" differential: entry SPOF, dead core, probe noise, subscription rot (2026-09-11 lesson)

When every node reports timeout simultaneously, do not conclude "storm" or
"dead airport" from the presentation alone — four independent layers produce
the same symptom. Run the cheap ordered differential before touching pacing,
nodes, or subscriptions:

1. **Core liveness first (seconds, read-only).** A desktop client's
   privileged helper/daemon outlives the GUI app: quitting the app removes
   the core and TUN while the helper remains, so every node test must time
   out and every log goes stale. Check the core process, a listening port,
   and an API socket version readback before any node-level conclusion. A
   helper-only state also means the system proxy/DNS may have just been
   reset by the helper's shutdown path.
2. **Direct path control.** With proxy/TUN bypassed, confirm domestic and
   stable-foreign anchors answer. If they do not, this is a host network
   failure, not proxy topology.
3. **Entry-host reachability (the SPOF check).** Many subscriptions
   terminate every node on one or two shared entry hostnames; the node label
   is only a port/credential variant. Resolve and TCP-connect the entry
   hosts: if an entry is dead, all node "failures" are one failure,
   per-node testing is meaningless, and the only local lever is a different
   subscription. Distinguish entry reachability from node handshake: an
   entry can accept TCP while its node still fails the delay test (entry
   up, backend down).
4. **Per-node delay tests via the API socket.** With the core verified
   alive, use the client's API (not the GUI matrix) to test individual
   nodes. A mix of passing and failing nodes is per-node failure; all
   failing with live entry hosts points at the capture path (TUN) or the
   core itself.
5. **Log taxonomy last, quantified.** Split the evidence: (a) chained entry
   dial timeouts name the SPOF window and its scope; (b) a steady
   unsolicited-response rate (for example `Unsolicited ... 407 Proxy
   Unauthorized` from the runtime's HTTP stack) names periodic probe noise,
   not user traffic — rate it per hour and compare against the configured
   `members x probes/interval` before calling it a storm; (c) app-log
   subscription update failures (timeout or 400/401 from the converter
   chain) are data-plane rot, independent of current transport health.

Handling rules per finding: entry SPOF is provider-side — document it, keep
a second active subscription, do not "fix" it by rotating nodes. Probe noise
on auth-gated endpoints (expected-status 401/407) is by-design health
checking with a real cost: make probe-only groups `lazy` so they check only
while in use, prefer lower intervals for them, and rely on
failure-triggered forced re-checks for detection; verify the unsolicited
rate collapses after the change. A subscription update failure with a
working cached config is a staleness time bomb: record it as its own risk
with an owner and resume condition, surface the error body (it names the
failing hop), and never let passing per-node tests clear it. The sanitized
case is `debug/cases/DBG-20260911-363679EC9B.json`.

### I. Capture-path durability: the runtime is the state, not the file (2026-09-25 lesson)

When the client is running and configured for a tunnel capture path but
applications still bypass it, do not trust the configuration file or the
client's own switch. A capture path that survived one client start can still
fail after a sleep/wake, and the failure is silent — the device exists, so
every switch-level check reports success:

1. Read the runtime capture object back from the running core through its
   control channel, and read the device and the route table next to it. Five
   things must agree: the runtime switch is on, automatic route installation is
   on, the runtime address list is non-empty, an address is actually on the
   interface, and the route table carries entries for it. Any one missing means
   no capture.
2. Distinguish a shell from a working path. A device can exist and even count
   packets while its address list is empty and automatic routing is off. Nothing
   is captured in that state, and the counters are what make it look active —
   which is why the counters are not evidence.
3. Do not use the interface name as a signal. The core allocates an interface
   index per start, so the live name legitimately differs from the configured
   one. Chasing that mismatch proves nothing and costs time.
4. Recover with a full merged-configuration reload, not a partial settings
   write. A partial write can restore every visible switch and still leave the
   address list empty, because the writable settings object does not carry the
   address/prefix field. Re-read the runtime object, the interface and the
   routes afterwards; a settings echo is not a repair.
5. Before reading anything, take the newest control socket and confirm core
   identity. Temporary sockets and interface indices are per-run artifacts; a
   stale socket answers for a dead or superseded core and misdirects every later
   step. This is a real cost in practice, not a theoretical one.
6. Verify by a real request from a program that does not honour the system
   proxy, and compare it against the same request through the client's local
   listener. Capture working plus listener working is the passing pair; either
   one alone proves only half the path.

`templates/network/tun-runtime-verification.md` carries the checklist, the two
false signals and the readback recipe.

### J. Global mode, resolver self-loop, and inert rules (2026-09-25 lesson)

Two failures present together when the runtime mode is global rather than rule:

1. **Every authored rule is inert.** Global mode never consults the rule list,
   so "I changed the rules and nothing happened" is the expected presentation of
   the mode, not a rule bug. Confirm the runtime mode before reviewing rule
   order — otherwise the review is of a list the client is not reading.
2. **The resolver can deadlock against itself.** If the core's resolver respects
   the rules and its upstream is reachable only through the proxy, resolving a
   name needs a proxy and using the proxy needs a resolved name. The signature
   is unambiguous: the runtime resolver fails for every name, including
   domestic ones, while a direct egress delay test still passes.

Treatment, in order: read the runtime mode; test the mode change in memory first
and re-read the resolver; persist only after the runtime readback shows the mode
changed and resolution answers again; and state plainly that an in-memory change
is not persistence. Note that the domestic path recovering first is expected —
it needs no proxy — so a passing domestic request is not proof that the mode
problem is fully resolved.

### K. Local fault budget: log level, fallback resolver, concurrency (2026-09-25 lesson)

Before blaming a weak path for a slowdown, measure what the client spends by
itself:

1. Split a real day's core log by severity and by message shape before choosing
   a level. At the most verbose level the single largest category can be a
   per-packet transport record — one line per read and per write — so a download
   or many long-lived connections become sustained disk writes inside the core's
   event loop. The presentation is a slow core, which is easily misread as a
   network fault.
2. Choose the level that keeps attribution evidence. The quietest level can
   remove the per-connection line naming the matched rule and the selected node
   while saving only a small fraction of the total volume. Record which evidence
   the chosen level gives up, and where that key is actually owned — some
   clients keep it in their own settings file rather than in the override, so
   editing the override alone has no effect.
3. Audit a fallback resolver's domain set against the classes in use. When the
   set is exactly the identity-sensitive AI class, every resolution of those
   names starts an extra query on the cross-border path. The risk is latency
   stacking on the critical path rather than unreachability, so a passing
   reachability check does not clear it.
4. Measure a concurrency multiplier per destination class before calling it an
   amplifier. The multiplier equals the number of addresses a name resolves to;
   that is large for some cheap domestic names and small for the protected
   class, which puts the extra load on the path that is not the bottleneck.
   Keeping it can be the correct decision — decide from measurement, not from
   the setting's reputation.

### L. AI access: challenge, eligibility, and the resolver leg (2026-09-25 lesson)

For Codex/ChatGPT-style access, four outcomes are routinely confused. Read the
response evidence before touching the route:

1. **Transport reachable** — the request reached the service.
2. **Edge challenge** — a bot-management layer answered a non-browser client.
   The response carries the mitigation header and names the edge as the server.
   This proves the link is up. It is not a node fault and is not repaired by
   changing nodes.
3. **Provider eligibility rejection** — authentication and model discovery
   succeed, and the operation is refused for a location, reputation or policy
   reason. Handle per section 3; do not misread it as an auth, quota or node
   failure.
4. **Application/auth requirement** — an unauthenticated API host returning an
   authorization error is the expected response, and again proves reachability.

Then attribute the improvement instead of asserting it. When the layer changed
is the resolver path for exactly the domains under test, a latency drop on those
domains is the expected, attributable result: compare the same request before
and after and record both numbers together with the layer that changed. A raw
client without a browser user-agent will be challenged where a browser is not,
so "it opens in the browser" and "the CLI works" are different claims. Keep the
identity-sensitive class on its authorized egress chain — a challenge or an
authorization error observed there is not evidence against the chain.

### M. Device-path TCP loss after a TUN stack failure (2026-09-23 lesson)

When one device loses every node while sibling devices on the same Wi-Fi use
the same subscription, examine the client capture path and the device's network
path separately. The incident below involved both a failed TUN stack and
device-specific TCP loss; the observations alone do not locate the filter.
Diagnose in this order:

1. **Kernel-state truth for TUN.** A core log line `Tun adapter listening at:
   utunX` is not proof the device exists. Read the runtime interface name,
   then check `ifconfig` for its address and the route table for its routes.
   During a TUN-stack failure the client
   can log a listening TUN while the kernel has none, and with system proxy
   also off the machine runs bare — every foreign destination fails at once.
2. **Client self-harm repair order.** A TUN `stack` switch (e.g. `mixed` →
   `system`) can produce `batch read packet: bad file descriptor` storms,
   duplicate cores, and a root helper that survives quitting the app. First
   identify the exact helper PID, owner, executable and live lease; stop only
   a confirmed orphan belonging to this client, with deliberate administrator
   authorization. Restore the last-known-good TUN stack in the composed
   config, relaunch, and confirm one core plus the TUN interface and routes
   in kernel state.
3. **Protocol-split probes on one IP.** Filtering or transport-specific loss
   can show a protocol asymmetry: ICMP to the node IP can sit at 0% loss
   with stable RTT while TCP 443/80 SYNs to the same IP drop 40–100%, and
   normally-reachable foreign anchors (1.1.1.1:443, 8.8.8.8:443) fail too,
   while domestic TCP stays clean. Use spaced repeated rounds (section G),
   never parallel sweeps, and record success ratios rather than single
   attempts.
4. **Narrow path splits before assigning ownership.** A node domain without
   an AAAA record plus no global IPv6 on either device removes one simple
   IPv6/IPv4 split. Shared public-IP NAT does not by itself locate the loss:
   compare router per-device policy, host kernel state and upstream behavior.
   Inspecting host `pf` rules may require administrator authorization; do not
   claim the host is clean without that evidence.
5. **Use the hotspot A/B as a path test.** Recovery on a phone hotspot narrows
   the problem to the original Wi-Fi/router/upstream path, not the router alone.
   Identical failure keeps host and provider/client causes in scope. Compare a
   sibling device on the same path at the same moment, then inspect router
   policy or host state according to the remaining differential (section G,
   item 6). Do not reboot a shared device as a diagnostic shortcut.
6. **Bound probe load.** For the incident's configuration, floor probe pacing
   in a global override:
   auto-test groups at ≥120s with `lazy`, provider health-checks at ≥300s,
   and keep one client per purpose. Fault-window reconnect storms plus
   second-scale health checks were a plausible load contributor, not proven
   router-flagging. Re-measure the floors in a different environment.

### N. One blocked service hangs while other overseas sites work: OS DNS bypassing the TUN (2026-09-25 lesson)

When ordinary overseas sites open but one heavily blocked service (for
example ChatGPT) hangs, and its rule and chain look correct in the log, check
whether the application resolved through the TUN at all before touching
nodes, the residential chain, or rules. The same calendar day can also
contain an all-node timeout (section H); keep those two incidents separate.

1. **Read the logged destination for the failing domain.** Under fake-IP, a
   captured connection shows the domain (`--> chatgpt.com:443`) or a fake-IP
   range address. A real public IP from an unrelated operator (for example a
   Meta range, or an IPv6 answer containing `face:b00c`) means the application
   resolved outside the core and got a polluted answer.
2. **Read the OS resolver and the TUN together.** On macOS use
   `scutil --dns`, `networksetup -getdnsservers <service>`,
   `dscacheutil -q host -a name <domain>`, and confirm the client's TUN
   device has an address. A LAN resolver such as the router's DHCP address
   is on-link, so UDP 53 leaves the physical interface and never reaches
   `dns-hijack`. `dns-hijack: any:53` only captures packets that enter the
   TUN. The OS showing a public resolver such as `223.5.5.5` is **not**
   proof of hijack: that same address used as a real upstream from China
   returns polluted answers for blocked names. The oracle is a fake-IP
   answer (typically `198.18.0.0/16`) plus a live TUN, not the resolver
   number on the Wi-Fi service.
3. **Explain why only one service fails.** With
   `sniffer.override-destination: false`, the sniffed domain drives rule
   matching while the connection is still dialed to the polluted IP. The log
   shows the intended rule and chain, the dial succeeds, and TLS reaches the
   wrong server. Unpolluted domains keep working on the same path.
4. **Read Clash Party / Mihomo Party DNS ownership; do not invert it.**
   On macOS the client sets the service DNS to a public resolver **only**
   during a core start when TUN is already enabled and `originDNS` is unset,
   and restores `originDNS` on stop. A UI TUN toggle after a TUN-off start
   is a hot patch and never sets DNS. Keep `autoSetDNS` enabled. The
   intended saved original is `Empty` (DHCP). If `originDNS` itself is the
   public resolver, quit will "restore" that pin and the next start will
   skip `setPublicDNS`. Helper logs show the last set/restore pair.

**Rejected repairs (production 2026-09-25):** do not pin the OS resolver
with `networksetup`; do not disable `autoSetDNS`; do not turn on
`sniffer.override-destination` as a safety net (every sniffed flow
re-resolves through Clash DNS, which may depend on nodes that themselves
need DNS — the result is all-node timeouts and 504s); do not force-kill
or fully restart the client to "make DNS stick" (it can raise `Start TUN
listening error: missing interface address`; the recovery is to dismiss
the dialog and turn TUN on from the UI, not another kill). Client DNS
toggles are owned by the UI process memory; editing data files while the
app runs is overwritten.

**Repair and proof, smallest first:** confirm TUN is up with an interface
address; if the OS resolver is the LAN router while TUN is on, restore
Clash-managed DNS by a **core start with TUN already enabled and
`autoSetDNS` on**, not by pinning a public resolver. Flush OS cache, then
require `dscacheutil` fake-IP, a core log destination that is the domain
or fake-IP (not a polluted public IP), `originDNS: Empty`, and a full
browser restart (browsers keep their own host cache). If TUN fails with
`missing interface address`, dismiss the dialog and toggle TUN on once;
do not change DNS to compensate.

This is a different incident from simultaneous all-node timeouts (section H).

### Environment hygiene intake

For a user-requested device hygiene audit, use
`node scripts/device-environment-audit.mjs audit --json` as a content-free
starting observation. It reports system-proxy flags and `utun` interface
names without changing the route or reading proxy values. Follow this
workflow's layered runtime checks only when a specific network symptom or
configuration question remains. The inventory does not prove packet capture,
selected connection chain, public egress, or service eligibility. Do not
switch TUN, proxy, DNS, or nodes merely to make the inventory look empty;
an intentional active route is not residue.

## 3. Separate transport from service eligibility

Network reachability and provider eligibility are different gates. A TLS
handshake, an OAuth response, a model list, or an HTTP `404` can prove that a
route reached a service; none of them alone proves that the provider will
allow the requested model or agent operation.

Treat route fitness as a tuple rather than a country label:

```text
service + account + model/operation + egress identity/reputation + time + client/session
```

Different providers, products, accounts, and operation types can apply
different location, abuse, reputation, or risk-control decisions. A node that
works for one service is not a universal clean node, and a static residential
route is one possible tool rather than a permanent country requirement.

Classify the first failing layer before changing routes:

- credential or session failure: existing login state cannot be read or a
  permitted file-backed refresh fails;
- transport failure: DNS, TCP, TLS, proxy-chain, timeout, reset, or HTTP
  reachability fails before the service can evaluate the operation;
- provider eligibility failure: authentication and model discovery succeed,
  but the operation returns a location, policy, reputation, or eligibility
  rejection such as `User location is not supported for the API use`;
- model or request failure: the selected model is unavailable, the request is
  malformed, or the service rejects the operation for a reason unrelated to
  egress;
- orchestration failure: the CLI exits empty, returns an upstream EOF, leaks a
  lease after timeout, or reports a pool as unavailable while a stale lease is
  still held;
- artifact or contract failure: the model returned text but the target file
  did not change, or workflow/skill hashes no longer match the task contract.

For a suspected provider-eligibility failure, use a controlled same-condition
A/B check:

1. Keep the account, model, runner, auth policy, request class, and timing
   bounds fixed; vary only the candidate egress.
2. Read back the actual selected group, chain, and observed connection log for
   each attempt. A configured node name is not route evidence.
3. Run a non-content preflight first. Do not spend a creative attempt or write
   an artifact until the provider returns a real, non-empty operation result.
4. If a second egress passes, classify the result as route-specific provider
   eligibility at that time. Persist the route only after the evidence is
   repeatable and the final merged runtime is verified; do not rewrite the
   rule as “always use country X.”
5. If both egresses fail, stop rotating countries and inspect the client,
   session, provider operation, orchestration, and contract layers instead.

For an authorized CLI workflow that supports file-backed token refresh, refresh
the exact isolated credential store before starting the session and keep
interactive Keychain/OAuth login out of the path. This is a credential-owner
boundary, not permission to discover, print, migrate, or replace credentials.
Use one fresh isolated session per creative item, release its lease on every
termination path, and verify both the final assistant text and the artifact
bytes before downstream review.

### Embedded payment form fails while the host page loads

Treat a missing checkout form as a dependency-loading incident until the
browser shows otherwise. The merchant page, payment script, iframe, and any
other required payment hosts can follow different rules. A loaded merchant
page does not prove that its payment provider is reachable or that the account
was rejected.

1. On the exact failing browser page, record the first failed payment-resource
   host and browser error from DevTools without exporting headers, cookies,
   payment data, full query strings, or a HAR. Distinguish a connection/TLS
   failure from `ERR_BLOCKED_BY_CLIENT` and from a provider HTTP response.
2. Inspect the active merged rules and selected groups, not just the authored
   override or macOS system-proxy switches. A TUN client may still intercept
   traffic when those switches are off. Compare the merchant and payment hosts
   and include the provider's observed script, iframe, and auxiliary domains.
3. Test the exact failing public resource through the current route and an
   already configured candidate group with a bounded, process-scoped probe.
   Mihomo's group delay API can test a URL without changing the global mode.
   A successful group probe and failed `DIRECT` probe support a route-specific
   transport cause; neither proves that payment or account eligibility passes.
4. Change only the evidenced payment-domain rules in the authored policy.
   Prefer a proven group compatible with the merchant path, then reload through
   the client and read back the final merged rules and selected node. Preserve
   the original policy as an exact restore point; do not switch all traffic to
   global mode to hide a split-route defect.
5. Repeat the original browser action. Require the payment script to load and
   the real form fields to appear without the previous error. Stop before
   entering payment details, accepting terms, or subscribing unless those
   actions have their own authorization. Record script/form success separately
   from any later card, risk, tax, or account decision.

## 4. Choose the smallest change

Prefer, in order:

- fix a stale policy attachment or profile/subscription binding while
  preserving the policy semantics;
- fix one wrong group or `dialer-proxy` target;
- remove one conflicting or unowned rule after snapshotting it;
- remove `*` from `fake-ip-filter` and preserve justified exceptions;
- add exact, evidence-backed `DIRECT`, front, or residential rules;
- only then adjust TUN/system-proxy mode. Do not pin OS DNS resolvers or
  invert Clash Party `autoSetDNS` / `originDNS` to hide a hijack miss.

For desktop, the default target is rule mode + stable TUN + system proxy
off, Clash Party `autoSetDNS` on, `originDNS` `Empty`, and
`override-destination` false. While TUN is up the Wi-Fi DNS field may show
a public resolver; treat fake-IP readback as the acceptance proof. If TUN
is not compatible, document the reason and use a scoped system-proxy
If TUN is not compatible, document the reason and use a scoped system-proxy
or CLI-variable path. For Android, use the client's stable policy/include
layer when available; if it does not fetch local providers, a URL subscription
with a subscription-bound JavaScript override is acceptable only with an
attachment check after every subscription switch. For iOS/Shadowrocket-style
clients, preserve the complete built-in baseline when extending a profile
(for example an inherited `default.conf`), configure the residential node's
underlying proxy, and verify the system VPN state. The standalone static/AI
node is a chain target, not a replacement for the user's ordinary current
node.

Keep templates provider-neutral. Replace `CHANGE_ME_*` values only at runtime
from the authorized credential source. Never hard-code a provider's group name
when the current subscription can be inspected dynamically.

### Multiple configuration instances and generated projections

1. Trace the running core to the exact host file, workload mount/ConfigMap, or
   chart/operator input it consumes. Classify each relevant copy as the source
   of truth, a generated projection, or an independent instance; do not infer
   ownership from a matching filename. Only require parity between instances
   that are intended to carry the same policy.
2. Edit the owning source, not a generated projection that its controller will
   overwrite. Use an exact anchor with an expected match count, then render or
   reconcile and compare only the intended semantic fields (including provider
   `type`, `behavior`, and `format`). Preserve unrelated settings and drift.
3. After changing a ConfigMap, verify that the intended workload consumed the
   new data and determine whether its process reloads mounted changes itself.
   If it requires a restart, use only the owning platform's supported,
   controlled rollout for that workload; a changed ConfigMap alone is not
   runtime evidence.
4. Read back the live merged configuration and provider load status after the
   reload, then verify a representative rule match and the original request.
   Keep independent traffic/control cases separate and stop if the change
   threatens the active conversation's route.

## 5. Reload and verify the final runtime

After a change:

1. Run `node --check` on any JavaScript override.
2. Reload or restart the client and inspect the final merged configuration.
3. Prove the system layer (TUN/VPN/system proxy), then the composition layer
   (groups and selected nodes), then route-specific egress.
4. Use fresh cache-busting query parameters for IP checks. Use bounded,
   comparable samples for performance; never download an unbounded installer.
   Record connect/start-transfer/total/speed when it matters.
5. On Android, require `VpnService` + `VPN CONNECTED` + `tun0` (or current
   equivalent evidence) before claiming device-wide coverage. On iOS, require
   system VPN readback. On desktop, confirm the TUN/system-proxy combination
   actually selected.

If the proof fails, return to the first failed layer and repair that cause. Do
not add retries, silent fallback, or a global proxy to make the check pass.

## 6. Cleanup and record the lesson

Clean up only after the replacement is proven:

- remove obsolete registry entries and conflicting overrides with a rollback
  path;
- delete temporary mobile scripts and sensitive screenshots;
- preserve subscriptions and unrelated settings;
- report residual risk such as residential bandwidth, concurrent-device
  limits, subscription changes, expiration, or a client UI/version mismatch.

Write a sanitized record using
`templates/network/network-incident-record.template.md`. Include only
generalizable facts. A future promotion into this module must change the
smallest owner—rule, workflow, template, route signal, or regression test—and
must not copy a user's credential, private path, or provider-specific secret.

## 7. Sanitized case example

The absorbed creative incidents provide one reusable pattern, not a fixed
route prescription:

- the same authorized account, model, runner, and request passed through a
  previously verified static residential egress;
- the same conditions through an ordinary airport egress reached OAuth and
  model discovery, but the provider rejected the operation at its location or
  eligibility gate;
- a later comparison showed a real non-empty result through the residential
  egress, while the ordinary egress returned the eligibility error;
- the final repair was to verify the route at runtime, use the egress class
  that passed the provider-specific check, refresh the file-backed login state
  without interactive authentication, and resume from the preflight
  checkpoint.

This proves a service-and-egress interaction for that time window. It does not
prove that the provider permanently requires that country, that every
residential IP is clean, or that the same route is correct for another AI
service. Keep the concrete node, account, timestamps, and logs in a redacted
local incident record only.

## 8. ChatGPT Desktop Statsig bootstrap vs residential handshake delay

When Browser Use shows as disabled by organization/region on ChatGPT Desktop,
treat a five-second post-login Statsig bootstrap timeout as a distinct
cause from account, region, or local `config.toml` policy. Confirm from the
desktop `*-t0-*.log`: timeout on the bootstrap POST, then
`browser_use_availability_resolved available=false reason=statsig-disabled`.
The same log's `available=true reason=available` is the acceptance line.

Measure `chatgpt.com` TLS/total time sequentially (not concurrently) and
compare against five seconds, including a cold first request. If `curl` is
fine but the app still times out, suspect startup connection burst rather
than DNS pollution or a wrong country. Changing only the airport front node
is usually not enough.

A reversible repair that keeps the UK residential exit for later OpenAI
traffic: before the app's bootstrap request, select a UK airport member as
the OpenAI group target; after bootstrap success or a short deadline, select
the UK residential HTTP object again and restore any nested front `now` you
changed. Voice/LiveKit rules stay on SOCKS5. Verify `cdn-cgi/trace` still
reports the intended country after restore. Do not replace the signed app
binary or retarget the official launcher to a fake wrapper. Run a
user-level watcher that detects ChatGPT process start (LaunchAgent on
macOS, logon Task Scheduler on Windows). Follow
`codex-desktop-openai-egress.md`,
`templates/network/codex-desktop-openai-egress/PROMPT-other-devices.md`
(macOS), and
`templates/network/codex-desktop-openai-egress/PROMPT-windows.md`
(Windows).

Rollback is a group PUT back to the residential HTTP name, without a kernel
reload. Do not dump override credentials or work-dir merged YAML into the
incident record.
