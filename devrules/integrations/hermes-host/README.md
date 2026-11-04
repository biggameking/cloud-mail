---
description: Native Hermes host entry, ownership-safe installation, verification and local acceptance.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: local
document_role: structural_index
---

# Hermes → DevRules 原生宿主适配

本目录提供原生 Hermes 插件，不复制 DevRules 规则、技能库或任务监督系统。Hermes 读取同一操作合同、路由与工作流，再使用原生工具执行。模型、权限、项目事实、Skill 源、Goal、Super Watcher、验收和发布继续由已有 owner 管理。

当前实施状态及证据见 [交付报告](../../delivery/changes/2026-09-06-hermes-host-adapter/report.md) 和同目录 manifest。宿主注册仍只声明 E1 离线 prompt routing/context injection；真实 Hermes 生命周期、完整仓库回归和实际效果是不同验收层级。

## 目录责任

| 文件 | 责任 |
|---|---|
| `plugin/__init__.py`、`plugin/plugin.yaml` | 原生注册、短入口、每轮钩子、只读命令；不注册模型工具。 |
| `plugin/runtime.py` | 会话项目解析、安装身份检查、有界 stdin/输出桥接、明确诊断。 |
| `plugin/skills/entry/SKILL.md` | `devrules:entry`，只解释进入当前权威的路径。 |
| `bridge.mjs` | 寻找项目权威，调用既有路由/activation，保留全部必要义务。 |
| `install.mjs`、`paths.mjs` | 显式安装、检查、升级、移除及路径/归属/恢复检查。 |
| `tests/`、`selftest.mjs`、`mutation-probe.py` | 离线回归和故障注入；不替代真实宿主。 |
| `probe.py` | 使用真实 Hermes 发现、注册及 turn-context consumer 的无模型探针。 |

宿主声明在 `hooks/host-capability-registry.mjs`，命令声明在 `scripts/devrules-lib/cli-command-registry.mjs`。公共注册表不静态导入本插件，未分发 Hermes 包的既有宿主仍可加载。全局安装器仅在显式选择 Hermes 时加载本安装器。

## 安装与启用

使用已审查的 DevRules checkout 和现有 Node/Python/Hermes 环境。本适配器不下载依赖、不建立账号、不复制凭据。在 DevRules 源根目录执行：

```bash
node scripts/devrules.mjs hermes install --hermes-home <canonical-profile-root> --json
node scripts/devrules.mjs hermes install --hermes-home <canonical-profile-root> --apply --json
node scripts/devrules.mjs hermes audit --hermes-home <canonical-profile-root> --json
```

已有 launcher 时等价入口为 `devrules hermes install|audit|remove`。另一兼容入口为：

```bash
node scripts/global-devrules.mjs install --surface hermes --hermes-home <canonical-profile-root> --json
node scripts/global-devrules.mjs install --surface hermes --hermes-home <canonical-profile-root> --apply --json
```

`--surface all` 保持既有行为，不静默新增或更新 Hermes。选用 Hermes 的设备由现有设备维护流程对精确 profile 显式调用上述命令；本 PR 不创建更新器或后台服务。

安装器不改写 `config.yaml`。按返回的 `enable.environment` 和 `enable.argv`，在同一 profile 执行原生 `hermes plugins enable devrules`。POSIX 示例：

```bash
HERMES_HOME="<canonical-profile-root>" hermes plugins enable devrules --no-allow-tool-override
```

Windows 设置相同进程环境变量后调用原生命令。自然结束活动任务后开启新会话，检查原生插件发现及 `devrules:entry`；不要强制关闭活动会话来制造健康状态。安装、启用、当前路由健康、真实宿主验证和任务完成分别记录。

## 直接工作与项目身份

正常任务由每轮钩子提供 DevRules 上下文，无需反复粘贴规则。只读辅助命令：

```text
/devrules status
/devrules route 修复项目的失败测试
```

优先使用 Hermes 原生 session-local cwd。只有明确 CLI 平台、无配置目录时才使用该 CLI 启动目录；网关和未知拓扑不借用公共进程 cwd。可使用 profile 私有配置 `plugins.entries.devrules.settings.repository`，但它不得与实际会话冲突或吞并内部另一个 Git 仓库。

Slash 回调没有平台参数。缺少原生 cwd 时可传入精确路径作只读恢复，路径使用 JSON 双引号字符串：

```text
/devrules status --repo "/absolute/project with spaces"
/devrules route --repo "/absolute/project with spaces" 检查当前项目
```

该参数不能覆盖冲突的原生会话/profile；没有 `exec`、安装或发布的命令透传。Windows 路径遵循 JSON 转义，例如 `"C:\\Work\\Project"`。不将私有设备路径写进共享仓库。

从子目录启动时，桥接向上寻找最近的完整项目 `devrules/`，最多 64 层，遇到最近 `.git` 目录或 linked-worktree 的 `.git` 文件即停止，不读取 gitdir 内容或执行项目 Git。`repo` 保留实际 cwd，`projectRoot` 表示发现的项目边界；不能跨嵌套仓库借用父项目规则。非 Git 办公目录无项目规则时保持原始输入范围，使用共享路由，不自动初始化项目。

只存在项目 L0 或 routing/root.json 之一时是部分安装，明确失败；空 L0 也不算可用。路径中的 `..` 在规范化之前拒绝，符号链接、非普通文件、身份变化或超预算读取均失败，不用隐式 realpath 吞掉风险。

## 路由、Skill 与上下文

完整项目实例优先提供指导数据；没有实例才使用安装绑定的共享规则。执行的 JavaScript 始终来自可信安装源，任务仓库只提供路由数据。

