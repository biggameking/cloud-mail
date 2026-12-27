# Part 3: Frontend, Security Hardening, Deployment, DNS & Cost (Ch. 10–14)

# 十、前端改造方案

## 10.1 页面与路由

建议新增：

```text
mail-vue/src/views/forward/
  TargetList.vue
  RuleList.vue
  RuleEditor.vue
  DeliveryLog.vue

mail-vue/src/views/domain/
  DomainStatus.vue

mail-vue/src/views/provider/
  ProviderStatus.vue

mail-vue/src/request/
  forwardTarget.js
  forwardRule.js
  deliveryLog.js
  provider.js
  domain.js
```

## 10.2 转发目标页面

列表字段：

- 名称；
- 目标邮箱；
- 范围；
- 验证状态；
- 启用状态；
- 使用规则数；
- 最近检查时间；
- 操作。

添加目标弹窗在提交后显示操作指引：

```text
1. 打开 Cloudflare Dashboard
2. 进入 Email → Email Routing → Destination addresses
3. 添加目标邮箱
4. 前往目标邮箱点击验证链接
5. 回到本页面点击“重新检查”
```

## 10.3 邮箱转发规则编辑器

每一行：

- 邮箱地址；
- 转发总开关；
- 目标多选；
- 发件人规则；
- 状态；
- 最近一次转发结果；
- 编辑。

交互限制：

- 未验证目标不可选；
- 目标超过上限即时提示；
- 目标与源地址相同立即拦截；
- 保存前显示规则摘要；
- 敏感操作二次确认；
- 保存成功后重新读取服务端结果。

## 10.4 投递日志页面

筛选项：

- 时间范围；
- 域名；
- 邮箱；
- 方向；
- Provider；
- 状态；
- 错误码。

详情不显示：

- API Key；
- JWT；
- 完整 Cookie；
- 完整外部服务响应；
- 无权限用户的邮件正文。

## 10.5 发送服务页面

页面不提供 Secret 原文输入框作为常规配置方式。显示：

- 当前 Provider；
- 是否配置；
- 域名验证状态；
- 最近健康检查；
- 当前月/日可见用量；
- “如何使用 Wrangler Secret 配置”的命令提示；
- 测试收件地址；
- 测试结果。

## 10.6 邮件 HTML 预览

推荐组件：

```html
<iframe
  sandbox="allow-popups allow-popups-to-escape-sandbox"
  referrerpolicy="no-referrer"
  :srcdoc="sanitizedHtml"
/>
```

不要加 `allow-same-origin` 与 `allow-scripts`。远程图片默认替换为占位符，由用户单次确认加载。

# 十一、安全加固清单

## 11.1 P0：上线阻断

| 项目 | 验收标准 |
|---|---|
| SQL 参数化 | 代码扫描无用户输入拼接 SQL；批量建号测试覆盖引号和恶意 User-Agent |
| CORS | 仅生产管理台 Origin；非法 Origin 不能携带认证访问 |
| Secret | 仓库、D1、前端和日志均无 Secret 原文；使用 Worker Secrets |
| 初始化 | 初始化完成后接口不可从公网重复执行；迁移有版本锁 |
| HTML XSS | 邮件 HTML 在 sandbox 中；危险标签、事件属性和模板字符串注入测试通过 |
| 公开注册 | 默认关闭；管理员才能创建用户与邮箱 |
| 越权 | 用户不能查询、修改、删除他人邮箱、规则、目标和附件 |
| 软删除 | 重建同名邮箱不自动继承旧邮件；有恢复与永久删除流程 |
| 限流 | 登录、发信、批量建号、规则修改均有用户/IP 级限流 |
| 备份 | D1 与 R2 有成功恢复演练记录 |

## 11.2 P1：推荐在正式使用前完成

- 管理员强制 MFA；
- 管理域名使用 Cloudflare Access；
- JWT 有短有效期和撤销机制；
- 会话绑定设备或风险信息；
- CSP、HSTS、X-Content-Type-Options、Referrer-Policy；
- R2 对象私有；
- 管理操作审计；
- 密钥轮换记录；
- 错误日志脱敏；
- 依赖漏洞扫描；
- GitHub Actions 最小权限；
- 生产、测试资源完全分离；
- 上传和下载文件名规范化；
- 邮件地址、主题和正文搜索防止通配符滥用导致高负载。

