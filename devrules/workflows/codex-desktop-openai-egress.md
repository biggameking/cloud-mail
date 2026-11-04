---
description: Repair ChatGPT Desktop / Codex Browser Use and Computer Use when a 5s Statsig bootstrap times out on a Clash Party residential chain.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# ChatGPT Desktop OpenAI Egress (Statsig 5s)

Use this workflow when ChatGPT Desktop / Codex (`com.openai.codex`) shows
Browser Use as disabled by organization or region, or Computer Use will not
enable, **and** the desktop log shows a post-login Statsig bootstrap timeout.
Do not use it for account, billing, or `~/.codex/config.toml` failures.

Portable copy-paste prompts for a machine that cannot load this repository
yet: macOS `templates/network/codex-desktop-openai-egress/PROMPT-other-devices.md`,
Windows `templates/network/codex-desktop-openai-egress/PROMPT-windows.md`.
Apply `rules/network-operations.md` gates first: keep the active conversation
alive, do not dump merged YAML or residential credentials, and change only the
OpenAI selector.

## Cause

The desktop client issues one `POST https://chatgpt.com/backend-api/wham/statsig/bootstrap`
after login. The timeout is about **five seconds** and it does not retry except
on HTTP 401. A timeout loads a fallback Statsig client with Browser Use off
(`browser_use_availability_resolved available=false reason=statsig-disabled`).
Official reload is disabled in production, so only a full quit and relaunch
retries bootstrap.

A nested airport dialer plus residential HTTP/SOCKS plus a cold-start burst of
`chatgpt.com` connections can exceed five seconds even when a later `curl` to
the same URL is under five seconds. United Kingdom being an allowed region does
not clear this failure.

## Invariants

- Keep the user's OpenAI **country** policy (typically UK). Mode 1 returns to
  the residential exit after bootstrap. Mode 2 may stay on a UK **airport**
  node until the user selects mode 1 again.
- Do not change other AI classes (Claude / US residential, ordinary airport,
  domestic DIRECT).
- LiveKit / TURN hosts that need UDP stay on SOCKS5. TCP-only `chatgpt.com` /
  `openai.com` may use HTTP CONNECT to the same residential exit.
- Do not replace or wrap the signed ChatGPT binary (`ChatGPT.app` on macOS,
  official `ChatGPT.exe` on Windows). Sparkle or installer updates would
  overwrite a wrapper, and signature checks can fail. A user-level watcher
  is enough: bootstrap starts several seconds after the main process
  appears. On macOS use a LaunchAgent; on Windows use a logon Task
  Scheduler task or equivalent.
- gVisor TUN connection metadata often has empty process names. Do not depend
  on `PROCESS-NAME` rules.
- Inspect Mihomo through the Clash Party control API only.

## Modes

1. **Default, automatic.** On each ChatGPT cold start: select a UK airport
   member (or a nested front group that already contains one) for the OpenAI
   selector, wait until the t0 log shows `available=true` or about 12 seconds,
   then select the residential HTTP/SOCKS member again. Restore any nested
   front `now` you changed.
2. **Manual, persistent.** Keep the OpenAI selector on a UK airport node until
   the user asks for mode 1. Prefer a UK airport object that is already a
   member of the OpenAI selector. If it is not, you may temporarily select a
   nested front group and pin it to a UK node, but say that other chains using
   that front as `dialer-proxy` will share the pin. The better durable fix is
   to add UK airport names to the OpenAI selector in the **existing** override
   (default member remains residential) and reload the kernel when the user
   accepts a brief blip.

## Implementation sketch

1. Confirm Clash Party / mihomo. On macOS try unix sockets
   `/tmp/mihomo-party-*.sock` or `/private/tmp/mihomo-party-*.sock`. On
   Windows discover the control API yourself (named pipe is common; a
   localhost HTTP controller may also exist). Then `GET /version`.
2. Discover the OpenAI selector from `GET /rules` (`chatgpt.com` /
   `openai.com` DomainSuffix), not from guessed emoji names.
3. Classify members: HTTP/SOCKS as residential; VLESS/VMess/SS/Trojan matching
   UK/United Kingdom/英国/🇬🇧 as airport.
4. Switch with `PUT /proxies/{urlencoded-group}` `{"name":"..."}` only. No
   kernel reload for a selector `now` change.
5. Install a user-level watcher. macOS: LaunchAgent `KeepAlive`,
   `pgrep -x ChatGPT` rising edge → mode 1 warmup. Windows: logon Task
   Scheduler task or equivalent watching the official ChatGPT process.
   If saved state is mode 2, keep airport. Do not quit ChatGPT from the
   watcher.
6. Optional desktop shortcut (`.command` on macOS, `.bat`/shortcut on
   Windows) for mode 2 or a manual mode-1 relaunch.
7. Verify on a **full quit and reopen** (current windows cannot retry
   bootstrap): no `Timed out while fetching post-login Statsig bootstrap`;
   `browser_use_availability_resolved available=true reason=available`; after
   mode 1 restore, `https://chatgpt.com/cdn-cgi/trace` still matches the
   intended country (`loc=GB` for a UK policy).

## Rollback

PUT the OpenAI selector back to the residential member. If a nested front was
pinned, PUT it back to the saved `now`. Unload the LaunchAgent or disable
the Windows logon task if the user wants the watcher gone. Do not
force-push or rewrite unrelated override policy.

## Out of scope

Ambient-network flags, Chrome extension `node_repl`, and in-app browser tab
repair belong to `workflows/codex-browser-automation-fix.md`. This workflow
only covers the post-login Statsig gate versus handshake delay.
