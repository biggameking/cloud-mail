---
title: macOS Clash Party Hygiene Prompt For Other Devices
description: Paste-ready prompt to audit another macOS Clash Party / Mihomo Party device against the known-good desktop baseline without pinning OS DNS or touching a working TUN.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: user
side_effects: local
---

# 提示词：在其他 macOS 设备上核对 Clash Party 网络环境

> 用法：在目标设备上打开 AI 助手，整段粘贴「提示词正文」。
> 本提示词只允许只读核对和用户明确同意后的最小改动；禁止钉死系统 DNS。

---

## 以下是提示词正文（复制此线以下全部内容）

我这台 macOS 装着 Clash Party 或 Mihomo Party（mihomo 内核）。请按下面清单
核对网络环境，并只做我明确点头的最小修复。

【硬约束】
1. 先只读侦察，汇报现状，未经我同意不要改 DNS、TUN、系统代理、订阅、覆写、
   节点。已经能上外网且 ChatGPT 正常时，不要为了「看起来更标准」去重启客户端
   或强制结束进程。
2. 禁止：用 `networksetup`（或系统设置）把 DNS 钉成 `223.5.5.5` / `8.8.8.8`
   等公共 DNS；禁止关闭 Clash 的「自动设置系统 DNS」（`autoSetDNS` 必须保持
   true）；禁止打开嗅探「覆盖连接地址」（`override-destination` 保持 false）；
   禁止为了修 DNS 而 kill / 强退 Clash。
3. 系统设置里出现 `223.5.5.5` 不等于 DNS 健康。TUN 开着时，Clash 自己会把
   Wi-Fi DNS 写成这个值，查询应被虚拟网卡拦进内核变成 fake-ip。若查询真的打到
   阿里 DNS，ChatGPT 会被污染，其他网站却可能正常。验收只认 fake-ip，不认
   Wi-Fi DNS 数字。

【已知正常基线（对照，不要盲抄节点/账号）】
- 规则模式 + TUN 开 + 系统代理关
- `autoSetDNS: true`，`originDNS: Empty`（退出客户端时应回到「DNS 自动获取」）
- `disableDnsOnPauseSSID: false`（除非真的配了「特定 Wi-Fi 直连」SSID 列表）
- 嗅探可开，但 `override-destination: false`
- fake-ip，`dns-hijack: any:53`
- TUN 网卡有地址（常见 `utun1500`，`198.18.0.1`）
- `chatgpt.com` / 同类被墙域名解析为 `198.18.x.x`，内核日志目标是域名或假 IP，
  不是 Facebook/`face:b00c` 一类污染地址
- url-test / fallback 组：`interval: 0`、`timeout >= 5000`、`max-failed-times: 5`、
  `lazy: true`（连接风暴防护，见 storm-guard 套件）
- 若封 QUIC：只拦境外 UDP/443，不要全局封，避免国内 App 首连卡 5–10 秒

【第一步：只读侦察，先汇报】
数据目录：`~/Library/Application Support/mihomo-party` 或 `.../clash-party`。
汇报时不要输出订阅链接、节点 UUID、住宅代理账号密码。
读取并对照：
- 进程：Clash 主程序、mihomo 内核是否在跑
- `ifconfig` / 路由：TUN 网卡是否存在、是否有地址；默认路由是否仍在物理网卡
  上同时有 1、128.0/1 一类走 TUN 的拆分路由（有 TUN 即可，不要为改默认路由折腾）
- `networksetup -getdnsservers Wi-Fi`、`scutil --dns` 前几行
- `dscacheutil -q host -a name chatgpt.com`（以及一个未污染对照，如常用国外站）
- 数据目录 `config.yaml`：`autoSetDNS`、`originDNS`、`sysProxy.enable`、
  `disableDnsOnPauseSSID`
- `mihomo.yaml` 与 `work/config.yaml`：`tun.enable`、`override-destination`、
  fake-ip、自动组 interval
- 客户端 helper 日志里最近一次 DNS set/Empty（不要改它）
分类当前状态：
A. TUN 开 + fake-ip 正常 → 健康，停止，不要改。
B. 只有 ChatGPT 等被墙站卡住、其他外网正常 → DNS 劫持未生效（常见：系统 DNS
   落回路由器 `192.168.x.1`，或 `originDNS` 被误记成 `223.5.5.5`）。
C. Clash 里所有节点同时超时 → 先按「内核是否活着 / 入口主机 / 机场故障」排查，
   不要当成 B 去改 DNS。
D. 弹窗 `Start TUN listening error: missing interface address` → 关掉弹窗，
   在软件里重新打开虚拟网卡；不要改 DNS、不要再强杀进程。

【第二步：仅当我同意，且属于 B 时的最小修复】
优先顺序：
1. 确认「自动设置系统 DNS」是开的；`originDNS` 若是 `223.5.5.5` 等公共地址，
   应改回 `Empty`（告诉我再改，改完不要强杀；让客户端按自己的启动顺序写 DNS）。
2. 用客户端 UI 保证 TUN 最终为开。不要用终端钉 DNS。不要开「覆盖连接地址」。
3. 刷新 DNS 缓存后看 `chatgpt.com` 是否变成 `198.18.x.x`；浏览器需完全退出再开。
4. 连接风暴参数若未做，再单独套 storm-guard，不要和 DNS 修复混成一次大改。

【禁止清单（本机已踩过的坑）】
- 关掉自动设置系统 DNS + 把 Wi-Fi DNS 写成 `223.5.5.5`：看起来和健康状态一样，
  查询却不再进 Clash，ChatGPT 污染；`originDNS` 还会被记成这个值，重启后全部超时。
- 打开「覆盖连接地址」当保险：嗅探流量全部在 Clash 里重解析，节点不通时 DNS
  和拨号互相等待，表现为全部超时、API 504。
- 为让设置生效而重启/强杀 Clash：可能弹出虚拟网卡启动失败；正确动作是关弹窗
  再打开 TUN。
- 把「全部节点超时」和「只有 OpenAI 不行」当成同一个问题处理。

【验收（改过之后必须读回来）】
- TUN 网卡存在且有地址
- `chatgpt.com` → `198.18.x.x`
- `autoSetDNS: true`，`originDNS: Empty`
- `override-destination: false`，系统代理关
- 未输出任何密钥或订阅 URL
完成后用中文说明：改了什么、没改什么、还剩什么风险。
