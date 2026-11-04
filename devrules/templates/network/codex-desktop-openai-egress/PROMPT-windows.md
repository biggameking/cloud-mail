---
title: ChatGPT Desktop OpenAI egress prompt for Windows
description: Copy-paste prompt to repair Statsig 5s bootstrap timeouts on a Windows Clash Party machine.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: user
side_effects: local
---

# 提示词：在 Windows 上修复 ChatGPT 桌面版 Browser Use / Computer Use（Statsig 5 秒超时）

> 用法：在目标 Windows 上打开 Cursor / Claude / Codex 等助手，从「以下是提示词正文」起整段粘贴。
> 目标设备若已能读本仓库，优先按 `workflows/codex-desktop-openai-egress.md` 执行，本文件作对照。
> 这是 Mac 版提示词的 Windows 对应件，根因与修复思路相同，落地方式按 Windows 自己找。

---

## 以下是提示词正文（复制此线以下全部内容）

我这台是 Windows。用 Clash Party（mihomo 内核）。ChatGPT 桌面版（也叫 Codex）设置里 Browser 显示「Disabled by your organization or unavailable in your region」，Computer Use 也开不了。

请在这台 Windows 上做**链路侧修复**。根因和做法已经在另一台 Mac 上验证过。你自己侦察本机 Clash 控制口、策略组、日志路径和常驻方式，按 Windows 习惯落地即可。不要把住宅代理账号密码、合并后的 config.yaml、密钥打到对话里。代码注释用英文。做完用中文汇报。

【发生了什么】
新版 ChatGPT 桌面客户端登录后只发一次：
`POST https://chatgpt.com/backend-api/wham/statsig/bootstrap`
用这次结果决定 Browser Use / Computer Use 开不开。超时大约 5 秒，失败基本不重试（401 除外）。超时后日志会出现：
`Timed out while fetching post-login Statsig bootstrap`
随后：
`browser_use_availability_resolved available=false reason=statsig-disabled`
设置里就会显示组织/地区不可用。这经常不是账号地区真的被封，也不是 `curl` 慢：住宅链路外面还套了机场前置，冷启动时一堆 chatgpt.com 并发，桌面那一次很容易超过 5 秒。单独 curl 小于 5 秒不能证明客户端冷启动也能过。正式版不能「重新加载窗口」，只有完全退出再打开才会再拉 bootstrap。英国从 2026-06-16 起已开放 Computer Use；日志已是 statsig-disabled 且账号允许时，按超时修，不要当成地区封禁。

【要做成什么样】
只动 OpenAI 那条链路的当前选中项。Claude 和其它 AI 的出口国家策略不要改。OpenAI 平时仍走英国住宅；Claude 若已是美国住宅就保持。LiveKit / TURN 需要 UDP，继续走 SOCKS5。不要包一层、替换或改快捷方式去指向假的 ChatGPT.exe。不要为了切组去重载 Clash 内核，除非要把英国机场节点写进 OpenAI 选择组的成员列表，并且我明确接受短暂断网。不要上 Docker。不要扩大成重写整份订阅。

两种模式：

1. 默认、自动。每次官方 ChatGPT 从无到有启动时：立刻把 OpenAI 组切到英国机场节点（组里有英国机场成员就直接选；没有就用组里已有的前置组，把它钉到英国节点，并告诉我共用这个前置组做 dialer 的其它链路会暂时跟着走英国）。等日志出现 `browser_use_availability_resolved available=true`，或大约等 12 秒，再把 OpenAI 组切回住宅 HTTP（没有 HTTP 再用 SOCKS5），并把你改过的前置组恢复。监视器只切代理，不要替我退出或打开 ChatGPT。进程已经在跑时不要对这一次做加速，告诉我需要完全退出再开一次。

2. 手动、持续机场。我明确要求时，让 OpenAI 组一直停在英国机场，直到再切回模式一。更好的长期做法：在现有 Clash 覆写里把英国机场节点追加为 OpenAI 选择组成员，默认第一项仍是住宅；下次我同意再重启内核。这样模式二不必借用前置组。

再给一个我能双击的入口（脚本、快捷方式或 bat），用来切模式二，或「当前窗口已经灰了、立刻退出重开补一次模式一」。日常打开仍用官方 ChatGPT。

【你怎么做】
自己找到 Clash Party / mihomo 的控制 API（Windows 上常见是命名管道，也可能是本机 HTTP 控制口），用规则查出 chatgpt.com / openai.com 实际指向哪个策略组，不要猜组名。看组成员：HTTP/SOCKS5 当住宅（优先 HTTP）；VLESS/VMess/SS/Trojan 且名称像 UK / United Kingdom / 英国 / 🇬🇧 的当英国机场。切组用控制口 PUT 当前选中项即可。自己找到 ChatGPT / Codex 桌面日志，确认是上述 Statsig 超时。常驻监视用 Windows 用户级计划任务或等价方式，随用户登录自动跑，占用可忽略。脚本和状态放用户目录，不要写密钥。实现按本机环境选，Python / PowerShell 都可以。

【验收】
完全退出 ChatGPT 再打开官方客户端。大约 45 秒后日志应没有 Statsig bootstrap timeout，并有 `available=true reason=available`。模式一切回住宅后，chatgpt.com 的 cdn-cgi/trace 的 loc 仍符合我的 OpenAI 国家策略（英国是 GB）。不要把完整住宅 IP 写进长期记录。建议连续冷启动两次。其它 AI 出口不变。回滚就是把 OpenAI 组 PUT 回住宅，前置组恢复，卸掉计划任务。

【做完告诉我】
Clash 是否在跑、OpenAI 组名、住宅成员、英国机场是否已在组内、模式一是否已随登录自动工作、验收是否通过、还要不要我点一次重启内核才能把英国机场写进组成员。
