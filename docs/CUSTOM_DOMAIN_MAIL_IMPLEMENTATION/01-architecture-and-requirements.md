# Part 1: Executive Summary, Goals, Assessment, Architecture, Requirements & Flows (Ch. 1–6)

---
title: "Cloud Mail 自定义域名邮箱实施与二次开发说明书"
subtitle: "需求说明（PRD）· 技术设计 · Cloudflare 部署手册"
author: "适用仓库：maillab/cloud-mail"
date: "文档版本 1.0 · 2026-07-14"
lang: zh-CN
---

> **文档用途**：本说明书可直接放入仓库的 `docs/CUSTOM_DOMAIN_MAIL_IMPLEMENTATION.md`，作为产品需求、技术方案、开发拆解、部署、测试和验收依据。示例域名统一使用 `example.com`，管理台使用 `mail.example.com`；实施时请替换为你的真实域名。
>
> **基线要求**：开发开始前先固定上游版本并记录 Commit，不要长期直接跟随浮动的 `main`。建议创建自己的 Fork，建立 `upstream` 远端，并把每次上游同步作为独立 PR 处理。

# 一、执行摘要

## 1.1 结论

`maillab/cloud-mail` **可以作为自定义域名邮箱的 Web 管理台和 Webmail 基础项目**。仓库已经具备：一个或多个自定义域名、多邮箱地址、邮件接收、网页端发信、附件、用户与角色权限、Cloudflare D1/KV/R2、Resend 发信、邮件转发及管理页面等能力。

但它并不是传统的完整邮件服务器：

- 不为每个邮箱提供独立的 IMAP / POP3 / SMTP 登录账号；
- 入站邮件依赖 Cloudflare Email Routing 把邮件交给 Email Worker；
- 网页端向外发信依赖 Resend、Cloudflare Email Sending，或本项目新增的 SMTP2GO 适配器；
- 现有外部邮箱转发主要是系统级设置，不能完整表达“每个域名邮箱独立选择不同常用邮箱”；
- 免费层适合低量个人或小团队使用，不适合营销群发或高吞吐邮件系统。

因此，本项目的准确定位是：

> **一个基于 Cloudflare 的多地址域名邮箱控制台。所有入站邮件先进入 Worker 并保存在 Webmail，再根据邮箱级规则转发到你的常用 Gmail、Outlook 或其他已验证邮箱；网页端发信由可切换的发送服务完成。**

## 1.2 与你的需求的匹配结果

| 你的需求 | 能否实现 | 实现方式 |
|---|---|---|
| 使用自己的域名 | 可以 | Cloudflare DNS + Email Routing |
| 创建很多域名邮箱 | 可以 | 管理台在 D1 中创建逻辑邮箱；Catch-all 统一进入 Worker，无须为每个地址创建 Cloudflare 路由规则 |
| 每个邮箱正常收信 | 可以 | Email Routing → Worker → PostalMime 解析 → D1/R2 存储 |
| 每个邮箱正常发信 | 可以 | Webmail → Resend（默认）/ SMTP2GO / Cloudflare Email Sending |
| 收到邮件转发到常用邮箱 | 可以 | Worker 调用 `message.forward()`；目标必须在 Cloudflare 中完成验证 |
| 不同邮箱配置不同转发目标 | 需要二次开发 | 增加 `forward_target`、`account_forward_rule` 和管理页面 |
| 在可视化控制台统一管理 | 可以 | 复用现有 Vue 管理台，并新增“转发目标、转发规则、投递日志、发送服务”页面 |
| 尽可能免费 | 可以起步 | Workers Free + Email Routing + D1/KV/R2 Free + Resend Free；达到资源或发信限额后再升级 |
| 在 Gmail 中直接以域名地址回复 | 可选实现 | Gmail“用其他地址发送邮件”+ SMTP2GO；或直接在 cloud-mail Webmail 回复 |
| Apple Mail/Outlook 作为独立邮箱账号登录 | 本方案不支持 | 需要真正的 IMAP/SMTP 托管服务，或另行建设邮件服务器 |

