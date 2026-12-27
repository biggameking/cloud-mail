# Part 4: Sprints, Testing, Rollout, Risks & Deliverables (Ch. 15–21)

# 十五、开发迭代与 PR 拆解

## 15.1 Sprint 0：基线与安全（P0）

目标：让上游基线可以安全进入测试环境。

任务：

- 固定 Commit 和建立 Fork 同步策略；
- 修复批量建号 SQL；
- 关闭公开注册/公共批量 API；
- 限制 CORS；
- Secret 迁移；
- 初始化接口治理；
- HTML 隔离；
- 软删除测试与修复；
- 基础安全回归。

建议 PR：

```text
PR-001 security: parameterize public addUser inserts
PR-002 security: restrict cors and protect bootstrap routes
PR-003 security: move runtime credentials to Worker Secrets
PR-004 security: sandbox inbound HTML and fix preview injection
PR-005 fix: define account restore/recreate semantics
```

## 15.2 Sprint 1：数据模型和后端规则

- 添加迁移；
- 新增 Entity/DAO/Service；
- 转发目标 CRUD；
- 邮箱规则 CRUD；
- 权限检查；
- `delivery_log`；
- 入站新规则引擎；
- Legacy 兼容开关；
- 单元和集成测试。

## 15.3 Sprint 2：管理台

- 转发目标页面；
- 邮箱规则页面；
- 投递日志页面；
- 邮箱管理增强；
- 权限菜单；
- i18n；
- 移动端适配；
- 错误与空状态。

## 15.4 Sprint 3：发送服务适配

- 抽象 Provider；
- 迁移现有 Resend；
- SMTP2GO HTTP Provider；
- Cloudflare Provider 回归；
- 幂等键；
- Provider 健康检查；
- 配额与错误映射。

## 15.5 Sprint 4：部署、监控和验收

- dev/staging/prod 配置；
- GitHub Actions；
- DNS 与 Email Routing；
- 备份恢复；
- 端到端测试；
- 压力和大附件测试；
- 运行手册；
- 上线和回滚演练。

AI 邮件监控、批量摘要、零成本护栏与后续 Agents SDK 升级条件，见专项规划：
[`docs/AI_MAIL_AGENT_PLAN.md`](AI_MAIL_AGENT_PLAN.md)。

## 15.6 Definition of Done

每个 PR 至少满足：

- 有测试；
- 无 Secret；
- 有数据库迁移及回滚说明；
- 有权限校验；
- 有错误码；
- 有日志但不泄露内容；
- 更新本说明书或对应 ADR；
- 前端有加载、空、错误状态；
- 通过 lint/build/test，并在 staging 完成真实收发验证。

# 十六、测试方案与验收标准

## 16.1 单元测试

### 规则引擎

- 邮箱无规则；
- 单目标；
- 多目标；
- 未验证目标；
- 停用目标；
- 白名单命中/未命中；
- 黑名单命中；
- 自转发；
- 两邮箱循环；
- 已成功投递去重；
- 规则数超限；
- 普通用户越权。

### 地址与输入

- 大小写；
- Unicode/IDN 策略；
- 引号、反斜杠、控制字符；
- 超长本地部分；
- 恶意 User-Agent；
- 批量列表超限；
- 重复邮箱；
- 软删除冲突。

### Provider

- 成功；
- API Key 无效；
- 域名未验证；
- 每日限额；
- 网络超时；
- 429；
- 5xx；
- 附件过大；
- 重复幂等键；
- 服务商错误脱敏。

## 16.2 集成测试

- D1 迁移从空库执行；
- 从上游基线库升级；
- 新增/删除/恢复邮箱；
- 新增目标与规则；
- EmailEvent mock；
- 附件写入和权限下载；
- Delivery Log 查询；
- 用户角色和管理员权限；
- Secret 缺失时的明确错误；
- Legacy 转发兼容。

## 16.3 安全测试

- SQL 注入 payload；
- XSS：script、onerror、svg、iframe、反引号、`${}`、`</script>`；
- IDOR：替换 accountId、targetId、emailId、attachmentId；
- CORS 非法 Origin；
- CSRF；
- 暴力登录；
- Token 重放；
- 公共初始化路径；
- 文件名路径穿越；
- 超大请求体；
- 日志 Secret 泄露；
- R2 未授权访问。

