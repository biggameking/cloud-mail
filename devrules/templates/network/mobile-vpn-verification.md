---
title: Mobile VPN Verification
description: Evidence checklist for proving Android or iOS application traffic uses the intended authorized system VPN.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: user
side_effects: local
---

# Mobile VPN Verification

Use this checklist after changing an Android or iOS proxy configuration. A
client dashboard, a running mihomo core, or a previewed residential node does
not prove that the phone's applications are using the system VPN.

## Android / FlClash-style clients

Set `ADB` to the authorized local platform-tools path. Do not place a filled
credential script or sensitive screenshot in the repository.

```sh
"$ADB" devices -l
"$ADB" shell dumpsys activity services <current-package> \
  | rg 'VpnService|RemoteService|CommonService'
"$ADB" shell dumpsys connectivity \
  | rg 'VPN CONNECTED|InterfaceName: tun0|TRANSPORT_VPN'
"$ADB" shell settings get secure always_on_vpn_app
"$ADB" shell settings get secure always_on_vpn_lockdown
```

Record the exact current package and compare it with the user-authorized
client. Historical evidence used `com.follow.clash` for FlClash and
`com.github.metacubex.clash.meta` for an old Clash Meta installation; do not
assume either package is current.

Device-wide VPN acceptance requires all applicable evidence:

- the current client's `VpnService` is present;
- the system reports `VPN CONNECTED` for the current package;
- `tun0` (or the current equivalent tunnel interface) exists;
- the default route covers the intended traffic and bypass is not silently
  enabled;
- a fresh phone-originated request confirms the expected egress.

If an old VPN owns “always-on,” disable only that old entry after confirming it
is not still used. Do not delete another VPN profile. If a script is copied to
shared storage temporarily, import it, remove it, and remove any sensitive
screen capture after verification.

## Mobile routing checks

Treat the subscription/provider list and the routing policy as separate
objects. A node or subscription switch should change available transport
data, not domestic/overseas/AI classification. Prefer a stable
include/module/override layer that survives subscription changes. If the
client only supports a subscription-bound script, verify that it is reapplied
to every eligible subscription and that the final merged configuration still
contains the policy after each switch; one-profile-only attachment is not
decoupled.

Do not replace a complete, known-good mobile baseline with a reduced custom
profile just to add route classes. When the client supports an inherited
baseline such as `default.conf`, extend/include it. Preserve the tested
IPv6/direct-DNS settings; when the known-good profile uses `ipv6=false`,
`dns-direct-system=true`, and `dns-direct-fallback-proxy=false`, do not change
them without a separate measured experiment. In particular, do not route
domestic DNS through a proxy as a generic fallback.

After reload and after each node/subscription switch, check the runtime proxy
groups and rule attachment:

1. the front group selects a real current node, not a traffic/expiry/website
   pseudo-node;
2. the residential group selects the residential node, not only the front
   group;
3. domestic APIs have precise `DIRECT` rules ahead of broad AI rules;
4. large update/static hosts can use the front path;
5. explicit IP-check hosts show the expected path with a cache-busting query;
6. the AI/static chain is current front node -> authorized static egress, and
   the class is unverified rather than silently downgraded if that endpoint is
   unavailable.

Run a bounded matrix rather than relying on a single generic detector: a
domestic request must match `DIRECT`, ordinary overseas traffic must match the
current front path, identity-sensitive AI must show the complete static chain
and fresh egress, and a large static asset may confirm its front-path
exception. A changed profile needs its own merged-config and rollback
readback.

The app's own network detector may use a domain outside the residential rule
set. Treat that as a routing observation, not a VPN verdict.

## iOS / Shadowrocket-style clients

Verify the system VPN state, the active profile, and the residential node's
underlying-proxy/“proxy through” relationship. If the profile extends an
inherited built-in baseline (for example `default.conf`), verify the include
remains active after a subscription switch. Keep the ordinary current airport
node independent from the standalone static/AI chain target. Use fresh IP
checks from the phone and read the per-request route. Do not copy desktop
“TUN on, system proxy off” conclusions without checking the iOS client's
actual system integration.

For Shadowrocket-style modules, verify that the module is the global policy
layer rather than a copy of one subscription: its rules remain attached when
the subscription changes, its static endpoint is a real chain target whose
proxy-through/dialer resolves to the built-in active `PROXY`/front group, and
it does not add virtual AI nodes or duplicate subscription groups. If domestic
latency remains worse with VPN on, test a small verified IPv4 set through
`tun-excluded-routes` (or the client's equivalent) only after the rule and DNS
evidence is captured. A `DIRECT` match alone is not physical bypass proof.
If IPv6 exclusions are not equally verified, keep the tested
`ipv6=false`/`prefer-ipv6=false` baseline and record IPv6-only reachability as a
limitation.

If ordinary overseas requests later stall while their rule action and front
chain are correct, inspect every file-backed update source and the final merged
configuration before changing the route class. A stale source can restore an
old group or dialer after reload. If fresh logs show repeated QUIC/UDP stalls on
the proxy path, test one client-supported proxy-only control such as
`block-quic=all-proxy`, reload, and rerun the same cold-start request. Keep this
control scoped to ordinary proxy traffic; verify that domestic `DIRECT` and the
AI/static chain remain unchanged, and do not infer permanent node fitness from
one passing sample.

## Shortest-path interpretation

For both Android and iOS, record these as separate evidence fields:

1. **Rule action** — the exact rule matched, such as `DIRECT` or a proxy group.
2. **System capture** — whether the app request entered the VPN/TUN path or a
   local HTTP/SOCKS listener.
3. **Physical bypass** — whether a direct control proves use of the primary
   Wi-Fi/cellular interface outside the tunnel.
4. **Upstream egress** — the live chain and fresh redacted egress observed by
   the destination service.

`DIRECT` proves only the first field. A local loopback proxy, a tunnel
interface, or a client connection entry in the second field is not proof of
physical bypass, even when the rule engine labels the request direct. Use the
same app, host and request in a VPN-off/direct control and a VPN-on comparison;
if the latter still shows local capture, report
`engine-direct / physical-bypass-unverified`.

Do not add a large IP geolocation exclusion list as a first fix. Domain rules
cannot create kernel route exclusions, fake-IP resolution can defeat an IP
exclusion, and IPv6/DNS behavior can change the selected path. Test a small
bounded set one change at a time, keep a reversible snapshot, and restore the
known-good profile if the packet tunnel fails or domestic latency worsens.