## 1.3 推荐的落地路线

### V0：最低改动、先跑通

- Cloudflare DNS 托管域名；
- 每个域名开启 Email Routing；
- Catch-all 只指向 `cloud-mail` Email Worker；
- 使用现有 D1、KV、R2 和 Vue 管理台；
- 使用仓库原生支持的 Resend Free 发信；
- 暂时使用现有全局转发，把所有命中邮件转到一个已验证的常用邮箱；
- 默认关闭公开注册和公共批量建号，只由管理员创建邮箱；
- 完成本文列出的 P0 安全修复后再开放公网。

这个版本可以快速验证：域名解析、收件、附件、发件、外部转发和管理台是否都满足你的日常使用。

### V1：推荐生产版

在 V0 上增加：

- 每个邮箱独立的转发开关和目标；
- 一个邮箱可转发到多个已验证目标；
- 转发目标验证状态管理；
- 入站、转发和发信投递日志；
- Resend / SMTP2GO / Cloudflare 统一发送适配层；
- 邮件去重、软删除恢复、安全隔离和密钥治理；
- 管理员创建邮箱、用户只能管理自己邮箱的 RBAC；
- 监控、备份、回滚和配额告警。

### V2：按实际用量增强

只有出现明确需求时再建设：

- 原始 MIME 保存与失败重放；
- Cloudflare Queues / Workflows 异步任务；
- 多租户、团队和审计日志；
- 自助申请邮箱与审批；
- 更高级的垃圾邮件规则；
- 多发送服务故障切换；
- 邮件生命周期和归档策略。

## 1.4 上线前阻断项

以下项目未完成时，不建议将管理端直接暴露在公网：

1. 修复 `mail-worker/src/service/public-service.js` 批量建号中的字符串拼接 SQL，全部改为参数化绑定；
2. 限制 CORS，不再允许任意 Origin；
3. 将 JWT、Resend、SMTP2GO、Cloudflare Token 等敏感值移入 Worker Secrets；
4. 初始化接口仅在部署阶段短时可用，初始化后禁用或改成受保护的迁移命令；
5. 对外部邮件 HTML 使用沙箱 iframe 或严格白名单清洗，避免存储型 XSS；
6. 修复软删除邮箱不能安全重建、以及旧邮件误绑定给新用户的风险；
7. 默认关闭公开注册、公共 Token 和公共批量建号；
8. 增加登录、建号、发信、转发规则修改的限流和审计；
9. 对未知收件地址默认拒收，Catch-all 不等于“所有随机地址都存入系统”；
10. 为 D1 与 R2 建立可验证的备份和恢复流程。

# 二、业务目标、范围与术语

## 2.1 业务目标

系统上线后应满足：

1. 支持一个或多个自有域名，例如 `example.com`、`example.net`；
2. 管理员可创建 `hello@example.com`、`invoice@example.com`、`shop-a@example.com` 等大量逻辑邮箱；
3. 外部发件人可正常投递，邮件在控制台中可查、可读、可下载附件；
4. 用户可选择自己拥有的域名地址作为 From，在 Webmail 中向外发信；
5. 每个邮箱可以独立配置转发到一个或多个常用邮箱；
6. 转发后仍在 cloud-mail 中保留副本，避免外部邮箱过滤或故障导致邮件不可追溯；
7. 管理员可以管理域名、用户、邮箱、角色、配额、转发目标、转发规则、发送服务和日志；
8. 在低邮件量阶段优先使用免费层，并能明确判断什么时候需要升级；
9. 对配置错误、发信限额、转发失败和附件异常有可定位日志；
10. 上游仓库可以持续同步，但二次开发不会因一次同步被覆盖。

## 2.2 角色定义

