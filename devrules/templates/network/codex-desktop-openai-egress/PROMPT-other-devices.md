---
title: ChatGPT Desktop OpenAI egress prompt for other devices
description: Copy-paste prompt to repair Statsig 5s bootstrap timeouts on another Mac running Clash Party, without requiring this repository yet.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: user
side_effects: local
---

# 提示词：在其他电脑上修复 ChatGPT 桌面版 Browser Use / Computer Use（Statsig 5 秒超时）

> 用法：在目标 Mac 上打开 Cursor / Claude / Codex 等助手，从「以下是提示词正文」起整段粘贴。
> 目标设备若已能读本仓库，优先按 `workflows/codex-desktop-openai-egress.md` 执行，本文件作对照。

---

## 以下是提示词正文（复制此线以下全部内容）

我这台 Mac 用 Clash Party（mihomo 内核）。ChatGPT 桌面版（也叫 Codex，bundle id `com.openai.codex`，应用一般在 `/Applications/ChatGPT.app`）设置里 Browser 显示「Disabled by your organization or unavailable in your region」，Computer Use 也开不了。

请按下面做**链路侧修复**。只改 OpenAI 相关策略组的当前选中项和一台用户级监视器；不要改 Claude / 其它 AI 的出口国家策略；不要把住宅代理的用户名密码、合并后的 `config.yaml`、进程命令行里的密钥打印出来。Clash 状态只通过控制 socket 或元数据查看。代码注释用英文。

【根因（已在其它设备证实，请先用日志确认是不是同一件事）】
1. 新版客户端登录后只发一次  
   `POST https://chatgpt.com/backend-api/wham/statsig/bootstrap`  
   拉功能开关。超时大约 **5 秒**，失败**不重试**（只对 HTTP 401 重试）。超时后 Browser Use 的 Statsig gate 为 false。
2. 日志：`~/Library/Logs/com.openai.codex/<年>/<月>/<日>/*-t0-*.log`  
   失败特征：`Timed out while fetching post-login Statsig bootstrap`，随后  
   `browser_use_availability_resolved available=false reason=statsig-disabled`。
3. 正式版里「重新加载窗口」是关的，只有**完全退出再打开**才会重新拉 bootstrap。当前已打开的窗口补不上开关。
4. 常见真正变慢的不是 chatgpt.com 源站，而是：机场前置握手 + 住宅 HTTP/SOCKS 再握手 + TLS，再叠加冷启动时一大堆 `chatgpt.com` 并发。单独 `curl` 小于 5 秒**不能**证明桌面冷启动也能小于 5 秒。
5. 请先排除：账号套餐本身禁止、`~/.codex/config.toml`、DNS 污染（可暂缓）、出口国家其实不在允许区。英国从 2026-06-16 起已开放 Computer Use；若日志已是 `statsig-disabled` 且账号允许，按超时修，不要当成地区封禁。

【硬约束】
- 保留用户现有出口国家策略：OpenAI 通常要英国；Claude 等其它 AI 若已是美国住宅，不要改。
- 不要替换或包一层签名后的 `ChatGPT.app` 可执行文件（Sparkle 更新会冲掉，也可能验签失败）。不要改 Dock 去指向假的 ChatGPT.app。
- 不要重载 Clash 内核，除非要把「英国机场节点」写进 OpenAI 选择组的成员列表，并且用户明确接受短暂断网。选择组 `now` 用 `PUT` 即可。
- 不要动 TUN 全局栈、系统代理、其它分流，除非没有别的办法且用户同意。
- LiveKit / TURN（`chatgpt.livekit.cloud`、`host.livekit.cloud`、`turn.livekit.cloud`）需要 UDP，应继续走 SOCKS5；不要为了省 RTT 把它们改成 HTTP CONNECT。
- `persistent.oaistatic.com` 这类大更新包不要扫进住宅线。
- 虚拟网卡若是 gVisor，连接元数据里进程名经常是空的，不要依赖 PROCESS-NAME 规则。

【第一步：侦察（动手前先汇报）】
1. Clash Party 是否在跑。控制口候选：  
   `/private/tmp/mihomo-party-*.sock`、`/tmp/mihomo-party-*.sock`  
   对能通的 socket 请求 `GET http://localhost/version`（`--unix-socket`）。