## 16.4 端到端测试矩阵

| 编号 | 场景 | 预期 |
|---|---|---|
| E2E-01 | 外部 Gmail → `hello@example.com` | Webmail 出现，正文正确 |
| E2E-02 | 带附件邮件 | R2 保存，授权用户可下载 |
| E2E-03 | 未创建地址 | SMTP 侧被拒收，不进入 D1 |
| E2E-04 | 邮箱停用 | 拒收或按产品定义处理 |
| E2E-05 | 单目标转发 | Gmail 收到；日志 success |
| E2E-06 | 两目标转发 | 两个已验证目标都收到 |
| E2E-07 | 一个目标失败 | 另一个仍成功；各自日志独立 |
| E2E-08 | Webmail → Gmail | From 正确；SPF/DKIM/DMARC 结果符合预期 |
| E2E-09 | Webmail 回复 | `In-Reply-To` 与线程正确 |
| E2E-10 | Gmail 经 SMTP2GO 域名发信 | From 为域名地址，投递成功 |
| E2E-11 | HTML 恶意邮件 | 不执行脚本，不读取会话 |
| E2E-12 | 同一事件重复处理 | 只存一份或按明确策略处理 |
| E2E-13 | 软删除后重建同名地址 | 不泄露旧邮件 |
| E2E-14 | 普通用户访问他人规则 | 403 |

## 16.5 性能与限额测试

- 纯文本小邮件；
- 1、5、10、20 MiB 附件；
- 多附件；
- 大量 HTML 节点；
- 3 个转发目标；
- 同时 20 封入站；
- 每日发信接近服务商上限；
- D1 大分页查询；
- R2 下载；
- Workers CPU 日志。

免费层若在真实大附件测试中出现 `EXCEEDED_CPU`，不要通过删除安全检查来“优化”，应升级 Workers 或重构处理流程。

## 16.6 验收标准

上线必须满足：

- 连续 7 天真实收信无未解释丢失；
- 100 封测试邮件入站成功率 99% 以上，失败均有可定位原因；
- 转发成功率与目标邮箱过滤情况可区分；
- Webmail 发信能通过目标邮箱的认证检查；
- P0 安全项全部关闭；
- D1/R2 恢复演练成功；
- staging 到 prod 发布与回滚演练成功；
- 监控能识别 `EXCEEDED_CPU`、5xx、发信限额和存储增长。

# 十七、上线、回滚与运维

## 17.1 上线顺序

1. 生产资源和 Secret 准备；
2. D1 备份；
3. 部署兼容新旧数据结构的代码；
4. 执行迁移；
5. 管理台健康检查；
6. 创建测试邮箱；
7. 只对测试域名或子域启用 Email Routing；
8. 验证收、发、转发；
9. 再切换正式域名；
10. 观察 24–72 小时；
11. 关闭 Legacy 规则；
12. 清理不再使用的旧 Secret 和入口。

## 17.2 回滚原则

- 代码回滚不自动回滚数据；
- 数据迁移尽量向后兼容一个版本；
- 新字段先可空或有默认值；
- 删除列和表至少延后一版；
- Email Routing 可以快速切回临时外部邮箱，但会绕过 Webmail，仅作为灾难恢复；
- 回滚前记录当前 Worker 版本、D1 版本和 DNS 状态。

## 17.3 灾难恢复路由

准备一条未启用的应急方案：

```text
Catch-all → 已验证的应急 Gmail
```

当 Worker 长时间不可用且无法立即修复时，可临时把 Catch-all 从 Worker 切到应急 Gmail。缺点是期间邮件不进入 cloud-mail，因此必须记录切换窗口，并在恢复后人工归档。

## 17.4 监控指标

- 入站总数、成功、拒收、解析失败；
- 每域/每邮箱入站量；
- 转发成功率、失败率、目标失败分布；
- 发信成功、429、5xx、退信；
- Worker CPU、异常、`EXCEEDED_CPU`；
- D1 读写与大小；
- KV 读写；
- R2 总量与每日增长；
- 登录失败、批量建号和规则变更；
- Secret 最近轮换时间；
- DMARC 报告趋势。