| 角色 | 主要权限 |
|---|---|
| 系统管理员 | 域名、用户、邮箱、角色、发送服务、转发目标、系统设置、安全、日志、部署与备份 |
| 邮箱用户 | 查看自己拥有的邮箱；收发邮件；配置自己邮箱的转发规则；查看自己的投递结果 |
| 运维人员 | 查看服务状态、配额、失败日志、备份与发布记录；默认不读取邮件正文 |
| 审计人员（可选） | 只读查看配置变更、登录、建号、规则和发信审计，不具备修改权限 |

## 2.3 “邮箱”的定义

本文中的“邮箱”有三层含义：

- **域名邮箱地址**：例如 `sales@example.com`；在 D1 的 `account` 中存在；
- **Webmail 账户**：用户登录 cloud-mail 后管理一个或多个域名邮箱地址；
- **外部常用邮箱**：例如个人 Gmail/Outlook，用作邮件转发目标和账号恢复地址。

一个用户可以拥有多个域名邮箱；一个域名邮箱在 V1 中可以关联多个转发目标。

## 2.4 “正常收发”的定义

本项目中的“正常收发”是指：

- 外部发件人能够向域名地址投递；
- Worker 能够解析、保存正文和附件；
- 邮件可在 Webmail 中查看，并可按规则转发；
- 用户能够在 Webmail 中选择自己的域名地址发信；
- SPF、DKIM、DMARC 能通过主流收件系统的基础认证检查；
- 退信、限额、转发错误和服务商错误有记录可查。

它**不代表**该邮箱可以作为一个独立 IMAP/SMTP 账号添加到 Apple Mail、Outlook 或 Thunderbird。

## 2.5 本期范围

本期包含：

- 多域名、多邮箱地址；
- Webmail 收件、发件、回复、附件；
- 邮箱级外部转发；
- 常用邮箱目标与验证状态；
- Resend 默认发信；
- SMTP2GO 可选发送适配器；
- Cloudflare Email Sending 可选适配器；
- RBAC、配额、日志和安全加固；
- Cloudflare 部署、DNS、测试与验收。

本期不包含：

- IMAP / POP3 服务；
- 为每个地址发放 SMTP 用户名与密码；
- Autodiscover、日历、通讯录或 Exchange ActiveSync；
- 大规模营销群发；
- 自建 MTA、独立公网 IP、PTR 和 IP 信誉运营；
- 法律意义上的长期合规归档系统；
- 端到端加密邮箱。

# 三、现有仓库能力评估

## 3.1 仓库定位与技术栈

仓库当前定位为基于 Cloudflare 的邮箱服务，主要技术栈包括：

- Cloudflare Workers；
- Hono；
- Drizzle ORM；
- Vue 3 + Element Plus；
- Cloudflare D1、KV、R2；
- PostalMime；
- Resend；
- 可选 Cloudflare `send_email` binding；
- Turnstile、Workers AI、ECharts。

仓库将前端静态资源与 Worker 绑定，`wrangler.toml` 的构建命令会先构建 `mail-vue`，再随 Worker 一起部署，因此非常适合做单 Worker 的管理台和 API。

## 3.2 当前能力映射

| 需求 | 当前状态 | 本项目处理方式 |
|---|---|---|
| 一个域名创建多个邮箱 | 已支持 | 复用 `account`、`user` 和角色配额 |
| 多个域名 | 已支持 | `env.domain` 为数组；角色可限制可用域名 |
| 接收外部邮件 | 已支持 | Email Routing → Worker `email()` handler |
| 保存邮件与附件 | 已支持 | D1 保存结构化数据，R2/S3 保存附件 |
| 网页端发信 | 已支持 | 当前优先 Cloudflare binding，否则 Resend |
| 管理台和 RBAC | 已支持 | 复用现有用户、角色、权限和菜单机制 |
| 外部邮箱转发 | 部分支持 | 当前为系统级设置；扩展成邮箱级规则 |
| 每个邮箱独立转发目标 | 不完整 | 新增三张业务表与 API/UI |
| 投递日志 | 不充分 | 新增统一 `delivery_log` |
| SMTP2GO | 未支持 | 新增 provider adapter |
| IMAP / POP3 | 不支持 | 明确排除，不在本仓库中硬做 |
| 安全基线 | 需要补强 | SQL、CORS、Secrets、HTML、初始化、软删除等 |

