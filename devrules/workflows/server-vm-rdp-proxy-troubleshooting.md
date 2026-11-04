---
description: Playbook for recovering RDP into a QEMU VM behind a k8s proxy chain on a host that also runs mihomo TUN, with layered packet probes and real-client verification.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
document_role: workflow
maturity: validated
---

# Server VM RDP + TUN Proxy Troubleshooting

Use this workflow when a remote desktop (RDP/VNC) into a VM on the shared
server stops working, when the server also runs a transparent TUN proxy
(mihomo/Clash TUN mode), and when traffic crosses a k8s proxy chain
(ingress gateway → service ClusterIP → DNAT → VM). It distills the
2026-08-31 incident where RDP into the Windows VM broke for two independent
reasons at once.

## Reference topology (olares server)

```text
client → 192.168.1.236:47836          (host openresty, L4 TCP+UDP)
       → 10.233.12.135                 (bfl-0 ingress service)
       → bfl-0 openresty               (resolver: coredns 10.233.0.3, proxy_pass $h)
       → windows-svc 10.233.11.123:3389 (ClusterIP, IPVS)
       → pod 10.233.98.164:3389        (DNAT in QEMU container netns)
       → 172.30.98.164:3389            (Windows TermService)
```

Key facts of this host:

- mihomo TUN (`Meta` interface, `auto-route: true`, `dns-hijack: any:53`)
  captures most host traffic; `route-exclude-address` decides what bypasses it.
- k3s: pod CIDR `10.233.64.0/18`, service CIDR `10.233.0.0/18`, IPVS mode,
  calico CNI (legacy iptables).
- QEMU VM (dockur/windows): persistent disk `/storage/data.img`, VFIO iGPU
  passthrough, monitor `telnet:127.0.0.1:7100` inside the QEMU container netns,
  VNC 5900/5700, noVNC 8006.

## The two-fault pattern (lesson of the incident)

RDP broke while the VM looked "hung", but the true chain of faults was:

1. **Primary (proxy side):** mihomo TUN swallowed the k8s DNS **replies**.
   - The ingress gateway resolves `windows-svc...` at request time through
     `10.233.0.3`. coredns's reply (src port 53) re-entered the host netns and
     was routed into the `Meta` TUN interface; mihomo's `dns-hijack: any:53`
     treated it as its own DNS traffic, found no matching pending query, and
     dropped it silently.
   - Symptom: nginx `host not found in resolver`, `bytes from/to upstream: 0/0`
     — the client packet was never forwarded to the VM at all.
   - Fix: add internal ranges to mihomo `route-exclude-address`
     (`10.233.0.0/16`, `169.254.0.0/16`, `172.16.0.0/12`, `192.168.0.0/16`)
     and restart mihomo. DNS recovered in milliseconds.
   - Why replies were affected but queries were not: mihomo's ip-rule set
     bypasses TUN only for **dport 53** (outgoing queries); replies have
     **sport 53** and followed the normal table, which mihomo's auto-route
     sends through `Meta`.
2. **Secondary (VM side):** Windows had sat on a stale white screen for
   hours (suspected Fast Startup resuming a broken display state from
   hibernation). TermService accepted TCP but reset old-style handshakes.

The incident teaches: **when a proxied endpoint stops answering, prove which
hop dropped the packet before blaming the endpoint.** Here the VM was a
decoy for most of the session.

## Diagnosis procedure

### 1. Bound the chain hop by hop

Test each hop independently, from the far end inward:

```text
a. VM direct (inside QEMU container netns): 172.30.98.164:3389
b. Pod IP from host:                       10.233.98.164:3389
c. ClusterIP:                              10.233.11.123:3389
d. Gateway egress:                         192.168.1.236:47836
e. Client view:                            same as d, from another device
```

Record for each hop: TCP accept / RST / timeout / data reply. A RST at (a)
while (d) times out means both the VM service and the gateway are involved.

### 2. If the gateway resolves names dynamically, test DNS first

A gateway using nginx `resolver` + variable `proxy_pass` resolves **per
request**. Its DNS failure is invisible to the client (plain timeout). Check:

- gateway error log for `host not found in resolver` / `could not be resolved`;
- DNS from the gateway's own netns to the ClusterIP **and** to a coredns pod
  IP (the ClusterIP path can die even when the pod-IP path works).

### 3. Layered packet probes (iptables no-op markers)