## 17.5 告警建议

| 告警 | 阈值示例 |
|---|---|
| Worker 5xx | 5 分钟超过 5 次 |
| 入站解析失败 | 15 分钟超过 3 封 |
| 转发失败率 | 15 分钟超过 10%，且至少 5 封 |
| 发信 429 | 任意出现即通知 |
| `EXCEEDED_CPU` | 任意出现即通知 |
| R2 增长 | 单日超过近 7 日均值 3 倍 |
| 登录失败 | 同 IP 10 分钟超过 10 次 |
| 管理员配置变更 | 实时审计通知 |

## 17.6 备份

至少保留：

- D1 定期导出；
- R2 对象清单和生命周期策略；
- `wrangler.toml` 非敏感配置；
- Secret 名称与轮换记录，但不在普通备份中保存明文；
- 部署 Commit、迁移版本和 DNS 记录导出；
- 恢复步骤文档。

每季度进行一次恢复演练，而不是只确认“有备份文件”。

# 十八、风险清单与决策

| 风险 | 影响 | 缓解措施 |
|---|---|---|
| 把项目误当成 IMAP 邮箱 | 客户端无法添加账户 | 在产品页明确 Webmail 定位；需要 IMAP 时选择托管服务 |
| Workers Free CPU 太低 | 大邮件解析失败 | 监控 `EXCEEDED_CPU`；升级 Paid；限制附件与优化解析 |
| 转发目标未验证 | 转发失败 | 创建规则前强校验；管理台显示状态 |
| Gmail 回复暴露个人地址 | 品牌与隐私问题 | Webmail 回复，或 SMTP2GO “Send mail as” |
| Catch-all 引入垃圾邮件 | 存储和 CPU 增长 | 未知地址默认拒收；黑名单、配额和限流 |
| 服务商免费额度变化 | 成本或停发 | Provider Adapter；配额告警；上线前复核 |
| 上游同步覆盖二开 | 功能回归 | Fork、独立模块、上游同步 PR、回归测试 |
| HTML 邮件 XSS | 会话和数据泄露 | sandbox、清洗、CSP、外图默认关闭 |
| 软删除复用泄露旧邮件 | 严重隐私事件 | 明确恢复/重建流程；默认不继承 |
| 公共批量 Token 泄露 | 非法建号和 SQL 风险 | 取消公网接口；短时一次性 Token；管理员登录态 |
| Secret 存 D1/前端 | 账号接管 | Worker Secrets；最小权限；轮换 |
| 转发失败不能原生重试 | 邮件只留在 Webmail | 先存储；告警；可选保存原始 MIME并设计重放 |
| 多域名超出 Resend Free | 不能免费发信 | 单域先上线；升级计划；SMTP2GO/Cloudflare 适配 |

## 18.1 关键架构决策（ADR 摘要）

### ADR-001：使用 Catch-all → Worker

**决定**：不为每个邮箱建立 Cloudflare 路由。

**原因**：可以创建大量逻辑邮箱，统一执行存储、安全与规则。

### ADR-002：V1 不实现 IMAP

**决定**：保持 Webmail + 外部转发。

**原因**：Workers 架构与传统长连接邮件协议不匹配；强行实现会显著增加可靠性、安全和运维成本。

### ADR-003：先存储后转发

**决定**：Webmail 为系统记录源，外部邮箱为通知/操作入口。

**原因**：转发失败时仍有副本，便于审计和排障。

### ADR-004：发信 Provider 解耦

**决定**：Resend 为默认，不把业务层锁定到单一服务。

**原因**：免费额度、域名数、价格和可用性可能变化。

**ADR-005：Cloudflare 管理转发验证。** 应用只读取验证状态，不绕过目标确认，避免系统成为开放转发器。

# 十九、最终推荐配置

## 19.1 你的首选配置

```text
DNS：Cloudflare DNS
管理台：mail.example.com
入站：Email Routing Catch-all → cloud-mail Worker
邮箱：在 cloud-mail 管理台创建
存储：D1 + KV + R2
Webmail 发信：Resend Free
外部转发：Cloudflare message.forward() → 已验证 Gmail
Gmail 域名回复（可选）：SMTP2GO Free
安全：Cloudflare Access + 应用登录 + MFA
未知地址：默认拒收
公开注册：关闭
```

