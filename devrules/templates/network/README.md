---
title: Network Module Templates
description: Index for governed network incident, provider-eligibility, mobile VPN, and Mihomo execution scaffolds.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# Network Module Templates

These templates are execution scaffolds, not drop-in credentials or universal
configuration files. Read `rules/network-operations.md` and
`workflows/network-troubleshooting.md` first.

The short safety rule is: network is the last thing to suspect, the active
conversation must remain connected, and a blocked task must return to its
original stage. If a probe cannot run read-only or through an isolated child
route/independent control channel, do not apply a template or change global
network state.

The routing policy is separate from subscription data. Current nodes may be
switched or refreshed while the stable traffic classes remain domestic
`DIRECT`, ordinary overseas through the current airport/front path, OpenAI
through one authorized static-egress chain, and other former residential/AI/IP
check classes through a separate authorized static-egress chain. Extend a
complete client baseline when possible; do not use a standalone AI/static node
as a replacement for ordinary node selection, and do not silently downgrade a
failed static chain to another route.

Files:

- `network-incident-record.template.md`: sanitized, project-local record for
  a resolved incident and a candidate lesson.
- `mihomo/ai-routing.override.js`: provider-neutral dual static-egress
  chain and traffic-classification scaffold. OpenAI stays isolated from the
  other former static classes. Replace both placeholder sets only at
  execution time from the authorized credential source.
- `mihomo/dns-optimization.override.js`: conservative DNS, fake-IP,
  TCP, and optional QUIC scaffold that preserves existing settings where
  possible.
- `codex-desktop-openai-egress/PROMPT-other-devices.md`: copy-paste prompt
  to repair ChatGPT Desktop Statsig 5s bootstrap timeouts on another
  Clash Party Mac. Pair with `workflows/codex-desktop-openai-egress.md`.
- `codex-desktop-openai-egress/PROMPT-windows.md`: same repair for
  Windows Clash Party; the agent discovers the control API, log path,
  and Task Scheduler watcher.
- `mihomo/storm-guard/`: Clash Party connection-storm kit, QUIC scope
  notes, and paste-ready prompts. Do not use it to pin OS DNS or disable
  `autoSetDNS`.
- `mihomo/PROMPT-macos-clash-party-hygiene.md`: paste-ready prompt to
  audit another macOS Clash Party device against the known-good desktop
  baseline without changing a working TUN.
- `mobile-vpn-verification.md`: Android/iOS evidence checklist; a running
  client core or dashboard is not proof of a system VPN. It keeps rule action,
  system capture, physical-interface bypass and upstream egress as separate
  claims.
- `tun-runtime-verification.md`: desktop capture-path checklist. It requires the
  runtime object, the interface and the route table to agree in one window
  before a tunnel device is called installed, names the two observations that
  are normal rather than faults, and gives the readback-first recovery recipe
  for a capture path that came back as an addressless shell.
- `provider-eligibility-case.example.md`: sanitized AI provider-eligibility
  case showing same-condition A/B evidence without prescribing a country.

The absorbed notes used a local `IP列表.json`-style file as an execution input.
Keep the actual UK/US node values and passwords in the device-local credential
authority or override; do not copy that file, any password, or any private
endpoint into this directory or into a versioned case record.
