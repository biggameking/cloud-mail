# Part 2: Data Model, API Design & Backend Refactor (Ch. 7–9)

# 七、数据模型设计

## 7.1 设计原则

- 新表使用 UUID 或稳定的文本 ID，避免前端依赖连续自增 ID；
- 所有邮箱统一小写存储，并保留显示名称；
- 删除默认软删除，敏感数据设置明确保留期；
- 唯一约束要考虑软删除语义；
- 状态字段使用有限枚举；
- 所有写操作记录 `created_by`、`updated_by`；
- 错误详情只存脱敏摘要，完整敏感响应不入库。

## 7.2 `forward_target`

| 字段 | 类型 | 说明 |
|---|---|---|
| `target_id` | TEXT PK | UUID |
| `email` | TEXT NOT NULL | 规范化后的目标邮箱 |
| `name` | TEXT | 显示名称 |
| `owner_user_id` | INTEGER | 私有目标所属用户；系统目标可为空 |
| `scope` | TEXT | `private` / `shared` / `system` |
| `verify_status` | TEXT | `pending` / `verified` / `invalid` |
| `enabled` | INTEGER | 0/1 |
| `verified_at` | TEXT | 验证时间 |
| `last_checked_at` | TEXT | 最近检查时间 |
| `note` | TEXT | 备注 |
| `created_by` | INTEGER | 创建者 |
| `created_at` | TEXT | 创建时间 |
| `updated_at` | TEXT | 更新时间 |
| `is_del` | INTEGER | 软删除 |

建议唯一索引：

```sql
CREATE UNIQUE INDEX IF NOT EXISTS ux_forward_target_email_active
ON forward_target(lower(email), owner_user_id)
WHERE is_del = 0;
```

## 7.3 `account_forward_rule`

| 字段 | 类型 | 说明 |
|---|---|---|
| `rule_id` | TEXT PK | UUID |
| `account_id` | INTEGER NOT NULL | 关联域名邮箱 |
| `target_id` | TEXT NOT NULL | 关联目标 |
| `enabled` | INTEGER | 0/1 |
| `sender_mode` | TEXT | `all` / `allow` / `deny` |
| `sender_patterns` | TEXT | JSON 数组；精确地址或域名模式 |
| `forward_spam` | INTEGER | 是否转发被标记垃圾邮件 |
| `priority` | INTEGER | 默认 100 |
| `created_by` | INTEGER | 创建者 |
| `created_at` | TEXT | 创建时间 |
| `updated_at` | TEXT | 更新时间 |
| `is_del` | INTEGER | 软删除 |

唯一约束：同一邮箱与目标只能有一条有效规则。

## 7.4 `delivery_log`

| 字段 | 类型 | 说明 |
|---|---|---|
| `delivery_id` | TEXT PK | UUID |
| `request_id` | TEXT | 一次处理链路 ID |
| `direction` | TEXT | `inbound` / `forward` / `outbound` |
| `email_id` | INTEGER | 关联邮件 |
| `account_id` | INTEGER | 关联邮箱 |
| `target_id` | TEXT | 转发目标 |
| `provider` | TEXT | `cloudflare-forward` / `resend` / `smtp2go` / `cloudflare-send` |
| `provider_message_id` | TEXT | 服务商 ID |
| `dedupe_key` | TEXT | 去重键 |
| `status` | TEXT | `pending` / `success` / `failed` / `skipped` |
| `error_code` | TEXT | 规范化错误码 |
| `error_summary` | TEXT | 脱敏摘要 |
| `attempt` | INTEGER | 尝试次数 |
| `duration_ms` | INTEGER | 耗时 |
| `created_at` | TEXT | 创建时间 |
| `finished_at` | TEXT | 完成时间 |

唯一索引示例：

```sql
CREATE UNIQUE INDEX IF NOT EXISTS ux_delivery_forward_once
ON delivery_log(direction, dedupe_key, target_id)
WHERE direction = 'forward' AND status = 'success';
```

## 7.5 `mail_domain`（可选 V1.1）