每轮给出完整 L0 路径和摘要，要求读取全文；冻结系统短入口不因任务改变，插件不改历史消息。投影保留主目标、普通/条件必读、exact required Skills、动作、产物、证据、决策与能力缺口。完整义务超过注入预算时整体转交现有 CLI，不能只留下前半部分：

```bash
devrules workflow evaluate --repo <authority-query-root> --prompt <task> --host hermes --json
devrules skills dispatch resolve --skill <required-id> --json
devrules skills route --repo <project-root> --query <additional-query> --json
```

查询根由当前上下文提供，不一定等于 cwd。required Skill 必须 exact-id 解析并保留 sealed receipt；模糊检索只做额外发现。读取 live source，不设置指向 DevRules/jax-skills 可写源的 `skills.external_dirs`。原生插件 Skill 的管理只读不等于限制 terminal/file 工具。

任务通过 stdin 传递，不进入 argv 或临时日志。序列化请求上限 64 KiB；子进程 stdout/stderr 边读边限制为各 128 KiB，stderr 不回显，8 秒期限覆盖不读 stdin 或不退出的子进程。超限/超时仅清理本次持有的确切子进程，不 kill 用户会话，不循环重试。插件不是通用 runner 或沙箱；保留原生权限和既有工具 owner。

## 安装安全与诊断

只管理 `<profile>/plugins/devrules` 登记文件，规划/audit 不创建目录。apply 使用独占锁和暂存目录。暂存后重新核对目标字节与目录身份、源内容及锁；用户修改、未知空目录、安装竞争或丢失锁归属时拒绝替换。锁按 inode 与 token 内容核对，旧安装器不能清除已替换的锁。

失败的首次发布也保留必要恢复记录。旧代保存在 `<profile>/plugin-data/devrules/installations/previous-*`，暂存与旧代不递归删除。仅当仍持有原锁、目标空缺、backup 身份/摘要吻合时恢复。检查缩小正常并发窗口，不宣称跨平台原子 no-replace、断电自动恢复、代码签名或抵御同账户恶意进程。

`binding.json` 保持原 schema，绑定 Node、可信源及两个桥接入口摘要；不冻结整个 DevRules 依赖树。源安全/发布仍由已有 owner 管理，桥接入口变更后显式重装，并自然进入新会话。

JSON 模式失败返回稳定 `reason`，不回显任务或任意底层错误。典型处理：`partial-project-authority` 修复项目实例；`profile-session-project-conflict` 纠正精确绑定；`owned-file-drift` 保全并调解用户修改；`installation-busy`/`installation-lock-lost` 核查原操作；超预算使用完整 CLI，而非删除要求。

## 移除和中断恢复

先在精确 profile 原生禁用，不终止活动任务。在合适时点执行：

```bash
devrules hermes remove --hermes-home <canonical-profile-root> --json
devrules hermes remove --hermes-home <canonical-profile-root> --apply --json
```

不会清空配置、用户 Skill、历史、凭据或任务。中断残留锁时，读取私有记录的 owner/PID/token/target/stage/backup，由现有进程 owner 确认原安装进程已退出，不凭年龄推断。保全全部字节；只有空目标与确证 backup 才能恢复，存在其他用户/操作内容时先调解。处理后仅移走确证已终止操作的锁，再 audit；不要删除整个 profile。

## 宿主能力声明

```text
显式 profile 安装 + 原生启用
 -> 冻结的短入口指针 + 精确会话项目
 -> 规范 L0 摘要与完整的必需 owner 引用
 -> 现有路由回执 + 激活义务 + 能力缺口
 -> 继承作用域下的原生 Hermes 工具
 -> 现有验证、Goal、Watcher、Skill 与交付权威
```

宿主注册表只声明 fixture 级别的提示路由与上下文注入。完成拦截、sealed Skill
分派与监督仍不可用，不构成原生对等。项目权威不完整、路径不安全、源入口漂移
或路由闭包超预算时给出显式降级指引，绝不截断必需义务，也不把任务判为通过。
更新保留先前的托管字节并拒绝覆盖用户编辑。本适配器不替代模型、记忆、项目事实
或发布 owner，不安装调度器。

## 验证与采用边界

```bash
node integrations/hermes-host/selftest.mjs
python3 integrations/hermes-host/mutation-probe.py
<hermes-python> integrations/hermes-host/probe.py --hermes-root <reviewed-hermes-checkout>
```

`DEVRULES_TEST_PYTHON` 可指定已有解释器。完整 selftest 保留原注册测试，不因云端副本缺失而跳过。probe 默认固定 Hermes `96ed0e71ea2d75d325cc05c3e6468d213de2408d`，实际使用原生发现/注册、turn-context consumer 与请求内容组合；仅操作新建临时 profile，不构造 LLM。源码、依赖与 profile 均需隔离审查，网络 monkeypatch 不是 OS 沙箱。probe 本身不能证明 CLI/Desktop/ACP、resume/compact、真实账号或实际任务已经通过。

通用外挂目录另有 `hermes-agent` **candidate**，固定同一源码，所有权限仍为 false。这完成“先登记、可发现”的要求，不意味着安装、worker/网关采用或生产授权。原生宿主适配与候选执行 Provider 是两个不同用途。AutoGrowth 生产 provider 策略、jax-skills 核心成员、Goal/Watcher 和记忆 owner 不变；后续效果 A/B、网关或夜间 worker 只在真实场景需要时另行验证。

The offline native probe isolates default bundled plugins through Hermes
`HERMES_BUNDLED_PLUGINS`, pointing only to its own empty temporary directory.
It still uses native user-plugin discovery and requires exactly the expected
zero-tool registration. This proves neither coexistence with bundled plugins
nor a live CLI, Desktop, ACP or resumed model session.
