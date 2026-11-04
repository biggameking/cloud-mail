---
title: TUN Runtime Verification
description: Evidence checklist for proving a desktop tunnel capture path is really installed, plus a readback-first recovery recipe for a capture path that came back as a shell.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: local
---

# TUN Runtime Verification

Use this checklist when a desktop client is configured for a tunnel capture path
and applications still appear to bypass it — and after every restart, resume from
sleep, subscription reload or override change, before trusting the configuration
file.

The claim being tested is narrow, and it should be stated that narrowly: **the
host's traffic is being captured by the client's tunnel device.** A configured
switch, a running core, a listening local port, a visible interface, or a device
packet counter each prove something less than that.

## 1. Read the runtime, not the file

The source file is a request, not a state. Read the live object back from the
running core through its control channel, and read the device and the route
table next to it.

```sh
# The client's control channel; substitute the real socket or port.
# A Unix socket is answered by the core that owns it, so pick the live one.
SOCKET=$(ls -t /tmp/<client>-*.sock 2>/dev/null | head -1)
curl -s --unix-socket "$SOCKET" http://localhost/version
curl -s --unix-socket "$SOCKET" http://localhost/configs

# The host side, read in the same window.
ifconfig <tunnel-device>
netstat -rn -f inet | grep <tunnel-device>
scutil --proxy
```

Two hygiene rules apply to these reads:

- **Take the newest socket and confirm core identity first.** Temporary sockets
  and interface indices are per-run artifacts. A stale socket from an earlier
  run answers for a dead or superseded core and misdirects every later step.
- **Read the core and the host in one window.** A runtime object read minutes
  before the interface read is not evidence about the same state.

## 2. All five indicators must agree

| # | Indicator | Read from | Fails as |
| --- | --- | --- | --- |
| 1 | capture switch is on | runtime object | path disabled |
| 2 | automatic route installation is on | runtime object | path not installed |
| 3 | runtime address list is non-empty | runtime object | shell |
| 4 | that address is actually on the interface | `ifconfig` | shell |
| 5 | route-table entries point at the interface | `netstat -rn` | path not installed |

A device that exists and counts packets while indicators 3–5 fail is a **shell**.
It is the most misleading state in this area, because every switch-level check
reports success and the counters show traffic. Nothing is captured. Report it as
`capture-shell` rather than as working or broken.

## 3. Two observations that are not failure evidence

- **The runtime interface name differs from the configured name.** Normal. The
  core allocates an interface index per start, so the configured name is a
  preference, not an identity.
- **A system identity or continuity daemon holds tunnel units.** Normal
  operating-system behaviour, not a capture conflict. Confirm it is the system
  service before treating a tunnel-unit holder as a competing client.

Both of these have sent real diagnoses in the wrong direction. Record them as
ruled out rather than as findings, so they are not re-investigated later.

## 4. Recovery: reload the merged configuration

A partial settings write may be unable to rebuild the capture path. If the
writable settings object does not carry the address/prefix field, the path can be
re-enabled with every other value correct and still come back with an empty
address list.

```sh
# Preferred: reload the whole merged configuration through the control channel.
curl -s -X PUT --unix-socket "$SOCKET" \
  -H 'Content-Type: application/json' \
  -d "{\"path\":\"<absolute path to the merged config>\"}" \
  'http://localhost/configs?force=true'
```

Then, in order:

1. Re-read the runtime object and confirm indicators 1–3.
2. Re-read the interface and the route table and confirm indicators 4–5.
3. Confirm the client's local listener still accepts a connection.
4. Confirm a real request from a program that does not honour the system proxy
   reaches the intended traffic class, and compare it with the same request
   through the local listener.

For step 4, a shell HTTP client is not automatically such a program: inherited
proxy settings can send its apparent "direct" request through the listener.
Check for those settings without printing values, then explicitly disable
application-level proxy use for the host-path probe (for example,
`curl --noproxy '*'`). Run a separate request with an explicit local proxy and
label both paths. A successful listener request cannot stand in for TUN capture
or the user's application request.

Do not report the path as repaired from the settings echo. Do not treat a single
successful request immediately after a reload as proof either: allow a settling
window and repeat the request before declaring success.

## 5. Readback block

```text
captured at:                 <timestamp; one window>
runtime mode:                <rule|global|direct>
runtime capture switch:      <on|off>
automatic routing:           <on|off>
runtime address list:        <value or empty>
device name (runtime):       <name>
interface address:           <value or none>
route-table entries:         <count and destination classes>
local listener:              <port and whether it accepted a connection>
system proxy:                <on|off — state it, do not infer it>
non-proxy-honouring request: <target class and result>
listener request:            <same target class and result>
verdict:                     <working|capture-shell|disabled|unverified>
```

## 6. Boundaries

- This scaffold proves the **capture path** only. Rule selection, provider
  eligibility, and application behaviour stay separate claims; see section 3 of
  `workflows/network-troubleshooting.md`.
- Do not use this checklist to justify toggling the capture path while an
  unrelated task is in progress. See `rules/network-operations.md`.
- One active capture path at a time is the default. Inventory other tunnel
  clients before attributing observed behaviour to this one.
- Keep the concrete interface names, addresses, sockets and paths in the local
  case record. Nothing here should be promoted into the shared template.