| 字段 | 类型 | 说明 |
|---|---|---|
| `domain_id` | TEXT PK | UUID |
| `domain` | TEXT UNIQUE | 域名 |
| `enabled` | INTEGER | 启用状态 |
| `default_provider` | TEXT | 默认发送服务 |
| `routing_status` | TEXT | 路由状态 |
| `dns_status` | TEXT | JSON 或聚合状态 |
| `created_at` | TEXT | 创建时间 |
| `updated_at` | TEXT | 更新时间 |

## 7.6 现有表变更

建议对 `account` 增加：

```sql
ALTER TABLE account ADD COLUMN receive_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE account ADD COLUMN send_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE account ADD COLUMN forward_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE account ADD COLUMN outbound_provider TEXT;
ALTER TABLE account ADD COLUMN deleted_at TEXT;
ALTER TABLE account ADD COLUMN deleted_by INTEGER;
```

建议对 `email` 增加：

```sql
ALTER TABLE email ADD COLUMN request_id TEXT;
ALTER TABLE email ADD COLUMN dedupe_key TEXT;
ALTER TABLE email ADD COLUMN raw_r2_key TEXT;
ALTER TABLE email ADD COLUMN size_bytes INTEGER;
ALTER TABLE email ADD COLUMN security_status TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS ux_email_dedupe_key
ON email(dedupe_key) WHERE dedupe_key IS NOT NULL;
```

## 7.7 完整迁移示例

建议新增版本化迁移文件，例如：

```text
mail-worker/migrations/
  0001_baseline.sql
  0002_forwarding.sql
  0003_delivery_log.sql
  0004_account_lifecycle.sql
```

`0002_forwarding.sql` 示例：

```sql
CREATE TABLE IF NOT EXISTS forward_target (
  target_id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  name TEXT,
  owner_user_id INTEGER,
  scope TEXT NOT NULL DEFAULT 'private',
  verify_status TEXT NOT NULL DEFAULT 'pending',
  enabled INTEGER NOT NULL DEFAULT 1,
  verified_at TEXT,
  last_checked_at TEXT,
  note TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  is_del INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS account_forward_rule (
  rule_id TEXT PRIMARY KEY NOT NULL,
  account_id INTEGER NOT NULL,
  target_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  sender_mode TEXT NOT NULL DEFAULT 'all',
  sender_patterns TEXT,
  forward_spam INTEGER NOT NULL DEFAULT 0,
  priority INTEGER NOT NULL DEFAULT 100,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  is_del INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (account_id) REFERENCES account(account_id),
  FOREIGN KEY (target_id) REFERENCES forward_target(target_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_account_forward_rule_active
ON account_forward_rule(account_id, target_id)
WHERE is_del = 0;

CREATE INDEX IF NOT EXISTS ix_account_forward_rule_account
ON account_forward_rule(account_id, enabled, is_del, priority);
```

## 7.8 迁移执行要求

- 禁止把 `jwt_secret` 直接作为公开 URL 的长期迁移密码；
- 迁移命令应检查当前 schema version；
- 每个迁移只执行一次；
- 先备份 D1，再执行生产迁移；
- 迁移失败必须回滚或停止发布；
- CI 先在独立测试 D1 运行；
- 应用启动不得静默修改生产 schema。

# 八、API 设计

## 8.1 统一约定

- 前缀：`/api`；
- JSON 请求与响应；
- 身份使用现有 JWT，但建议改为 HttpOnly Secure Cookie，或至少避免长期 Token 暴露在 LocalStorage；
- 所有写请求要求 CSRF 防护或严格同源；
- 所有请求生成 `X-Request-Id`；
- 错误响应不返回堆栈和服务商密钥；
- 列表接口必须分页并限制最大页大小；
- ID 使用不可预测值；
- 写接口记录审计日志。

统一响应：

```json
{
  "code": 0,
  "message": "ok",
  "data": {},
  "requestId": "..."
}
```

## 8.2 转发目标 API

### 查询

```http
GET /api/forward-target/list?page=1&size=20&status=verified
```

### 创建

```http
POST /api/forward-target/add
Content-Type: application/json

{
  "email": "me@gmail.com",
  "name": "我的常用邮箱",
  "scope": "private",
  "note": "主要收件箱"
}
```

### 更新状态

```http
POST /api/forward-target/check/:targetId
```

