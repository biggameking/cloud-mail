---
title: Network Incident Record
description: Project-owned sanitized evidence record for a resolved network incident and any candidate reusable lesson.
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
schemaVersion: 1
kind: devrules-network-incident
status: resolved
redaction: required
---

# Network Incident Record: <short sanitized title>

> Keep this record project-local unless the user explicitly promotes a
> generalized lesson. Never include passwords, tokens, raw subscription URLs,
> private paths, credential-bearing endpoints, or unredacted screenshots.

## Scope

- Date/time window: `<local time zone>`
- Device/OS/client/version: `<sanitized>`
- Network context: `<home|office|mobile|unknown>`
- Affected application and operation: `<sanitized>`
- Traffic class: `<AI identity|domestic API|ordinary overseas|large asset|unknown>`

## Task boundary and control plane

- Parent task and current phase: `<sanitized; primary task or side issue>`
- Exact resume point after diagnosis: `<stage/operation; preserve parent artifacts>`
- Known-good control-plane baseline: `<final merged config and live route readback>`
- Change authorization: `<standalone explicit network task|read-only diagnosis>`
- Restoration reference and result: `<exact pre-change state; no guessed fallback>`
- Control-plane continuity: `<connected throughout|restored before resume|blocked>`
- Why network was considered: `<persistent/reproducible after other causes were checked>`
- Conversation-safe test: `<read-only|isolated child|independent control channel|not run>`

## Symptom

- User-visible behavior: `<what failed or slowed>`
- First reproducible target: `<domain or service, redact if sensitive>`
- What was explicitly not affected: `<optional>`

## Layered evidence

### Host and system tunnel

- System proxy state: `<observation>`
- TUN/VPN service and interface: `<observation>`
- Default route / bypass state: `<observation>`
- Tunnel-exclusion mechanism and source/fingerprint: `<tun-excluded-routes or equivalent; redacted source identity>`
- Physical-interface control and bypass proof: `<primary interface or unverified>`

### Client and runtime

- Mode and switches: `<rule|global|direct; TUN/VPN; system proxy>`
- Active subscription/override binding: `<observation>`
- Final merged config path or readback identity: `<redacted observation>`
- Relevant live connection/log evidence: `<redacted observation>`
- File-backed update-source drift: `<none|observed and corrected; redacted source identity>`
- Rule action versus capture path: `<engine-direct|proxy|tunnel; do not infer physical bypass>`

### Composition and rules

- Front group and selected real node: `<observation>`
- Residential chain/dialer target: `<observation>`
- Policy module versus subscription data: `<global rule-only module|subscription-bound|unverified>`
- Matching rule and rule order: `<observation>`
- DNS/fake-IP/IPv6/QUIC observations: `<observation>`
- Proxy transport control and readback: `<none|proxy-only QUIC control|other; evidence>`

### Egress and performance

- AI/IP-check route: `<residential|other; redact address>`
- Ordinary overseas route: `<airport|other; redact address>`
- Domestic API route: `<DIRECT|other>`
- Large-asset route: `<front|other>`
- Comparable bounded timing/speed sample: `<optional; no full URLs with secrets>`
- VPN-off/direct-control versus VPN-on path: `<same request; interface, local listener and timing>`

### Provider eligibility (when an AI operation is affected)

- Service/account/model/operation tuple: `<sanitized identifiers>`
- Same-condition A/B invariants: `<account|model|runner|auth|request|timing>`
- Candidate egress A and live route evidence: `<observation>`
- Candidate egress B and live route evidence: `<observation>`
- Provider result: `<reachability|eligibility|model/request|other>`
- Repeatability and final-runtime binding: `<observation>`

## Hypothesis and change

- Root-cause hypothesis: `<layer + evidence>`
- Smallest reversible change: `<exact owned setting>`
- Rollback/snapshot location: `<project-local, no secret copy>`
- Validation command or UI readback: `<sanitized>`

## Final proof

- System layer passed: `<yes/no + evidence>`
- Runtime/composition layer passed: `<yes/no + evidence>`
- Rule-engine direct proof: `<yes/no + exact match>`
- Physical-interface bypass proof: `<yes/no + independent control; never implied by DIRECT>`
- Route-specific egress passed: `<yes/no + evidence>`
- Application behavior passed: `<yes/no + evidence>`
- Residual risk: `<bandwidth|concurrency|expiry|version|unknown>`

## Candidate lesson

- Generalizable invariant: `<one sentence>`
- Evidence boundary: `<what this does and does not prove>`
- Proposed owner: `<rule|workflow|template|route signal|test|keep local>`
- Promotion decision: `<keep local|promote after recurrence|promoted in <change>>`

## Redaction check

- [ ] No password, token, cookie, or bearer material
- [ ] No raw subscription URL or credential-bearing endpoint
- [ ] No private absolute path or sensitive screenshot
- [ ] Exit IP/hostnames are redacted unless explicitly approved