## 3.3 现有入站流程

当前 `mail-worker/src/email/email.js` 已经包含：

1. 读取 Email Worker 提供的原始邮件流；
2. 使用 PostalMime 解析 MIME；
3. 根据主题、正文、发件人黑名单决定是否拒收；
4. 按收件地址查找 `account`；
5. 检查用户角色和域名权限；
6. 保存邮件正文与附件；
7. 读取系统级转发开关、目标及来源规则；
8. 调用 `message.forward(destination)`。

因此无需重写整个收件系统。二次开发重点是：把“全局转发配置”重构为“邮箱级规则引擎”，并补齐幂等、日志、安全与管理界面。

## 3.4 现有发信流程

当前 `mail-worker/src/service/email-service.js` 会：

- 校验当前用户是否拥有 From 邮箱；
- 校验角色是否允许使用该域名；
- 校验是否只允许站内发信；
- 校验每日或累计发信配额；
- 区分站内收件人和站外收件人；
- 有 Cloudflare Email binding 时优先使用；
- 否则根据域名选择 Resend Token；
- 保存发件记录、附件和回复关系。

本项目应保留这些业务校验，仅把具体供应商调用抽象为统一接口，并加入 SMTP2GO。

## 3.5 现有转发能力边界

现有系统设置中的：

- `forward_status`；
- `forward_email`；
- `rule_email`；
- `rule_type`；

可以做到“系统整体开启转发，并按来源列表筛选”。如果所有域名邮箱都只转到同一个 Gmail，可以先用它做 V0。

但它不能完整处理：

- `sales@example.com` 转到 A；
- `invoice@example.com` 转到 B；
- `shop@example.com` 同时转到 A 和 C；
- 普通用户只能修改自己邮箱的规则；
- 管理员查看每一次转发的成功、失败和原因；
- 目标验证状态变化后的自动停用；
- 转发回路检测和重复投递去重。

## 3.6 当前安全和维护风险

根据当前主分支代码与公开 Issue，至少关注：

- `public-service.js` 的批量建号仍使用字符串拼接生成 INSERT SQL；
- Hono 当前全局 `cors()`，默认过宽；
- 安全中间件依赖手工维护路由与权限映射，新增 API 时容易漏配；
- 初始化路径在排除认证的范围内，必须严格控制生命周期；
- 部分密钥可由管理台写入设置存储，生产环境应改用 Worker Secrets；
- 邮件 HTML 和 Telegram 预览曾出现存储型 XSS 风险；
- 软删除邮箱存在重新注册冲突，需要明确“恢复、重建、清除旧数据”的语义；
- 公共批量建号 Token 一旦泄露，影响范围较大。

# 四、目标架构

![目标系统架构](assets/architecture.png){width=96%}

## 4.1 架构说明

1. 域名由 Cloudflare DNS 管理，Email Routing 自动配置或要求配置 MX；
2. 每个域名只需要一条 Catch-all → Email Worker 路由；
3. Worker 接收所有入站邮件后，再根据 D1 中是否存在目标 `account` 决定接收或拒绝；
4. 合法邮件先存入 D1/R2，再执行邮箱级转发；
5. 管理台与 API 由同一 Worker 提供，静态资源通过 Workers Assets 服务；
6. Webmail 发信进入统一 Provider Adapter；
7. 转发目标使用 Cloudflare 已验证的 Destination Address；
8. D1 保存关系数据，KV 仅存短期状态、会话和计数，R2 存附件及可选原始 MIME。