To find where a specific packet dies, insert counter probes at every boundary.
Two hard-won rules:

- **Use a no-op target, never ACCEPT, for probes.** `ACCEPT` terminates the
  packet in that table and consumes it from all later probes. The reliable
  no-op is `-j MARK --set-xmark 0x0/0x0` (matches, counts, keeps the packet).
- **Probe the exact flow** (e.g. `--dport <query-sport>`) to avoid counting
  unrelated traffic, and always delete probes after reading counters.

Probe positions that matter on this host (in order):

```text
raw  cali-PREROUTING (top / after MARK or 0x40000 / bottom)
mangle cali-PREROUTING (top / bottom)          <- packet died here in the incident
nat  PREROUTING (top) / cali-PREROUTING / KUBE-SERVICES
filter PREROUTING / FORWARD (top) / INPUT / OUTPUT
calico: cali-FORWARD, cali-from-wl-dispatch, cali-to-wl-dispatch,
         cali-fw-<veth>, cali-tw-<veth>, per-pod policy chains
```

Read the verdict at the first position whose counter stops. In the incident
the DNS replies entered FORWARD with `iif=Meta` (mihomo re-injection) instead
of `iif=cali+`, which also explains why calico mark-based dispatch behaved
unexpectedly: calico marks `in=cali+` only, so TUN-re-injected packets take a
different dispatch path.

### 4. Verify the endpoint with a real client, not only a probe

An old-style raw X.224 Connection Request
(`03 00 00 14 0e 00 01 03 00 00 00 03 03 00 18 03 00 00 08 00 01 00 00 00`)
can be RST by a Windows TermService that still serves real clients sending a
proper `RDP_NEG_REQ`. **A failing raw probe is not proof the service is dead.**
Converse evidence: the real client (mstsc) connected successfully while every
raw probe RST. To check the VM visually without RDP:

- QEMU monitor `screendump /tmp/x.ppm` (PPM; analyze with pixel statistics —
  brightness map, non-white region scan, two-frame diff for animation);
- noVNC: host `8006` → `windows-svc` ClusterIP (service `novnc-tcp`,
  `socat TCP-LISTEN:8006,reuseaddr,fork TCP:10.233.11.123:8006`);
- then have the user (or the operator) click through the actual screen.

## VM-side operations

- QEMU monitor from the host: `sudo nsenter -t <qemu-pid> -n` then connect to
  `127.0.0.1:7100`. Commands: `info status`, `screendump <file>`, `sendkey
  ctrl alt delete`, `system_reset` (soft), `quit` (cold).
- **`quit` kills QEMU → the container exits → k3s recreates it = cold boot.**
  This is the intended recovery path for a stuck VFIO iGPU, but do not send
  `quit` casually while scripting (close the socket instead).
- Soft reboot (`system_reset`) may not re-initialize VFIO GPU passthrough;
  a white/static screen after soft reset argues for a cold boot.
- **Windows Fast Startup:** a "cold" boot can still resume from
  `hiberfil.sys` (fast startup = hibernation), restoring a broken display
  state. A real reboot from within Windows re-initializes drivers. If
  cold boots reproduce the same broken screen, boot into Windows and reboot
  from the OS, or disable fast startup.
- VM network endpoints (from inside the QEMU container netns):
  Windows IP `172.30.98.164`; SMB 445, RDP 3389, RPC 135 as liveness probes.

## Fix checklist for the TUN/k8s coexistence

```yaml
# /etc/mihomo/config.yaml
tun:
  route-exclude-address:
    - 10.233.0.0/16   # k3s pod + service CIDRs (both inside /16)
    - 169.254.0.0/16  # link-local / docker bridges
    - 172.16.0.0/12   # container bridges (VM bridge 172.30.x.x included)
    - 192.168.0.0/16  # LAN
```

After `systemctl restart mihomo`, verify from a gateway pod netns that both
ClusterIP DNS and pod-IP DNS answer. Keep a config backup with timestamp.

## Closing the case

1. Re-run the same raw probe and a real-client (or noVNC) check from the
   same vantage points; record both results.
2. Capture the merged known-good state: mihomo config diff, systemd services
   added (`novnc-tcp`), gateway resolver behavior, VM uptime/boot mode.
3. Record a devrules debug case with the two-fault structure so the decoy
   pattern is searchable by symptom ("rdp timeout" / "host not found in
   resolver" / "tun dns").
