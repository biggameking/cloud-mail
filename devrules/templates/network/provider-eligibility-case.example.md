---
title: Provider Eligibility Case Example
description: Sanitized same-condition comparison pattern for provider-specific egress eligibility diagnosis.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
schemaVersion: 1
kind: devrules-network-case-example
status: sanitized-example
redaction: required
---

# Provider Eligibility Case Example

This is a reusable evidence pattern, not a routing preset. Replace every
provider, account, node, timestamp, and path with redacted local observations.

## Observed comparison

- Account/model/runner/auth policy: `<same authorized values in both runs>`
- Request class: `<non-content preflight or bounded operation>`
- Candidate A: `<ordinary airport/front egress>`
- Candidate B: `<verified residential or otherwise eligible egress>`
- Candidate A evidence: `<actual route readback>` + `<provider response>`
- Candidate B evidence: `<actual route readback>` + `<provider response>`

In the historical example, Candidate A was an ordinary US airport egress and
Candidate B was a static UK residential egress. The country names are only
observation labels for that comparison, not a rule for future incidents.

## Interpretation

If both candidates reach authentication and model discovery, but only one
passes the operation-level location, abuse, reputation, or eligibility gate,
classify the incident as provider-specific egress eligibility for that
service/account/operation/time window. Do not conclude that the account is
invalid, that the provider permanently requires one country, or that every
residential IP is acceptable.

An egress accepted by one AI web or API service may still be rejected by a
different provider or operation. Keep that comparison provider-specific.

## Correct repair path

1. Preserve request invariants and run the smallest same-condition A/B.
2. Verify final merged config and live connection evidence for each candidate;
   do not rely on a node label or dashboard alone.
3. Use a passing egress class only after the result is repeatable and the
   route is persistently bound in the final runtime.
4. For an authorized file-backed CLI, refresh the exact isolated store
   without interactive Keychain/OAuth login.
5. Start the real operation only after a non-empty preflight; verify final
   text, artifact bytes, lease cleanup, and downstream contract checks.

## Evidence boundary

This supports a route-specific eligibility hypothesis. It does not prove
permanent country affinity, universal IP cleanliness, account failure, quota
failure, or correctness for another service. Keep raw logs and sensitive
identifiers in the approved local evidence authority.