## 4.2 关键设计原则

### 所有入站邮件必须先到 Worker

不要把 Catch-all 直接指向 Gmail。否则邮件绕过 cloud-mail，无法保存、过滤、审计，也无法执行不同邮箱的独立转发规则。

### Catch-all 负责入口，不负责接受所有地址

Catch-all 只把流量交给 Worker。Worker 必须查询 `account`：

- 地址存在且启用：接收；
- 地址不存在：默认 `message.setReject('Recipient not found')`；
- 地址已停用或域名未授权：拒收；
- 仅当显式开启“临时收件/未知地址收件”功能时，才允许特殊处理。

这使你可以创建大量邮箱，但不会把随机垃圾地址全部存入系统。

### 先存储，后转发

转发失败不能导致 Webmail 中的邮件丢失。默认行为为：

1. 验证收件地址；
2. 解析并保存；
3. 提交事务或确认保存成功；
4. 再执行转发；
5. 写入投递日志。

### 转发目标必须验证

Cloudflare Email Routing 的 `message.forward()` 只能转发到账号中已验证的 Destination Address。管理台只能展示“待验证/已验证/失效”状态，不能绕过用户在目标邮箱中点击验证链接这一环节。

### 密钥与业务配置分离

- 非敏感配置：可存 D1；
- API Key、JWT Secret、Cloudflare Token：Worker Secrets；
- 前端永远不能拿到密钥原文；
- 日志中必须对 Token、密码、Cookie 和完整邮件正文脱敏。

### 发送服务可替换

业务层只调用统一接口，不直接依赖 Resend、SMTP2GO 或 Cloudflare 返回结构。切换供应商时，不修改“权限、配额、保存发件记录”等业务逻辑。

## 4.3 推荐部署拓扑

| 组件 | 推荐值 |
|---|---|
| 管理台域名 | `mail.example.com` |
| 邮箱域名 | `example.com`；可继续增加其他域名 |
| Worker | `cloud-mail-prod` |
| D1 | `cloud-mail-prod-db` |
| KV | `cloud-mail-prod-kv` |
| R2 | `cloud-mail-prod-attachments` |
| 发信服务 | V0/V1 默认 Resend；可选 SMTP2GO |
| 外部转发目标 | 你的 Gmail/Outlook，先在 Cloudflare 验证 |
| 入站路由 | Catch-all → Worker |
| 环境 | `dev`、`staging`、`prod` 分开资源和密钥 |

# 五、功能需求

## 5.1 域名管理

### FR-DOMAIN-001 添加域名

管理员可以添加一个或多个邮箱域名。每个域名至少保存：

- 域名；
- 启用状态；
- Email Routing 状态；
- MX 检查状态；
- SPF、DKIM、DMARC 检查状态；
- 默认发送服务；
- 默认转发策略；
- 创建和更新时间。

第一期可以继续从 `env.domain` 读取允许域名；V1.1 再迁移到 D1 `mail_domain` 表。迁移期间应以环境变量为允许列表上限，D1 只能启用其中已有域名，避免管理台被入侵后私自添加域名。

### FR-DOMAIN-002 DNS 检查

管理台提供只读检查：

- MX 是否指向 Cloudflare Email Routing；
- SPF 是否存在且只有一条 `v=spf1` 记录；
- 发送服务的 DKIM CNAME/TXT 是否生效；
- DMARC 是否存在；
- 管理台自定义域名是否解析到 Worker；
- Email Routing 是否启用。

DNS 检查失败不自动改 DNS，避免过度申请 Cloudflare Token 权限。需要全自动时再增加最小权限 API Token。

## 5.2 邮箱地址管理

### FR-ACCOUNT-001 创建邮箱

管理员可以创建：