## 19.2 实施优先级

第一优先：

- 安全 P0；
- 跑通单域、单外部目标；
- 管理员创建多个邮箱；
- 收件、附件、发信和全局转发。

第二优先：

- 邮箱级转发目标与规则；
- 日志；
- 前端页面；
- SMTP2GO Adapter；
- DNS 健康检查。

第三优先：

- 原始 MIME、重放、Webhook；
- 更复杂多租户和审计；
- 异步处理与多 Provider 故障切换。

## 19.3 成功后的使用方式

管理员：

1. 登录 `mail.example.com`；
2. 创建 `hello@example.com`、`invoice@example.com` 等；
3. 添加并验证常用 Gmail；
4. 为每个邮箱选择转发目标；
5. 查看所有投递日志和配额。

普通用户：

1. 登录管理台；
2. 查看自己拥有的多个邮箱；
3. 在 Webmail 收发；
4. 设置自己的转发规则；
5. 在 Gmail 收到转发邮件；
6. 需要以域名地址回复时使用 Webmail，或配置 SMTP2GO “Send mail as”。

## 19.4 最终判断

这个仓库很适合你的目标，前提是把它理解为：

> **Cloudflare 上的域名邮箱 Webmail 与控制平面，而不是传统 IMAP 邮件服务器。**

对于“自己域名、很多地址、低成本收发、转发到常用邮箱、网页统一管理”这一组需求，它的基础能力与部署模型高度匹配。最关键的二次开发不是重新造收发邮件，而是补齐**邮箱级转发、统一投递日志、发送服务适配和安全生产化**。

# 二十、交付物清单

二次开发完成后仓库至少包含：

```text
docs/CUSTOM_DOMAIN_MAIL_IMPLEMENTATION.md
migrations/0002_forwarding.sql
migrations/0003_delivery_log.sql
migrations/0004_account_lifecycle.sql
mail-worker/src/provider/*
mail-worker/src/service/forward-*-service.js
mail-worker/src/service/delivery-log-service.js
mail-worker/src/api/forward-*.js
mail-worker/src/api/delivery-log-api.js
mail-vue/src/views/forward/*
mail-vue/src/views/provider/*
test/forward-rule.test.js
test/security-regression.test.js
test/provider-adapter.test.js
RUNBOOK.md
SECURITY.md
UPSTREAM_BASE.txt
```

发布材料：

- 生产 `wrangler.toml` 模板；
- Secret 名称清单；
- DNS 记录检查表；
- D1 迁移与备份记录；
- E2E 验收报告；
- 回滚步骤；
- 当前上游 Commit 和二开版本号。

# 二十一、参考资料

以下链接用于实施时复核；价格、配额和仓库代码会变化，部署前以当时官方页面为准。

1. Cloud Mail 仓库：<https://github.com/maillab/cloud-mail>
2. Cloud Mail 部署说明：<https://github.com/maillab/cloud-mail/blob/main/doc/github-action.md>
3. Cloudflare Workers Pricing：<https://developers.cloudflare.com/workers/platform/pricing/>
4. Cloudflare Email Service Pricing：<https://developers.cloudflare.com/email-service/platform/pricing/>
5. Cloudflare Email Service Limits：<https://developers.cloudflare.com/email-service/platform/limits/>
6. Cloudflare Email Routing Rules and Addresses：<https://developers.cloudflare.com/email-service/configuration/email-routing-addresses/>
7. Resend Pricing：<https://resend.com/pricing>
8. SMTP2GO Pricing：<https://www.smtp2go.com/pricing/>
9. Cloud Mail SQL 注入 Issue #403：<https://github.com/maillab/cloud-mail/issues/403>
10. Cloud Mail HTML/XSS Issue #404：<https://github.com/maillab/cloud-mail/issues/404>
11. Cloud Mail 软删除重建 Issue #433：<https://github.com/maillab/cloud-mail/issues/433>

---

**文档结束。** 实施时请把 `example.com`、资源名称、配额和环境变量替换为你的实际值，并在文档首页记录最终采用的上游 Commit。