## 11.3 Cloudflare Access 建议

管理台是个人或小团队内部工具时，最省事的增强是：

```text
mail.example.com
  → Cloudflare Access 登录策略
  → cloud-mail 自身登录
```

双层认证可显著降低公开登录页面的攻击面。注意保留 Email Worker 事件入口与必要 API，不要用 Access 误拦截邮件事件。

## 11.4 内容安全策略

建议响应头：

```text
Content-Security-Policy:
  default-src 'self';
  script-src 'self';
  style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob:;
  connect-src 'self';
  frame-src 'self';
  object-src 'none';
  base-uri 'none';
  frame-ancestors 'none'
```

邮件 iframe 的内容应使用更严格策略，禁止网络和脚本；远程图片由专门代理或用户确认后加载。

## 11.5 日志与隐私

默认日志：

- 可记录收发域名、状态、大小、耗时和错误码；
- 地址本地部分可部分掩码；
- 不记录完整正文；
- 不记录附件内容；
- 不记录认证 Token；
- 生产日志保留期按需要设置；
- 运维人员与邮件内容访问权限分离。

# 十二、部署实施手册

## 12.1 前置条件

- 域名已接入 Cloudflare DNS；
- Cloudflare 账户可创建 Workers、D1、KV、R2；
- Node.js 与 pnpm；
- Wrangler 已登录；
- Resend 或 SMTP2GO 账号；
- 一个独立的外部恢复邮箱；
- 管理员账号已启用 MFA。

## 12.2 Fork 与分支

```bash
git clone https://github.com/<your-account>/cloud-mail.git
cd cloud-mail
git remote add upstream https://github.com/maillab/cloud-mail.git
git fetch upstream

git checkout -b feature/per-account-forwarding
printf '%s\n' "UPSTREAM_COMMIT=$(git rev-parse upstream/main)" > UPSTREAM_BASE.txt
```

推荐分支：

```text
main                 稳定生产分支
develop              集成分支
feature/*             功能分支
security/*            安全修复
upstream-sync/*       上游同步
```

## 12.3 安装依赖

```bash
corepack enable
pnpm --prefix mail-worker install
pnpm --prefix mail-vue install
```

现有 Worker 包含 `dev`、`test`、`deploy` 脚本；前端使用 Vite 的 `build --mode release`。`wrangler.toml` 的 build 命令会自动构建前端。

## 12.4 创建 Cloudflare 资源

```bash
cd mail-worker

pnpm wrangler d1 create cloud-mail-prod-db
pnpm wrangler kv namespace create cloud-mail-prod-kv
pnpm wrangler r2 bucket create cloud-mail-prod-attachments
```

记录返回的 D1 ID、KV ID 和 R2 名称，写入生产 `wrangler.toml` 的对应 Binding：

```toml
[[d1_databases]]
binding = "db"
database_name = "cloud-mail-prod-db"
database_id = "<D1_DATABASE_ID>"

[[kv_namespaces]]
binding = "kv"
id = "<KV_NAMESPACE_ID>"

[[r2_buckets]]
binding = "r2"
bucket_name = "cloud-mail-prod-attachments"
```

Binding 名 `db`、`kv`、`r2` 不要随意修改，因为现有代码依赖这些名称。

## 12.5 配置非敏感变量

```toml
[vars]
domain = ["example.com"]
admin = "admin@example.com"
analysis_cache = true
orm_log = false
```

不要在 `[vars]` 中提交 `jwt_secret` 或发送服务 API Key。即使上游示例允许，也应在二次开发中改为 Secrets。

## 12.6 配置 Secrets

```bash
pnpm wrangler secret put JWT_SECRET
pnpm wrangler secret put RESEND_API_KEY
# 使用 SMTP2GO 时：
pnpm wrangler secret put SMTP2GO_API_KEY
# 使用只读 Cloudflare 状态检查时：
pnpm wrangler secret put CLOUDFLARE_READ_TOKEN
```

应用代码统一读取大写 Secret；兼容旧配置时可短期读取两者，但日志不得显示值。

## 12.7 数据库迁移

开发环境：