- 邮箱地址；
- 显示名称；
- 所属用户；
- 所属域名；
- 状态；
- 接收开关；
- 发信开关；
- 默认发送服务；
- 转发开关；
- 标签/备注。

邮箱本地部分应进行统一规范：去掉首尾空格、转小写、禁止控制字符、限制长度，并使用数据库唯一约束防止重复。

### FR-ACCOUNT-002 批量创建

管理员可以粘贴 CSV 或列表批量创建邮箱。必须满足：

- 每条输入参数化写入；
- 单次最多 100 条，防止超时；
- 先校验全部数据，再分批事务写入；
- 返回逐条成功/失败原因；
- 记录操作者、IP、User-Agent 和请求 ID；
- 不使用公共长期 Token；
- 默认不接受调用方传入任意角色名，角色必须在管理员允许范围内。

### FR-ACCOUNT-003 删除与恢复

采用软删除时必须定义：

- “停用”：不收不发，但保留所有数据；
- “删除”：进入回收站，默认 30 天；
- “恢复”：恢复原账号、原归属和规则；
- “永久删除”：清理邮箱、规则、附件引用和索引；
- “重建同名邮箱”：必须由管理员明确选择是否继承旧邮件，默认不继承。

不能简单地让新用户绑定旧的 `account` 记录，否则可能泄露旧邮件。

### FR-ACCOUNT-004 地址数量

系统本身不需要为每个邮箱创建一条 Cloudflare 路由规则。Catch-all 统一进入 Worker，因此逻辑邮箱数量主要受 D1、业务配额和管理策略限制，而不是 Email Routing 每域 200 条规则限制。

## 5.3 收件箱与邮件查看

### FR-MAIL-IN-001 接收与存储

系统保存：

- Envelope From / To；
- Message-ID；
- From、To、Cc；
- Subject；
- 文本正文；
- 清洗后的 HTML 正文；
- 收件时间；
- 附件元数据与 R2 Key；
- SPF/DKIM/DMARC 或可获得的认证结果；
- 大小；
- 处理状态；
- 去重 Key；
- 关联邮箱和用户。

### FR-MAIL-IN-002 HTML 安全

邮件正文默认在 sandbox iframe 中展示：

- 禁止脚本；
- 禁止同源权限；
- 默认阻止外部图片和追踪像素；
- 用户可单次选择加载远程图片；
- URL 使用安全跳转提示；
- 对危险标签和事件属性做服务端清洗；
- 不把原始 HTML 拼入 JavaScript 模板字符串。

### FR-MAIL-IN-003 附件

- 入站总大小遵循 Cloudflare 上限；
- 单附件设置应用级上限，例如 20 MiB；
- 文件名清洗，禁止路径穿越；
- 下载接口做用户归属校验；
- R2 对象默认私有，通过短时签名或 Worker 鉴权下载；
- 禁止将可执行 HTML/SVG 直接以内联同源方式打开；
- 保存 MIME Type、大小、哈希和扫描状态。

## 5.4 发信

### FR-MAIL-OUT-001 选择发件地址

用户只能选择自己拥有且启用的邮箱。管理员也应通过显式“代发”权限，而不是天然可以冒充所有地址。

### FR-MAIL-OUT-002 发送前校验

- 发件地址归属；
- 域名权限；
- 邮箱状态；
- 用户与角色配额；
- 单封收件人数；
- 附件大小；
- 收件地址格式；
- 发送服务配置；
- 幂等请求键；
- 频率限制与反滥用。

### FR-MAIL-OUT-003 回复

回复应设置：

- `In-Reply-To`；
- `References`；
- 原始 Message-ID 关联；
- 正确的 From；
- 对话线程 ID。

从外部常用邮箱直接回复时，默认会使用外部邮箱地址。要显示为域名地址，必须在 Gmail/Outlook 中另行配置“用其他地址发送”，推荐搭配 SMTP2GO；这与 cloud-mail 自身转发是两件事。

