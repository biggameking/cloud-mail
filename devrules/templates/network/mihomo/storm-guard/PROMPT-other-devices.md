---
title: Mihomo Storm Guard Device Prompt
description: Optional prompt for applying the storm guard kit on another device with a local backup and readback.
ownership: shared
governs: agent
activation: conditional
enforcement: example
decision_owner: user
side_effects: local
---

# 提示词：在其他设备的 Clash Party / Mihomo Party 上做同样的"连接风暴防护"

> 用法：在目标设备上打开你惯用的 AI 编码助手（pi / Claude / Cursor 等），
> 整段粘贴下面的提示词即可。提示词自带背景、路径、修改内容、验收标准与回滚。

---

## 以下是提示词正文（复制此线以下全部内容）

我的电脑上装有 Clash Party 或 Mihomo Party（mihomo 内核的桌面代理客户端，
数据目录同时兼容名为 mihomo-party / clash-party 的目录）。请你帮我完成
"连接风暴防护"改造。请严格按以下要求执行，不要做清单之外的任何"顺手优化"。

【背景与目标】
家用光猫/路由器 NAT 连接表容量很小。默认配置下，url-test 分组会定时对全部
节点测速、fallback 分组会定时健康检查（每轮=每个节点新建一条连接），订阅也会
自动更新。多设备并发时，一旦网络抖动：超时→重连→全池重测→连接表打满→更多
超时，形成正反馈雪崩，最终全网断网。
目标：**让客户端平时零周期性后台新建连接；误判阈值放宽；节点切换只由真实
流量失败驱动**——波动可以存在，但不允许被放大成风暴。

【第一步：侦察（动手前先汇报发现）】
数据目录候选（取第一个存在的）：
- macOS:   ~/Library/Application Support/mihomo-party 或 .../clash-party
- Linux:   ~/.config/mihomo-party 或 ~/.config/clash-party
- Windows: %APPDATA%\mihomo-party 或 %APPDATA%\clash-party
确认目录存在后，读取其中的 config.yaml、profile.yaml、override/override.yaml、
override/ 目录，向我汇报：装的是哪个客户端、有几个订阅、当前是否已有全局
覆写（override.yaml 中 global: true 的条目）、各订阅 autoUpdate 字段现状。

【第二步：备份】
把 config.yaml、profile.yaml、override/override.yaml（如存在）复制到数据目录下
backup-storm-guard-<时间戳>/ 保存。没有备份不得继续。

【第三步：安装全局覆写 storm-guard】
在数据目录 override/ 下新建 storm-guard.js，内容为下面的覆写脚本，
然后在 override.yaml 中注册一个全局条目（若 override.yaml 不存在则创建，
首行为 items:；条目格式：两个空格缩进的列表项，字段 id 用 12 位随机十六进制、
name: storm-guard、type: local、ext: js、global: true、updated: 当前毫秒时间戳）。
若 override.yaml 中已存在 name: storm-guard 条目则不要重复注册，只刷新 js 文件。

```js
// 连接风暴防护覆写 storm-guard v1 —— 幂等，只改检测参数，不动节点/规则/DNS
function main(config) {
  var AUTO = { 'url-test': 1, 'fallback': 1, 'load-balance': 1 };
  var groups = config['proxy-groups'];
  if (Array.isArray(groups)) {
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      if (!g || typeof g !== 'object' || !AUTO[g.type]) continue;
      g.interval = 0;                                   // 关闭后台定时探测(mihomo语义: 不为0才定时检测)
      if (!g.timeout || g.timeout < 5000) g.timeout = 5000; // 弱网不误判
      g['max-failed-times'] = 5;                        // 真实流量连续失败5次才触发强制检查
      g.lazy = true;                                    // 未选中的组不检测
    }
  }
  var providers = config['proxy-providers'];
  if (providers && typeof providers === 'object') {
    for (var k in providers) {
      var p = providers[k];
      if (p && typeof p === 'object' && p['health-check'] && typeof p['health-check'] === 'object') {
        p['health-check'].enable = false;
        p['health-check'].interval = 0;
      }
    }
  }
  return config;
}
```

【第四步：关闭订阅自动更新】
1) config.yaml 中 autoUpdateProfileOnStart: true 改为 false（若存在该键）。
2) profile.yaml 中所有 autoUpdate: true 改为 autoUpdate: false。
不要删除任何订阅、不要修改任何订阅 URL。

【第五步：验证与生效】
1) 若设备上有 node：node --check storm-guard.js 必须通过。
2) 重启 Clash Party / Mihomo Party（或在其界面重启内核）。
3) 验收（必须逐条确认并汇报）：
   a. 数据目录 work/config.yaml（应用重启后自动生成）中，所有
      url-test / fallback / load-balance 组均为 interval: 0、
      timeout: 5000、max-failed-times: 5、lazy: true；
   b. config.yaml 中 autoUpdateProfileOnStart: false；
   c. profile.yaml 中无 autoUpdate: true；
   d. 客户端代理功能正常（能正常出网、能切换节点）。
4) 若第三步的强制检查让"节点死后第一次请求慢几秒"属于预期行为，
   请在汇报中注明，不需要"修复"它。

【禁止事项】
- 不得删除或修改我已有的自定义覆写/自定义代理组（如 AI 分流、流媒体分组）。
- 不得改 DNS、规则、TUN 设置、端口。
- 不得更新或删除订阅，不得动机场节点本身。
- 不得把任何文件上传到外部。

【回滚方式（请一并告诉我）】
恢复 backup-storm-guard-<时间戳> 中的三个文件，删除 override/storm-guard.js
并从 override.yaml 移除 storm-guard 条目，重启应用即完全还原。

【完成标准】
以上全部完成且第五步验收逐条通过后，输出一份简报：改了哪些文件、
验收各项结果、回滚命令。若任何一步与预期结构不符（比如没有 override 目录、
客户端是其他分支），停下来先告诉我你发现了什么，等我确认后再继续。

## 提示词正文结束（复制此线以上全部内容）

---

### 补充说明（不随提示词发送）

- 本提示词对应 devrules 仓库 `templates/network/mihomo/storm-guard/` 下的 `overrides/storm-guard.js` 与 `scripts/` 一键脚本；目标设备若能访问本仓库可直接跑脚本。
  目标设备若能拿到本仓库，直接跑脚本更省事，提示词用于无仓库访问的场景。
- 有自建容灾组/看门狗的设备（如本机）无需再跑此提示词，已经是最终形态。