2. `GET /rules`，找出 `chatgpt.com` / `openai.com` 的 DomainSuffix（或等价）指向哪个**策略组**。不要猜组名表情符号。
3. `GET /proxies/<组名>`：成员列表、当前 `now`、各成员 `type`。  
   HTTP/SOCKS5 视为住宅候选（优先 HTTP）；VLESS/VMess/SS/Trojan 且名称匹配 UK / United Kingdom / 英国 / 🇬🇧 视为英国机场。
4. 读最新 `*-t0-*.log`，确认是 Statsig 超时而不是别的错误。把结论用中文告诉我，**先不要改**，等我对「侦察结果」点头后再改。若我已经在这条提示词里授权「直接修」，则侦察后立即做。

【第二步：两种模式】
**模式一（默认，每次打开官方客户端自动做）：**  
ChatGPT 主进程从无到有时：立刻把 OpenAI 组切到英国机场（组里有英国机场成员就直接选；没有则只能选「组内已有的前置组」并把它钉到英国节点，同时告诉我这会让共用该前置组做 dialer-proxy 的其它链路暂时共用这个英国节点）。等日志出现  
`browser_use_availability_resolved available=true`  
或大约 12 秒，再把 OpenAI 组切回住宅 HTTP/SOCKS，并把你改过的前置组 `now` 恢复。  
用 LaunchAgent（`KeepAlive`）跑监视脚本即可，`pgrep -x ChatGPT` 轮询大约 0.25 秒。监视器**不要**退出或打开 ChatGPT。资源占用应可忽略。

**模式二（手动，持续机场）：**  
用户明确要求时，让 OpenAI 组一直停在英国机场，直到再选模式一。更好的长期做法：在**现有** Clash 覆写里，把英国机场节点**追加**为 OpenAI 选择组的成员，默认第一项仍是住宅；下次用户同意时再重启内核。这样模式二不必借用前置组。

再提供一个可双击的 `.command`：给模式二，或「当前窗口已经灰了、需要立刻退出重开补一次模式一」。日常打开仍用官方 `/Applications/ChatGPT.app`。

【第三步：实现细节】
- 切组：`PUT` 控制口 `/proxies/{URL编码的组名}`，JSON `{"name":"节点或子组名"}`。失败时 Clash 会说 proxy not exist，说明该名称不在组成员里。
- 监视脚本和状态文件放在用户目录下，例如  
  `~/Library/Application Support/codex-egress-warmup/`  
  日志 `~/Library/Logs/codex-egress-warmup.log`。不要把密钥写入这些文件。
- 启动时若监视器发现 ChatGPT **已经在跑**，不要对这次做加速（开关已经错过）。告诉我：**请完全退出再打开一次**才会生效。
- 代码用 Python 3 或 zsh 均可，但要通用：用规则 API 发现组，不要写死某一台机器的组名。注释英文。

【第四步：验收】
1. 完全退出 ChatGPT（若有「退出」确认框就点退出），再打开官方客户端。
2. 等约 45 秒，读最新 `*-t0-*.log`：  
   - 没有 `Timed out while fetching post-login Statsig bootstrap`  
   - 有 `browser_use_availability_resolved available=true` 且 `reason=available`
3. 模式一切回住宅后，`curl -s https://chatgpt.com/cdn-cgi/trace` 的 `loc=` 仍符合用户的 OpenAI 国家策略（英国则为 `GB`）。不要把完整住宅 IP 写进 git 或对话里的长期记录。
4. 建议连续冷启动 2 次。Claude 等其它 AI 出口不变。

【回滚】
`PUT` OpenAI 组回到住宅成员；若钉过前置组则恢复其原来的 `now`。卸载 LaunchAgent 即关闭自动模式一。不需要重载内核。

【不要做】
不要上 Docker。不要把 Dock 图标改成假启动器。不要读取或打印覆写里的 username/password。不要扩大成「优化所有节点」或重写整份订阅。

【做完后用中文告诉我】
Clash 是否在跑、OpenAI 组名、住宅成员、英国机场成员是否已在组内、模式一监视器是否已加载、验收日志是否通过、还需要我点一次「重启内核」才能把英国机场写进组成员吗。