## 5.5 转发目标管理

### FR-FWD-TARGET-001 添加目标

目标字段：

- 目标邮箱；
- 显示名称；
- 所属用户或系统级；
- Cloudflare 验证状态；
- 状态更新时间；
- 是否启用；
- 备注。

添加目标后，页面提示管理员前往 Cloudflare Email Routing 的 Destination Address 中添加并完成验证。可选地使用 Cloudflare API 读取状态，但不把“标记为已验证”的高权限操作交给应用。

### FR-FWD-TARGET-002 共享范围

- 私有目标：仅所属用户可用；
- 共享目标：管理员授权给指定用户或角色；
- 系统目标：仅管理员可选，用于统一归档或告警。

### FR-FWD-TARGET-003 目标状态

状态至少包括：

- `pending`：尚未确认；
- `verified`：可转发；
- `disabled`：人工停用；
- `invalid`：Cloudflare 中不存在或验证失效。

规则只允许选择 `verified` 且启用的目标。

## 5.6 邮箱级转发规则

### FR-FWD-RULE-001 基本规则

每个邮箱可配置：

- 开关；
- 一个或多个目标；
- 是否仅转发特定发件人；
- 发件人匹配模式：全部、白名单、黑名单；
- 是否转发垃圾邮件；
- 是否在 Webmail 保留副本（V1 固定为是）；
- 规则优先级；
- 备注。

### FR-FWD-RULE-002 多目标

Cloudflare 每条 Email Routing 规则本身只对应一个目标，但 Worker 可以针对同一入站邮件逐个调用 `forward()`。每个目标都必须事先验证。

应用级默认限制：

- 每个邮箱最多 3 个目标；
- 每个用户最多 10 个目标；
- 管理员可调整；
- 避免目标数量过多导致 CPU、网络和重复投递风险。

### FR-FWD-RULE-003 防回路

在以下情况下跳过并记录：

- 目标等于当前域名邮箱；
- 目标是系统中另一个会再次转回原地址的邮箱；
- 邮件头包含本系统生成的转发链标记且已超过阈值；
- 同一 `message_id + target_id` 已成功转发；
- 目标已禁用或未验证。

## 5.7 投递日志

统一记录三类事件：

- `inbound`：入站解析与存储；
- `forward`：转发到常用邮箱；
- `outbound`：Webmail 发信。

日志字段包括：

- request ID；
- message ID；
- account ID；
- target/provider；
- 状态；
- 服务商返回 ID；
- 错误代码与脱敏摘要；
- 尝试次数；
- 开始、结束、耗时；
- 创建时间。

普通用户只看自己的日志；管理员可按域名、邮箱、状态和时间查询。

## 5.8 管理台页面

新增菜单：

1. **域名状态**：DNS、Routing、SPF/DKIM/DMARC；
2. **邮箱管理**：创建、批量创建、停用、恢复；
3. **转发目标**：地址、验证状态、共享范围；
4. **转发规则**：按邮箱配置；
5. **发送服务**：选择 provider，展示配额但不回显密钥；
6. **投递日志**：入站、转发、发信；
7. **系统健康**：D1/KV/R2、Workers 日志、配额和版本；
8. **安全与审计**：登录、建号、配置变更和密钥轮换时间。

# 六、核心业务流程

## 6.1 入站处理流程

![入站处理流程](assets/inbound_flow.png){width=72%}

建议把 `mail-worker/src/email/email.js` 拆成明确阶段：

```text
receiveEmailEvent
  -> readRawMessage
  -> validateEnvelope
  -> resolveAccount
  -> rejectUnknownOrDisabled
  -> parseMime
  -> sanitizeContent
  -> persistInboundMessage
  -> resolveForwardRules
  -> executeForwarding
  -> writeDeliveryLogs
```

伪代码：

