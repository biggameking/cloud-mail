---
title: Platform Localization Interaction Contracts
description: Platform-native language selection, persistence, rendering, routing, and verification contracts.
ownership: shared
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
last_reviewed: 2026-07-30
---

# Platform Localization Interaction Contracts

Do not impose one language picker or runtime model on every product. Discover
the project platform and existing behavior, then select and document the
matching contract below. If the product spans platforms, each platform has its
own interaction contract while sharing source-language and terminology policy.

## Common Contract

Every platform must define:

- supported, source, default, and fallback locales;
- resolution precedence across explicit user preference, account/workspace
  preference, route or document locale, system/browser locale, and default;
- persistence and cross-device synchronization ownership;
- whether switching is immediate, requires screen recreation, or follows a
  system setting;
- formatting locale for dates, numbers, currency, units, lists, plurals,
  relative time, names, and addresses;
- document language and direction, accessibility language, and RTL behavior;
- what happens when a locale or key is unsupported;
- runtime checks for selection, persistence, navigation/state preservation,
  formatting, accessibility, and missing-key visibility.

## Web

- Choose whether locale is encoded in the URL, account/workspace preference,
  cookie/storage, browser negotiation, or a documented combination.
- Preserve route, query, filters, form state, and safe navigation state when
  switching.
- Server rendering and client hydration must resolve the same locale.
- Set `html[lang]` and `dir`; update them on client-side switches.
- Generate canonical/hreflang metadata only when localized public routes
  genuinely exist.
- Load route/feature message bundles on demand when the framework supports it;
  avoid shipping every locale and namespace in the initial bundle.
- Verify cache keys and CDN behavior include locale where rendered output
  differs.
- Put a visible picker in a discoverable global or account setting location
  only when the product owns in-app switching.

Runtime evidence checks: `localized-render`, `formatting`,
`locale-selection`, `route-preservation`, and `document-language`.

## Apple Platforms

- Prefer the system/per-app language setting unless the product has a real
  requirement for immediate in-app switching.
- Use String Catalogs or the project’s established compiled resources; keep
  app, package, widget, extension, and InfoPlist ownership explicit.
- Use `String(localized:)`, `LocalizedStringResource`, SwiftUI’s localized
  string keys, or the existing typed wrapper consistently.
- Use locale-aware Foundation formatters; do not concatenate grammatical
  fragments.
- Verify app relaunch/state restoration where language changes require process
  or scene recreation.
- Include accessibility labels/hints, widgets, notifications, intents, and
  permission-purpose descriptions in coverage where shipped.

Runtime evidence checks: `localized-render`, `formatting`,
`locale-selection`, `state-restoration`, `accessibility-language`, and
`dynamic-type-layout`.

## Android

- Prefer platform per-app language APIs or the established AppCompat locale
  integration; document minimum-OS fallback behavior.
- Use `strings.xml`, `plurals`, string arrays, and Compose/resource accessors;
  avoid building sentences from fragments.
- Preserve navigation and user state across Activity recreation.
- Keep product locale support aligned with resource qualifiers and generated
  locale configuration.
- Verify content descriptions, notifications, widgets, shortcuts, and
  manifest-visible labels where shipped.

Runtime evidence checks: `localized-render`, `formatting`,
`locale-selection`, `state-restoration`, `accessibility-language`, and
`configuration-recreation`.

## Flutter And Other Cross-Platform Runtimes

- Use the project’s generated localization API and authoritative ARB/resource
  workflow.
- Keep platform-hosted labels and permissions in native resources as well as
  runtime UI messages.
- Decide whether locale state is device-only, account-owned, or route-owned;
  preserve navigation state across changes.
- Verify every shipped host platform, not only the shared widget tree.

Runtime evidence checks: `localized-render`, `formatting`,
`locale-selection`, `state-restoration`, `host-resource-coverage`, and
`layout`.

## Desktop

- Follow the native platform setting unless the product owns an explicit
  preference.
- Cover menus, keyboard command titles, tray/menu-bar surfaces, dialogs,
  installers/updaters, file operation errors, and accessibility metadata.
- Verify restart semantics and persistence when runtime switching is not
  supported.

## Non-UI Delivery

Emails, push notifications, PDFs/exports, generated reports, API-rendered
messages, help content, store metadata, and CMS records are product surfaces.
They need an explicit locale source (recipient, document, account, request, or
release locale), separate templates/resources, formatting tests, and fallback
behavior. Never infer a recipient’s language from UI state when a durable
recipient/document locale exists.

Service-only runtime evidence additionally records `delivery-locale`.

## RTL And Layout

If any required locale is RTL, runtime acceptance must cover direction,
mirroring, mixed-direction text, icons with semantic direction, input behavior,
and navigation. Translation completeness alone is insufficient.

## Protected Decisions

The Agent may infer and implement framework-standard behavior when existing code
and configuration make it clear. It must ask before changing product-wide
language precedence, account synchronization semantics, public URL structure,
SEO indexing, regulated copy, or an interaction that materially changes user
experience.