```bash
pnpm wrangler d1 execute cloud-mail-dev-db \
  --local --file=./migrations/0001_baseline.sql
```

生产环境：

```bash
pnpm wrangler d1 execute cloud-mail-prod-db \
  --remote --file=./migrations/0001_baseline.sql

pnpm wrangler d1 execute cloud-mail-prod-db \
  --remote --file=./migrations/0002_forwarding.sql
```

执行前导出备份，并确认目标数据库名称。不要把初始化 URL 当作长期数据库迁移机制。

## 12.8 本地开发

Worker：

```bash
cd mail-worker
pnpm dev
```

前端：

```bash
cd mail-vue
pnpm dev
```

本地 Email Worker 事件不一定与真实 Cloudflare 完全一致。至少准备：

- PostalMime 单元测试；
- 规则引擎单元测试；
- Provider mock；
- D1 本地集成测试；
- 部署到独立测试域名做真实入站测试。

## 12.9 部署

```bash
cd mail-worker
pnpm deploy
```

`wrangler.toml` 已配置静态资源目录和构建命令，部署时会构建前端并绑定到 Worker。

部署后：

1. 给 Worker 绑定 `mail.example.com` 自定义域名；
2. 打开管理台；
3. 运行受保护的迁移/初始化；
4. 创建管理员；
5. 关闭初始化入口；
6. 创建测试邮箱；
7. 配置 Email Routing；
8. 配置发送域名；
9. 完成收发和转发验收。

## 12.10 GitHub Actions

仓库已有 GitHub Action 部署说明，通常需要：

```text
CLOUDFLARE_API_TOKEN
CLOUDFLARE_ACCOUNT_ID
D1_DATABASE_ID
KV_NAMESPACE_ID
R2_BUCKET_NAME
DOMAIN
ADMIN
```

本项目建议调整：

- `JWT_SECRET` 不作为普通变量注入 `wrangler.toml`；
- API Token 只授予部署所需资源；
- 生产部署使用 GitHub Environment 审批；
- Fork 同步与生产部署分成两个工作流；
- PR 只跑测试和预览，不接触生产 Secret；
- 上游同步后必须先通过安全回归。

# 十三、DNS、Email Routing 与邮件认证

## 13.1 Cloudflare DNS

域名可以在其他注册商购买，但 Nameserver 需要指向 Cloudflare，才能使用本方案的 DNS 与 Email Routing。

切换前：

- 导出现有 DNS；
- 检查网站 A/AAAA/CNAME；
- 检查已有 MX；
- 降低关键记录 TTL；
- 确认没有正在使用的旧邮箱服务。

## 13.2 Email Routing

每个邮箱域名：

1. 打开 Cloudflare Dashboard；
2. 进入 Email → Email Routing；
3. 启用 Routing 并接受 MX 建议；
4. 创建 Catch-all；
5. Action 选择 Send to a Worker；
6. 选择 `cloud-mail-prod`；
7. 保证没有冲突的 Catch-all 或旧 MX。

不要为每个域名邮箱创建一条 Cloudflare 路由。逻辑邮箱由应用 D1 管理。

## 13.3 验证常用邮箱目标

1. 在 Email Routing 中添加 Destination Address；
2. Cloudflare 向目标 Gmail/Outlook 发验证邮件；
3. 点击确认；
4. 状态变为 Verified；
5. 在 cloud-mail 管理台刷新目标状态；
6. 再创建转发规则。

一个 Cloudflare 账户当前最多 200 个已验证 Destination Address。通常你只需要一到几个常用邮箱，因此不是瓶颈。

## 13.4 Resend 发信 DNS

在 Resend 中添加发送域名，并把其提供的 DKIM、SPF/Return-Path 等记录加入 Cloudflare DNS。建议使用子域隔离发信，例如：

```text
mail.example.com 或 send.example.com
```

具体 From 是否允许使用根域地址取决于服务商的域名验证方式。不要自行猜测 DNS 值，以服务商控制台当时给出的记录为准。

## 13.5 SMTP2GO 发信 DNS

在 SMTP2GO 的 Verified Senders 中验证整个域名，添加其要求的 CNAME/TXT。验证域名后：