```javascript
export async function handleInboundEmail(message, env, ctx) {
  const requestId = crypto.randomUUID();
  const raw = await readRaw(message.raw, MAX_INBOUND_BYTES);
  const envelope = normalizeEnvelope(message);

  const account = await accountService.findActiveByEmail(env, envelope.to);
  if (!account) {
    message.setReject('Recipient not found');
    return;
  }

  const dedupeKey = await buildInboundDedupeKey(envelope, raw);
  if (await emailService.existsByDedupeKey(env, dedupeKey)) {
    return;
  }

  const parsed = await PostalMime.parse(raw);
  const safeMail = sanitizeInboundMail(parsed);
  const emailRow = await emailService.persistInbound(env, {
    requestId,
    account,
    envelope,
    parsed: safeMail,
    dedupeKey,
  });

  const rules = await forwardRuleService.listEffectiveRules(env, account.accountId);
  for (const rule of rules) {
    const log = await deliveryLogService.startForward(env, emailRow, rule);
    try {
      await message.forward(rule.targetEmail);
      await deliveryLogService.success(env, log.id);
    } catch (error) {
      await deliveryLogService.fail(env, log.id, normalizeProviderError(error));
    }
  }
}
```

注意：Cloudflare 的 `message.forward()` 依赖当前 EmailEvent 的 `message` 对象，不能假设稍后在普通 HTTP 请求或 Cron 中仍可直接重放。V1 的失败处理以“记录、告警、人工确认”为主。若要自动重试，应保存原始 MIME，并明确使用发送服务重新投递，或引入适合 EmailEvent 的异步设计，不能简单把 `message` 序列化进队列。

## 6.2 未知地址处理

推荐配置：

```text
Catch-all: enabled → Worker
Application unknown recipient policy: reject
```

原因：

- 创建新邮箱无需修改 Cloudflare 路由；
- 避免 200 条路由规则限制；
- 随机地址不会进入数据库；
- 可以在管理台实时启停地址；
- 保留未来增加别名或临时地址的能力。

## 6.3 转发规则计算

有效规则计算顺序：

1. 邮箱是否启用接收；
2. 邮箱转发总开关；
3. 用户和角色是否允许外部转发；
4. 规则是否启用；
5. 目标是否已验证且启用；
6. 发件人是否命中白名单/黑名单；
7. 是否命中防回路；
8. 是否已经成功投递过；
9. 按优先级与目标 ID 稳定排序；
10. 截断到允许的最大目标数。

## 6.4 发信流程

```text
Webmail 请求
  → 身份认证
  → 发件地址归属检查
  → 角色/域名/频率/每日配额检查
  → 保存“待发送”记录
  → Provider Adapter 发送
  → 更新 provider_message_id 与状态
  → 写 outbound delivery_log
```

发信接口必须支持客户端幂等键：

```http
Idempotency-Key: 7eb9d50e-...
```

同一用户、同一幂等键在有效期内只能产生一封外部邮件，防止页面重试导致重复发送。

## 6.5 常用邮箱中的回复体验

系统提供两种模式：

### 模式 A：在 cloud-mail 中回复

优点：

- 不需要额外 SMTP 配置；
- From 一定是域名邮箱；
- 对话、配额和日志都在一个系统；
- 最容易控制权限。

缺点：需要进入管理台操作。

### 模式 B：在 Gmail 中回复

步骤：

1. 入站邮件由 Worker 转发到 Gmail；
2. 在 Gmail“账号和导入”中添加 `sales@example.com`；
3. SMTP 服务器使用 SMTP2GO；
4. 验证发件地址；
5. 选择“回复邮件时使用收到该邮件的地址”。

此模式下，SMTP2GO 的发送不一定自动回写 cloud-mail 发件箱。要统一日志，可以：

- 接受“外部客户端发件不回写”的边界；或
- 配置 SMTP2GO Webhook，把事件写入 `delivery_log`；或
- 让用户密送一个系统归档地址，但需防止循环和重复。

