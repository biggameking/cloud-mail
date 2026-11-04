---
description: Select and verify an Olares service access path using the current host, application, authentication policy, and supported package format.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: external
document_role: workflow
maturity: experimental
---

# Olares service access

Use this workflow when the task explicitly targets Olares or an owned
`OlaresManifest.yaml`. A generic subdomain, Kubernetes ingress, login page,
or host service does not select Olares. This workflow chooses an access path;
`developer-service-configuration-governance.md` owns account/target authority,
and `network-troubleshooting.md` owns an evidenced network failure.

## Inputs and authority

Identify the current Olares version, exact host and account, selected app and
namespace, service placement, intended clients, and existing exposure policy.
Keep IP addresses, account names, host ports, probe results, and deployment
receipts in the owning project's local records. Re-read them before execution;
one device's topology must never become another project's default.

No live deployment is implied by consulting or accepting this workflow.
Installation, host changes, public exposure, ACL expansion, and production
writes require the authority of the active task and the existing safety gates.
Prepare the smallest reversible package/config delta, its old state, and a
rollback before any authorized mutation. Do not hand-edit a managed gateway.

## Endpoint and authentication contract

Read back the actual entrance URL from the current application's settings or
supported API. Do not construct it from a presumed app-name hash, a remembered
port, an old hostname, or a fixed namespace convention. Verify DNS, scheme,
certificate when HTTPS is selected, route and user/app identity separately.
A local HTTP probe is diagnostic evidence only; it does not authorize sending
credentials over that route or replacing the supported secure client path.

Olares documents system and community route IDs and multiple entrance indices;
`internal` entrances can be reached without authentication through LAN/VPN.
Treat `internal` as a distinct trust decision, not as private SSO. Use `private`
for authenticated UI access unless the task explicitly selects another policy.
[Official network contract](https://www.olares.com/docs/developer/concepts/network)

## Choose one path

### A. Application package with a managed entrance

Prefer an application package when the workload fits the supported container
and resource model. Use an Olares Application Chart with `Chart.yaml`,
`values.yaml`, Kubernetes templates and `OlaresManifest.yaml`; a Compose file
alone is not an installable chart. Follow the current host-compatible packaging
and installation owner; do not assume a historical upload UI still exists.
[Official chart structure](https://www.olares.com/docs/developer/develop/package/chart)

Declare the entrance and its explicit authentication policy in the supported
manifest format, render/lint the chart locally, and review resource and network
permissions. Manifest versions have different compatibility requirements;
match the installed Olares version before selecting fields or upgrading an app.
[Official manifest specification](https://www.olares.com/docs/developer/develop/package/manifest)

### B. Host service with an authorized application bridge

Use this path only when a demonstrated host requirement prevents path A.
First verify that the selected Olares version and namespace network policy
support the proposed bridge. A service listening on a node does not prove pods
may reach it. If the bridge is unsupported, record that exact limitation;
do not bypass namespace or platform restrictions.

Keep the existing private binding while planning. If an address change is
necessary, use the narrowest reachable interface and source restrictions;
verify direct backend access by an unauthorized LAN client is denied. An
authenticated entrance is ineffective when clients can bypass it at the raw
host port. Do not open router ports or bind all interfaces as a shortcut.

A UI proxy does not need a host-root mount, privileged host process access, or
an arbitrary command executor. Those capabilities require a separate reviewed
control-plane requirement; they are not a reusable bridge default. Keep bridge
secrets in the owning deployment's approved secret store.

### C. Explicit L4 protocol exposure

For a non-HTTP protocol, inspect the current manifest's port and ACL contract,
select the required protocol, and read back the assigned endpoint. Do not
assume a universal gateway port or that an HTTP SSO policy protects raw TCP/UDP.
State which clients may connect and how the service authenticates them. Avoid
broad tailnet access; reserve only the needed port and record conflict handling.

### D. Temporary development access

A bounded local diagnostic route may help isolate a failed component. Record
its owner, clients, expiry and removal condition. Keep sensitive payloads on a
supported secure channel and remove temporary exposure after the check. Do not
publish this path as a durable shared-service endpoint.

## Verification and return

A redirect alone does not prove that the service works or that the backend is
private. After an authorized deployment, check all applicable boundaries:

1. Read back the exact app identity, resource state, entrance URL, binding,
   protocol, authentication policy and ACL against the reviewed delta.
2. Confirm an unauthenticated or unauthorized client cannot retrieve protected
   content; for path B, also test the raw backend from an excluded client.
3. Through an authorized session, load the actual application or perform the
   intended protocol operation. Use a second device when cross-device access
   is part of the requested outcome; a same-host probe cannot prove it.
4. Check existing entrances and unrelated services still work. Remove owned
   diagnostic resources and prove rollback restores the prior access state.

Return the chosen path and reason, observed endpoint, allowed clients, actual
success/denial checks, rollback and remaining limits. When no live host was
selected, report a reviewed plan or documentation check, never deployment
acceptance. LarePass access depends on the user's current network mode and
policy; inspect that state rather than changing a system proxy as a side effect.
[Official VPN access guide](https://www.olares.com/docs/one/access-olares-via-vpn.html)