- cloud-mail 可通过 HTTP API 发信；
- Gmail 可通过 SMTP2GO SMTP “用其他地址发送”；
- 更容易保持 DKIM 和品牌对齐。

## 13.6 SPF

根域通常只能存在一条 SPF TXT：

```text
v=spf1 ... ~all
```

不要分别添加两条 `v=spf1`。如果多个服务要求根域 SPF，必须合并 include 或使用服务商推荐的子域/Return-Path 方案。优先遵循发送服务实际提供的 DNS 指令。

## 13.7 DKIM

- 每个发送服务使用自己的 selector；
- 多个 selector 可以同时存在；
- 不要复用私钥；
- 轮换时旧 selector 保留一段时间；
- 控制台只显示检测结果，不保存 DKIM 私钥。

## 13.8 DMARC

初始观察：

```dns
_dmarc.example.com TXT "v=DMARC1; p=none; rua=mailto:dmarc@example.com; adkim=r; aspf=r"
```

稳定后逐步提升：

```text
p=none → p=quarantine → p=reject
```

在升级策略前，确认所有合法发送来源都通过 SPF 或 DKIM 对齐。DMARC 报告地址本身也应是可接收邮箱，并避免报告形成过量附件占用。

## 13.9 管理台域名

将 `mail.example.com` 绑定到 Worker 自定义域名。建议：

- HTTPS 强制；
- HSTS；
- Cloudflare Access；
- 不与邮件追踪、附件公共域名混用；
- R2 对象不直接公开整个 Bucket。

# 十四、成本与升级条件

## 14.1 低量阶段成本

| 项目 | 免费层/低成本用途 | 主要限制或注意事项 |
|---|---|---|
| Cloudflare Email Routing | 入站不限量 | Email Worker 仍受 Workers CPU/内存限制；入站单封 25 MiB |
| Workers Free | 100,000 请求/日 | 单次 10ms CPU；复杂 MIME/附件处理可能出现 `EXCEEDED_CPU` |
| D1 Free | 约 5GB 存储及每日读写额度 | 邮件正文和索引会持续增长，应设保留期 |
| KV Free | 1GB、每日读写限制 | 仅用于会话和计数，不存邮件正文 |
| R2 Free | 10GB-month、免费出口 | 附件增长是主要长期成本 |
| Resend Free | 3,000 封/月、100 封/日、1 个域名 | 适合单域名低量发信 |
| SMTP2GO Free | 1,000 封/月、200 封/日 | 免费报告保留较短；域名验证后取消小时限制 |
| Workers Paid | 账户最低 5 美元/月 | 更高 CPU；Cloudflare arbitrary outbound 需要 Paid |

价格和配额会变化，生产上线前应重新核对官方页面。

## 14.2 推荐的免费组合

```text
入站：Cloudflare Email Routing
应用：Workers Free
数据：D1 + KV + R2 Free
Webmail 发信：Resend Free
外部常用邮箱：Cloudflare message.forward()
Gmail 域名发件（可选）：SMTP2GO Free
```

除域名续费外，低量情况下可接近零成本。

## 14.3 升级 Workers Paid 的触发条件

满足任一条件就应评估升级：

- Workers 日志出现 `EXCEEDED_CPU`；
- 大附件或复杂 HTML 邮件处理失败；
- 需要 Cloudflare Email Sending 向任意收件人发送；
- 免费请求、KV 写入或 D1 配额经常触顶；
- 需要更长日志、稳定 SLO 或更高并发；
- 邮件业务已重要到不能接受免费层硬限制失败。

## 14.4 升级发送服务的触发条件

- Resend 超过每日 100 或每月 3,000；
- 需要多个发送域名而免费计划只允许一个；
- SMTP2GO 超过每月 1,000；
- 需要更长事件日志、Webhook、团队权限或支持；
- 退信和投诉率需要更专业治理；
- 邮件已用于关键交易通知。

## 14.5 存储控制

建议默认：

- 邮件正文保留 180 天；
- 投递日志保留 90 天；
- 已删除邮件回收站 30 天；
- 附件随邮件生命周期删除；
- 重要邮件由用户手动标记长期保留；
- 每日统计 R2 总量与新增量；
- 不将所有原始 MIME 永久保留，除非确有审计或重试需求。

