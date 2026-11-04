---
title: Apple App Store Regional Distribution Compliance Matrix
description: Release-scoped evidence matrix for storefront availability and jurisdiction-specific obligations.
ownership: shared
governs: external_service
activation: explicit
enforcement: example
decision_owner: user
side_effects: none
related_workflows:
  - devrules/workflows/apple-app-store-launch.md
last_reviewed: 2026-07-28
---

# Regional Distribution Compliance

Use one copy of this matrix for the exact release candidate and save it as
`regional-compliance.md` in the candidate evidence directory. This is a
decision and evidence record, not legal advice and not a substitute for current
provider readback.

## Release Scope

- Candidate ID:
- Marketing version / build:
- Source commit:
- Intended distribution method: `public` / `private` / `unlisted`
- Availability strategy: `all-current-and-future` / `specific-storefronts`
- Included storefronts or groups:
- Excluded or deferred storefronts or groups:
- Decision owner:
- Checked at:
- Valid until:

Public/private/unlisted distribution method is not the same decision as
country or region availability. Record each separately and verify the current
Apple transition rules before changing either.

## Jurisdiction Matrix

| Jurisdiction or storefront group | Targeting | Trigger and applicability | Required evidence or permit | Current official sources | Project decision | Owner | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Global availability control plane | included / excluded / deferred | Selected countries or regions, future-region behavior, contracts, tax, rating, content rights, localization, support, price/IAP availability | Approved region decision plus App Store Connect country/region status readback |  |  |  | unassessed |
| European Union / DSA | included / excluded / deferred | Account declaration plus app-specific trader status; trader status is a legal self-assessment, not an automatic inference from one revenue fact | Verified trader/non-trader decision; if trader, verified public address, phone, email, payment details, and app-specific display state |  |  |  | unassessed |
| China mainland / MIIT | included / excluded / deferred | Whether the app conducts internet information services in China mainland; App Store Connect filing-number requirement; content-specific permits | Current filing applicability decision; valid filing number and metadata match when applicable; app-visible filing number/link; game, publishing, religion, news, or other triggered permits; storefront status readback |  |  |  | unassessed |
| Other triggered storefronts | included / excluded / deferred | App category, rating, content, tax, game, medical, financial, encryption, consumer, or local permit triggers | One row per triggered jurisdiction, current primary source, decision, evidence, and provider status |  |  |  | unassessed |

Allowed status values for this human-owned matrix are `unassessed`,
`awaiting_legal_decision`, `blocked`, `verified`, and `not_applicable`.
`not_applicable` still needs a rationale and current source.

## China Mainland Evidence Checklist

- [ ] The project owner explicitly chose `include`, `exclude`, or `defer`; no
      global-launch default silently included China mainland.
- [ ] Current Apple App Information and per-country availability status were
      checked for the exact app.
- [ ] Current MIIT applicability was assessed against the app's actual network
      resources and services. "Free", "offline", or "low cost" was not treated
      as a universal exemption or universal filing trigger without current
      authoritative support.
- [ ] When filing applies, the operator identity, app name/localization,
      domain/IP or other network-resource information, service description,
      filing number, in-app display/link, and Apple metadata match.
- [ ] Content-specific permits were assessed, including the currently
      applicable game, publishing, religion, news, education, film/television,
      or other regulated-content requirements.
- [ ] Provider-specific estimates such as domain-real-name waiting periods,
      cloud review time, server/domain reuse, or expedited processing remain
      operational observations, not permanent regulatory rules.
- [ ] Public-security international-network filing, cybersecurity
      classification, algorithm, generative-AI, data-export, or other regimes
      were separately scoped when the product facts trigger them. A generic
      "complete public-security filing within 30 days of app launch" statement
      was not assumed to apply to every app.
- [ ] Adding or removing China mainland availability is handled as a separately
      approved App Store Connect availability mutation with readback. A new
      binary or version submission is required only when current Apple state or
      a substantive product/compliance change proves it necessary.

## EU DSA Evidence Checklist

- [ ] Trader status was self-assessed using the current legal and Apple
      guidance; monetization is a factor, not the only universal test.
- [ ] The account-level declaration/contact verification and app-specific
      trader status have separate evidence references and lifecycle dates.
- [ ] If trader, the product-page address, phone, and email are verified and
      acceptable for public display; organization and individual account
      requirements were distinguished.
- [ ] If non-trader, the user-facing consequence disclosed by Apple was
      reviewed.
- [ ] This candidate read back the app-specific trader selection and display
      state. It did not repeat account document/contact verification unless a
      contact/trader/account change, Apple blocker/re-verification request, or
      explicit audit reopened that lane.
- [ ] DSA evidence stores only status, trigger, dates, and non-secret
      references; no address, phone, email, bank statement, account/balance,
      identity document, or document image is copied into devrules.

## Stable Source Entry Points

For each release, refresh the policy/applicability snapshot and record current
URLs, `checkedAt`, and `validUntil`. Reuse still-valid account/app verification
evidence by reference; do not replay its interactive setup merely because a
new version is shipping:

- Apple, manage country or region availability:
  <https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/manage-availability-for-your-app-on-the-app-store>
- Apple, per-country availability statuses:
  <https://developer.apple.com/help/app-store-connect/reference/app-information/app-and-submission-statuses>
- Apple, app information and regional permits:
  <https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/>
- Apple, EU DSA trader requirements:
  <https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements/>
- MIIT, APP filing notice (工信部信管〔2023〕105号):
  <https://www.miit.gov.cn/zwgk/zcwj/wjfb/tz/art/2023/art_920db564162e4312916a01bed6540ad8.html>
- MIIT, official interpretation:
  <https://www.miit.gov.cn/zwgk/zcjd/art/2023/art_39b4f1acc36745b98478e0ec3e07128d.html>
