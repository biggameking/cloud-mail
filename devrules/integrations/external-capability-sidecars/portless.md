---
description: Optional Portless named-preview candidate, source limits and bounded product pilot handoff.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
document_role: capability_reference
---

# Portless：按需命名预览候选

仅在多项目入口混淆、已有 worktree 并行预览或产品截图取证需要时读取。
已有数字端口/Caddy/Traefik 足够时继续使用，不创建新框架、服务包装器或全局必读上下文。

## 来源与状态

- 源码：vercel-labs/portless，v0.15.6，对应 `713f84dec04b5328c02ffc62d1937b27a80fbc5f`；源码包声明 Apache-2.0、Node24+。
- `catalog.json` 的 `portless` 是 universal/candidate/零权限。`frontend.preview.named-origin` 仅描述发现用途，**不是新增 Host 能力或联邦 Provider offer**。
- 当前没有安装、设备健康、项目采用、Adapter 合格或实测提效证据。完整源码摘要、npm 制品完整性与 git→npm 对应关系仍需验证；不能把 Git commit 当成 npm integrity。
- 按既有 `../../workflows/external-capability-adoption.md` 和本目录 README 的正常项目依赖路径采用；不要为普通开发包发明服务包装器。若以后需要 Agent 联邦调用，再按 `../external-capability-protocol/ONBOARDING.md` 建立真实能力、Provider、采用、绑定与固定操作适配。不要把本描述标签伪装成已注册 Host ID。

## 原生用途与边界

输入是项目确定的开发命令与应用名，输出是本地代理入口及实际服务进程；它不是截图、健康、业务正确性或构建身份证明。
`portless get preview-app` 只构造地址，不带 `--json`，不证明进程运行。最终可用性要同时观察代理、应用、具体版本及业务流程。
linked worktree 的分支末段可能撞名：`feature/login` 与 `fix/login` 均可能得到 `login`。运行前核对**最终**主机名，冲突更名，不用 `--force`。
不同 URL 不隔离数据库、账户、浏览器状态、缓存或共享 API。

## 第一源码试点

已记录的试点产品及其 PR、分支身份保留在[交付报告](../../delivery/changes/2026-09-09-portless-pilot/report.md)，不作为共享模板的项目默认值。
选它是因为存在实际 Vite 前端与预览/导出路径，并已发现固定 HMR 端口妨碍命名代理；**尚未运行原流程或证明净收益**。
本次只支持可选前端命令，不包裹会按端口杀进程的总 `dev`。入口、12项配置检查、真实身份取证及回退步骤在产品 PR 的：
`delivery/changes/2026-09-09-portless-web-pilot/report.md`。

| 使用者 | 用法 | 独立证明 |
|---|---|---|
| 产品开发 Agent | 原入口与命名入口同一 HTML 预览/导出任务 | 实例、导出内容/尺寸/格式、耗时与修复次数 |
| 浏览器验收 Agent | 使用核验后的入口，不猜端口 | 正确工作目录/源码状态、HMR、无代理绕过 |
| 现有 worktree 对照 | 每个已存在实例独立名字及任务临时标记 | A/B 互不串路由，退出 A 不影响 B |
| AutoGrowth | 只消费已保存、绑定产品版本的图片/录屏 | 文件哈希、来源、审阅/发布各自权限；URL仅辅助 |

没有已有 HTML 审阅服务时，AutoGrowth 继续文件审阅，不创建新服务器。
本任务不涉及游戏生产或小说 Skill，因此不改 jax-skills。

## 本地接手顺序

1. 分别核对两个 PR 的当前 base/head、未合并状态和全量差异。代码可能已变化，不能使用本报告中的旧 head 代替 fresh readback；按当前用户授权和各自验收门分别处理。
2. 在当前设备选择已有正确项目位置，遵循 Git/source 安全流程，不增加无必要 worktree。先运行原前端入口形成现场基线；无实际问题/无净收益可保留候选，不强行采用。
3. 先审查固定制品、安装位置、来源完整性、Node24运行时与既有项目采用记录。常规任务范围内已有授权可直接经相应机制推进；不制造虚拟审批角色。缺失能力或安全边界只暂停对应操作，普通开发继续。
4. 读取设备现有代理配置、监听范围和使用者。默认首次运行可能产生 CA/信任/443/hosts 副作用；复用上次配置也可能改变预期。不能为了试点重置共享代理。已有安全代理可复用；否则先完成独立、边界明确的设备准备，再启动可选入口。
5. 完成产品说明的真实业务、实例、HMR、并发退出与回退验证，再决定项目采用。其他平台未验不能冒充已验，也不阻塞当前平台独立工作。

## 设备记录与并行 PR

目录摘要变化会令旧 private overlay 过期。8项原生合同测试中已验证拒绝旧摘要。
保留既有安装、禁用和来源证据，通过已有 owner 核对后协调；不能删除 overlay 模拟首次安装，也不能直接把每条记录标为 healthy/enabled。
若既有 CLI 拒绝过期 overlay，不猜测新命令或绕过校验；按既有 sidecar/Spark 接续说明处理，仅暂停相关新外挂调用，保留现有进程和普通开发。

PR #119 已合并并随 v5.62.0 发布。本 PR 已协调当前 main：按稳定 ID 完整保留现有条目及 disabled 状态，仅追加 Portless，使用原生 sealer 生成摘要并重新验证。后续目录增量仍须保留既有记录，不能整文件覆盖。

## 回退与非目标

不执行自动安装、开机服务、全局 clean/prune、强制接管、CA/hosts 重置、LAN/公开分享、Production、账户或发布动作；需要时另走现有受控路径。
项目回退只恢复原 `dev:web` 入口并移除本次可选变更；目录回退只撤回本 PR 候选/说明，不删历史或设备记录。成功注册、合并或配置测试通过都不代表实测提效。

具体需求链、云端证据与原生全量验收命令：
[本次交付报告](../../delivery/changes/2026-09-09-portless-pilot/report.md)。
