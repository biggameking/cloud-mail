---
title: Mihomo Storm Guard Kit
description: Optional local proxy-client configuration kit for reducing periodic connection bursts.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: user
side_effects: local
---

# network-storm-guard —— 代理客户端连接风暴防护套件

## 背景

家用光猫/路由器的 NAT 连接表容量有限（通常几千条）。多台设备同时运行
Clash Party / Mihomo Party 时，默认配置存在三类**周期性后台新建连接**：

1. url-test 分组定时全池测速（默认 300s 一轮，测一轮 = 全部节点各新建一条连接）
2. fallback/自动容灾分组定时健康检查（本机事故版本曾为 90s 全池一轮）
3. 订阅自动更新 + 启动时更新

一旦网络抖动：超时 → 客户端重连/全池重测 → 新连接挤爆连接表 → 更多超时 →
更多重连……**正反馈雪崩**，最终所有设备断网，只能重启光猫清表。

## 方案（三层防线）

| 层 | 手段 | 效果 |
|---|---|---|
| 消灭后台连接 | 所有 url-test/fallback/load-balance 组 `interval: 0`，订阅自动更新全关 | 平时**零**周期性新建连接 |
| 消灭误判 | `timeout ≥ 5000ms`、`max-failed-times: 5`、`lazy: true` | 弱网不误判，切换只由真实流量失败驱动 |
| 故障自愈（可选） | 低频外部探针（如每 60s 一次 HTTP 探测）+ 连续失败才动作 | 全网故障时按分钟级从容切换，不参与风暴 |

## 使用

### macOS / Linux
```bash
# 本套件位于 devrules 仓库 templates/network/mihomo/storm-guard/
bash scripts/fix-macos-linux.sh
# 然后重启 Clash Party / Mihomo Party（或重启内核）
```

### Windows
```powershell
powershell -ExecutionPolicy Bypass -File scripts\fix-windows.ps1
# 然后重启客户端
```

脚本幂等，自动完成：定位数据目录 → 备份 → 安装全局覆写 `storm-guard` →
关闭订阅自动更新 → 语法校验 → 输出验收标准与回滚路径。

## 验收标准

应用重启后，生成到数据目录 `work/config.yaml` 的运行配置中，所有
`url-test` / `fallback` / `load-balance` 组必须满足：

```yaml
interval: 0
timeout: 5000
max-failed-times: 5
lazy: true
```

且 `config.yaml` 中 `autoUpdateProfileOnStart: false`、`profile.yaml` 中无
`autoUpdate: true`。

## 回滚

恢复脚本输出的 `backup-storm-guard-<时间戳>` 目录中的文件，
并删除 `override/storm-guard.js` 及 `override.yaml` 中对应条目，重启应用。

## 已知边界

- 只覆盖桌面端 Clash Party / Mihomo Party（数据目录结构一致的分支均可）。
- iOS/Android 客户端（Stash、Shadowrocket 等）结构不同，不适用本套件。
- 光猫/路由器本身的 NAT 容量问题需另行处理（光猫改桥接 + 路由器拨号）。
- 本套件不改变“节点本身不稳定”的事实，只是保证波动不再被放大成全网雪崩。
- 本套件不管理系统 DNS。macOS 上 Clash Party 只在“内核启动时 TUN 已开启”时
  才把系统 DNS 写成公共 DNS（如 `223.5.5.5`），并应把 `originDNS` 记成
  `Empty`；先启动再在界面打开 TUN 不会设置 DNS。TUN 开着时系统显示该公共
  DNS 是客户端托管状态：查询应被 TUN 劫持成 fake-ip（`198.18.0.0/16`）。
  **不要**用 `networksetup` 钉死公共 DNS，也 **不要**关闭“自动设置系统 DNS”。
  钉死会使查询真正打到阿里 DNS（污染 ChatGPT），并把 `originDNS` 误记成
  公共地址，重启后容易全部超时。验收看 fake-ip 与 TUN 网卡地址，不看
  Wi-Fi DNS 数字本身。排查见 `workflows/network-troubleshooting.md` 第 I 节。

## 可选进阶：QUIC 封禁（慎用，必须收窄范围）

若光猫 NAT 压力仍然突出，可在覆写顶部追加 QUIC 封禁减少 UDP 连接表压力。
**务必收窄到仅境外**：国产 App 普遍优先 HTTP/3，全量封禁会误伤国内直连的
QUIC，而部分 App 回退 TCP 的实现较慢，实测每次首连新域名卡 5-10 秒
（2026-09-25 实战教训）。

```yaml
rules:
  # 仅拦境外 QUIC；国内域名/IP 放行，命中后续 cn 规则走直连
  - AND,((NETWORK,UDP),(DST-PORT,443),(NOT,((OR,((RULE-SET,cn),(GEOIP,CN,no-resolve)))))),REJECT
```

坑位记录：
1. mihomo 的 NOT 逻辑规则只能包含**一条**子规则，多条件需先 OR 包裹再套 NOT，
   否则加载报错 `not rule must contain one rule`（/configs 返回 400）。
2. 规则语法错误时 PUT /configs 会返回 400 且保持旧配置运行，错误原因在
   响应 body 里，不要只看状态码。
3. 验证方式：`GET /rules` 确认首条 payload；再对国内/境外各发一个 UDP:443
   探测包，从核心日志确认分流判决。
