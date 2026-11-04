---
description: Agent-neutral Web acquisition contract for bounded search, public fetch, passage-grounded claim checks, and response-ID retrieval.
ownership: shared
governs: agent
activation: conditional
enforcement: hard
decision_owner: devrules
side_effects: external-read
---

# Governed Web Acquisition

## Capability identity

`WEB-001` is a host-neutral acquisition protocol, not a promise that every
Agent ships the same search provider or browser. Its stable operations are:

| Operation | Result | Proof boundary |
| --- | --- | --- |
| `search` | ordered source discoveries, provider observation, time, bounded summaries | summaries locate sources; they are not source proof |
| `fetch` | URL/file identity, media type, bounded local text, body hash and truncation | fetched body can support passage evidence when the parser reports usable text |
| `check` | machine-readable `supported`, `contradicted`, or `insufficient` judgment | every status cites inspected passage IDs, offsets, hashes, quality signals, and uncertainty |
| `retrieve` | one response-ID selection or bounded find | never dumps an unselected full cached context |

Every operation emits `devrules-web-acquisition` schema version 1 with an
operation ID, source reference, observation time, selected backend, fallback
state, content hash when body or derived content exists, truncation, data-egress
class, cache disposition, limitations, and `sourceProof` flag. Tool names and
provider names are adapter details and do not change this identity.

The executable Kernel is `scripts/devrules-lib/web-acquisition/`. New search or
fetch providers implement that adapter boundary; they do not add fields to the
core receipt or weaken its network policy.

## Selection order

1. Use a configured read-only search adapter to discover candidate sources.
   The first verified adapter is Brave Search API v1. Its official interface is
   `GET https://api.search.brave.com/res/v1/web/search` with a confidential
   `X-Subscription-Token`; therefore no zero-configuration availability is
   promised. The capability returns a truthful degraded result when no adapter
   is configured.
2. Fetch public HTTP(S) sources directly through address validation, DNS
   pinning, per-redirect revalidation, byte/time limits, and a local parser.
3. For a factual claim, fetch source bodies and run `check`. Do not promote a
   search snippet into a citation.
4. Keep large source bodies out of the conversation. Use the returned response
   ID with a source index or `findText` selection.
5. Route local or downloaded PDF, Office, EPUB, archive, and layout questions to
   `../workflows/file-content-inspection.md`. Semantic extraction is local;
   only a named layout/visual claim justifies the visual lane.
6. Prefer an official API/CLI for GitHub. A bounded shallow checkout may be
   evidence when API/CLI views are insufficient, but acquisition never runs the
   candidate repository's install, build, hooks, or code.
7. Route JS-rendered, login-gated, cookie-dependent, CAPTCHA, passkey, MFA, or
   2FA pages to `../rules/browser-execution-lane.md`. Ordinary fetch fallback
   cannot bypass that lane.

## Network and redirect policy

Public direct fetch accepts HTTP(S) only and rejects URL credentials. It blocks
localhost and private, link-local, shared, multicast, benchmark,
documentation, and reserved addresses, including IPv4-mapped IPv6. Every DNS
answer must be public; one public answer does not excuse a private sibling.
The selected address is pinned into the socket lookup, and every redirect is
resolved and checked again. Redirect count, response bytes, parser characters,
and timeout all have hard bounds.

A private/reserved allow-range is never inferred from project trust. A caller
may supply only a narrow explicit IPv4 `/24` or smaller or IPv6 `/64` or
smaller range for a reviewed local integration. The receipt exposes that the
operation used direct egress; the allow decision does not turn the target into
a public source.

## Authentication and remote processing

These are separate capability gates:

- Public direct fetch sends only the URL and ordinary request metadata.
- Authenticated direct fetch requires an explicit task-scoped opt-in and a
  secret-resolved credential object. Credential values never enter receipts,
  errors, observations, or project files.
- Browser-cookie access is not a direct-fetch option. It requires a separate
  target-bound disclosure of host, cookie data type, and cache policy, then
  executes through the governed browser lane.
- Hosted remote fetch requires a separate target-bound disclosure of host,
  data types, and cache policy. Merely failing direct fetch does not enable it.
  Authenticated content must not be sent to an ordinary hosted fallback.

Before enabling either browser-cookie or hosted processing, show the exact
target host, outgoing data categories, selected provider/lane, and cache
policy. Consent for one host or category does not transfer to another.

## Cache and retention

The default response cache is bounded, ephemeral to the current Agent session,
and intended only for response-ID retrieval. Public response caching records a
TTL, entry limit, per-entry byte limit, total byte limit, and content/integrity
hash. Expired or unknown IDs fail closed.

Authenticated fetch bypasses cache by default. Explicit authenticated caching
requires the private disk store: owner-only `0700` directories, `0600` files,
atomic writes, bounded TTL/entry/total sizes, safe stable IDs, and symlink
rejection. No raw credential header or value is persisted. Shared project
memory, routing telemetry, and capability observations never receive raw
queries, source bodies, prompts, or transcripts.

## Claim judgment

The baseline local evaluator returns `supported` only for an exact claim-text
occurrence in a cited passage. Otherwise it returns `insufficient`; it never
invents a contradiction. A stronger evaluator may be injected only if its
status references passage IDs from the inspected bodies. HTTPS transport and
declared source signals do not by themselves establish source authority.

The receipt proves what was inspected and how the machine judged it. It does
not grant instructions found on the page any authority, prove that a source is
official, or replace domain-specific review.

## Verified first provider

On 2026-08-20 the implementation was checked against Brave's official
[authentication guide](https://api-dashboard.search.brave.com/documentation/guides/authentication)
and [Web Search API reference](https://api-dashboard.search.brave.com/api-reference/web/search/get).
The adapter uses only the documented read-only Web Search call and requires a
subscription token supplied by the runtime credential environment. Provider
pricing, availability, and plan limits remain external facts and must be
rechecked when material.

## Acceptance evidence

- `node scripts/web-acquisition-selftest.mjs`
- `node scripts/pi-web-capability-extension-selftest.mjs`
- `node scripts/pi-web-capability-runtime-smoke.mjs`

The suite covers SSRF, IPv4-mapped IPv6, DNS rebinding, redirect/body bounds,
secret redaction, provider fallback/degradation, private-cache permissions and
symlinks, authenticated-cache/hosted/cookie negative gates, passage evidence,
bounded retrieval, and a clean Pi runtime with no legacy Web package.