第一期可以由管理员人工确认后设置 `verified`，但页面必须提示“还需要在 Cloudflare 中完成验证”。推荐版通过只读 Cloudflare API 查询实际状态，不允许前端直接声明已验证。

### 停用与删除

```http
POST /api/forward-target/disable/:targetId
DELETE /api/forward-target/:targetId
```

删除前检查是否仍被有效规则引用。

## 8.3 邮箱转发规则 API

```http
GET    /api/account/:accountId/forward-rules
PUT    /api/account/:accountId/forward-rules
POST   /api/account/:accountId/forward-test
```

更新示例：

```json
{
  "forwardEnabled": true,
  "rules": [
    {
      "targetId": "target_uuid_1",
      "enabled": true,
      "senderMode": "all",
      "senderPatterns": [],
      "priority": 100
    }
  ]
}
```

服务端校验：

- 当前用户拥有该 account，或有管理员权限；
- 目标属于当前用户或已共享；
- 目标已验证且启用；
- 规则数量未超限；
- 不存在回路；
- 更新采用事务；
- 返回规则最终状态，而不是盲信请求体。

## 8.4 投递日志 API

```http
GET /api/delivery-log/list?direction=forward&status=failed&page=1&size=20
GET /api/delivery-log/:deliveryId
POST /api/delivery-log/:deliveryId/acknowledge
```

V1 不提供“直接重新调用 Cloudflare forward”的按钮，因为原 EmailEvent 已结束。若后续实现基于原始 MIME 的重发，接口命名应为 `replay`，并明确它是一次新的外部发送，不是原始 SMTP 转发。

## 8.5 发送服务 API

```http
GET  /api/provider/status
POST /api/provider/test
PUT  /api/provider/domain/:domain
```

`GET /status` 只返回：

- provider 类型；
- 是否已配置；
- 域名是否验证；
- 最近测试时间；
- 当前可见配额；
- 密钥末 4 位或完全不显示。

不返回 Secret 原文。

## 8.6 邮箱生命周期 API

```http
POST /api/account/add
POST /api/account/batch-add
POST /api/account/:id/disable
POST /api/account/:id/restore
DELETE /api/account/:id
POST /api/account/:id/recreate
```

`recreate` 必须要求管理员选择：

```json
{
  "reuseAddress": true,
  "inheritOldMail": false,
  "purgeOldRules": true
}
```

默认值必须是“不继承旧邮件”。

# 九、后端改造方案

## 9.1 推荐目录

在现有 `mail-worker/src` 下新增：

```text
entity/
  forward-target.js
  account-forward-rule.js
  delivery-log.js

dao/
  forward-target-dao.js
  forward-rule-dao.js
  delivery-log-dao.js

service/
  forward-target-service.js
  forward-rule-service.js
  delivery-log-service.js
  outbound-provider-service.js

provider/
  outbound-provider.js
  resend-provider.js
  smtp2go-provider.js
  cloudflare-provider.js

api/
  forward-target-api.js
  forward-rule-api.js
  delivery-log-api.js
  provider-api.js

security/
  rate-limit.js
  audit.js
  html-sanitizer.js

utils/
  idempotency-utils.js
  provider-error-utils.js
```

## 9.2 入站代码改造

对 `mail-worker/src/email/email.js`：

1. 保留 PostalMime、黑名单、账户和角色检查；
2. 把读取系统设置、解析、存储、转发拆成小函数；
3. 增加 `requestId`、`dedupeKey` 和耗时；
4. 在保存成功后读取邮箱级规则；
5. 逐目标转发，并逐条记录结果；
6. 全局转发作为“系统规则”兼容一段时间；
7. 加入迁移开关：`FORWARD_RULE_ENGINE=v1|legacy`；
8. 日志禁止输出完整邮件正文与完整目标列表；
9. 未知地址默认拒收；
10. 对异常分类，避免一个目标失败阻断其他目标。

兼容策略：

```text
若 account_forward_rule 存在有效规则：使用新规则
否则若 legacy forward_status 开启：使用旧全局规则
否则：不转发
```

上线稳定后再移除旧配置。

## 9.3 发送 Provider Adapter

接口：

```javascript
export class OutboundProvider {
  async send(context, mail) {
    throw new Error('Not implemented');
  }

  async healthCheck(context, domain) {
    throw new Error('Not implemented');
  }
}
```

业务层统一输入：

```javascript
{
  from: { email, name },
  to: [],
  cc: [],
  bcc: [],
  subject,
  text,
  html,
  attachments: [],
  headers: {},
  idempotencyKey
}
```

统一输出：

```javascript
{
  ok: true,
  provider: 'resend',
  providerMessageId: '...',
  accepted: [],
  rejected: [],
  rawStatus: 'accepted'
}
```

### Resend Provider

- 复用现有 SDK；
- Token 由 Worker Secret 读取；
- 多域名时使用 `RESEND_TOKEN_<DOMAIN_KEY>` 或 Secret JSON；
- 保留现有附件与回复头；
- 将服务商错误映射成统一错误码。

### SMTP2GO Provider

推荐使用 HTTP API，而不是在 Worker 中自行维护传统 SMTP 长连接。配置：

```text
SMTP2GO_API_KEY
SMTP2GO_SENDER_DOMAIN
```

能力：

- Webmail 发信；
- 附件；
- 自定义头；
- 返回 message ID；
- 可选 Webhook 同步 delivered/bounce/spam 事件。

Gmail“用其他地址发送”仍使用 SMTP2GO 的 SMTP 凭据；这些凭据不应写进 cloud-mail 前端。

### Cloudflare Provider

- 仅当 `env.email` binding 存在时启用；
- 向任意收件人发信需要 Workers Paid；
- 适合希望减少外部供应商数量的账户；
- 日志以 Email Sending 指标为准，不以 Email Routing 页面中的 dropped 状态判断。

## 9.4 Secret 管理

建议：

```bash
cd mail-worker
pnpm wrangler secret put JWT_SECRET
pnpm wrangler secret put RESEND_API_KEY
pnpm wrangler secret put SMTP2GO_API_KEY
pnpm wrangler secret put CLOUDFLARE_READ_TOKEN
```

`wrangler.toml` 中只保留：

- 域名数组；
- 管理员邮箱；
- 非敏感开关；
- Binding 名称；
- 资源 ID（是否视为敏感可按团队策略处理）。

应用管理台只能更新非敏感业务配置。Secret 轮换由部署流程完成。

## 9.5 SQL 注入修复

当前批量建号路径必须改为 Drizzle 或参数化绑定。示例：

```javascript
const userStmt = c.env.db.prepare(`
  INSERT INTO user
    (email, password, salt, type, os, browser, active_ip,
     create_ip, device, active_time, create_time)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`).bind(
  email, hash, salt, type, os, browser,
  activeIp, activeIp, device, activeTime, activeTime
);

const accountStmt = c.env.db.prepare(`
  INSERT INTO account (email, name, user_id)
  VALUES (?, ?, 0)
`).bind(email, emailUtils.getName(email));
```

还应：

- 删除字符串拼接 SQL；
- 对 `list` 数量设上限；
- 对输入字段做长度限制；
- 对 User-Agent 解析结果做长度限制；
- 公共 Token 改为短时、一次性、范围受限；
- 最好直接取消公网批量建号，改为管理员登录态接口。

## 9.6 权限中间件改造

现有权限由“路由前缀数组 + 权限映射”维护，容易遗漏。推荐把权限声明贴近路由：

```javascript
router.post(
  '/forward-target/add',
  requireAuth(),
  requirePermission('forward-target:add'),
  validateBody(schema),
  handler
);
```

新增权限键：

```text
forward-target:query
forward-target:add
forward-target:set
forward-target:delete
forward-rule:query
forward-rule:set
delivery-log:query
provider:query
provider:test
security:audit
```

必须测试普通用户不能跨 `userId` 或 `accountId` 访问他人资源。

## 9.7 CORS 与 CSRF

生产环境只允许：

```text
https://mail.example.com
```

如果前后端同源，优先完全取消跨域需求。禁止：

```javascript
app.use('*', cors());
```

推荐：

```javascript
cors({
  origin: ['https://mail.example.com'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'Idempotency-Key'],
  credentials: true,
  maxAge: 86400
});
```

使用 Cookie 登录时必须配合 SameSite、CSRF Token 和 Origin 检查。

