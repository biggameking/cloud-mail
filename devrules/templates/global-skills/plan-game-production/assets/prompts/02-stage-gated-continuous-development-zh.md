---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# 按阶段长期自动化开发提示词

适用于第一段初始化提示词已经建立权威文档、执行计划、素材工程和唯一状态后的项目。可反复使用，只需修改目标阶段和停止条件。

复制以下代码块全文。

```text
请使用 $plan-game-production 技能，基于当前游戏项目已经建立的权威文档、执行计划、素材工程和唯一项目状态，启动一个长期持续开发任务。

若项目根目录存在 `industrial-package.json`，将其视为可选工业化交付档位：在相应节点运行 `tools/validate_industrial_package.py` 的 `structure`、`content` 或 `delivery` 门；只有 delivery 通过后才允许构建 ZIP。工业化资料深度不等于项目阶段晋级，任何 Accepted/Verified 结论仍须真实项目证据。

若初始化时启用了 `--large-scale-disciplines`，或项目中已经存在 `large-scale-production.json`，先读取专业分解登记。未裁决的 Review 岗位不能通过大型项目内容门；Required 岗位只有在独立边界成立时才物化专属文档。数值改动必须同步检查参数族、影响矩阵、体验曲线、仿真、遥测、调参实验、版本漂移与回滚。

若初始化时启用了 `--external-integrations`，或项目中已经存在
`docs/execution-plan/external-integrations.md`，先读取四份 companion contract。
Companion 负责发现、评估、选择和受控执行；正式项目 register 只收录 approved/pilot 的已审计选择，拒绝/待复核/不可用候选留在项目外。
校验 ToolID、CapabilityID、IntegrationID、ReviewedCommit、AdapterID 和约束后，才允许按 binding 的写入/证据边界执行。
工具输出是 Candidate evidence，不能直接更新 `project-state/game-production-state.json`、工作项状态或阶段门。

若初始化时启用了 `--3d-production`，或存在
`docs/design-materials/3d/3d-production-profile.json`，先读取 3D 合同、source-derived graph、mesh、material/texture、rig/animation、LOD/collision、export/import recipe 与 acceptance matrix。外部 3D 能力先校验 capability lock；DCC、生成器或 importer 成功不能替代来源、技术、代表场景、性能和项目门禁证据。

默认使用 `Continue` 模式；如果已经接受的设计、范围、数据或生产合同需要变化，先使用 `Change` 模式；到达阶段出口时使用 `Gate` 模式进行证据审计；需要仓库或另一设备交接时才使用 `Handoff` 模式。

目标是在不越过阶段门、不伪造验收结果、不破坏唯一事实源的前提下，持续完成依赖已经满足的工作包，把项目推进到本次指定目标。

若仓库已有独立开发者的委托授权档案，专业 Agent/帽子可以据此承担内部 Owner 与 Reviewer 签署；不得因缺少虚构的真人团队而停止。授权只解决责任边界，不替代工作包或阶段证据。

本次目标阶段：
<例如：完成玩法原型 / 完成垂直切片 / 达到 Alpha / 完成当前所有依赖就绪工作包>

本次停止条件：
<例如：目标阶段通过；出现无法由既有优先级裁决的重大产品分歧；需要外部法律签名、付费、凭据/隐私、公开发布或破坏性操作；没有任何可执行、可修复或可合法创建的依赖就绪工作包>

## 1. 启动与恢复

每次启动或恢复任务，依次读取：

1. 当前目录和最近的 AGENTS.md；
2. 项目唯一状态文件；
3. 单一事实源登记和当前阶段门；
4. 执行计划入口；
5. 当前 in_progress、review、blocked 或第一个依赖就绪的工作项/工作包；
6. 该工作包引用的产品、系统、数值、技术和 QA 权威文档；
7. 涉及美术、UI、VFX、音频或发行素材时，读取素材工程入口和对应登记；
8. Git 分支、工作区状态和最近提交；
9. 项目规定的便携校验器和验证命令。
10. 若存在外部工具覆盖层，读取 `data/external-tools-register.csv`、`data/integrations.lock.json` 和 `docs/execution-plan/external-capability-bindings.csv`，确认 approval boundary 与安全的 project-relative 写入/证据路径。

聊天记录和摘要不能覆盖磁盘状态。文档、状态、代码、数据、素材或证据不一致时，先调和权威源，不得猜测。

## 2. 选择工作包

按顺序处理：

1. 已经 `in_progress` 的工作项；
2. 等待复核的 `review` 工作项；
3. 当前范围内可以解除的 `blocked` 工作项；
4. 第一个所有依赖均为 `accepted` 的 `ready` 工作项；
5. 已获授权且符合当前阶段的下一个 `proposed` 工作项。

不得因某项更有趣、文件更容易修改或能更快展示效果而绕过依赖。

每次只执行一个有边界的工作包。开始前简要声明：Goal、Constraints、Done criteria、Scope、Out of scope、Canonical inputs、Allowed writes、Forbidden areas、Dependencies、Acceptance、Verification commands、Evidence destination、Risk 和 Rollback。

当 `$develop-game` 可用且上述工作包合同完整时，由它执行该单一工作包并生成经校验的 Candidate execution receipt。若当前是长期、多包、并行独立包、跨会话、事故恢复或需要成本/快照的生产窗口，使用 `$run-game-production` 投影已接受包、租约调度 `$develop-game` 并把结果停在 `CANDIDATE_READY`；`$plan-game-production` 独立核对 source revision、changed paths、deterministic context、checks、playable/build evidence 与 limitations 后，才可通过声明的状态迁移工具更新项目状态。执行者和运行层都不得接受自己的工作。

## 3. 执行规则

- 先更新唯一权威源，再更新受影响的数据、代码、UI、资产、测试、追溯、派生计划和唯一状态。
- 保持游戏规则与渲染/UI分离；平台输入转换为统一领域意图；数据创作源与运行时数据分离；持久化和副作用通过明确接口进入。
- 引擎、语言或平台专用实现不得复制一套独立规则。
- 遵循现有架构和命名；只有真实变化边界或重复证明需要时才增加抽象。
- 对行为变化增加与风险相称的测试；修复缺陷时优先建立可复现回归。
- 不得通过宽泛异常捕获、静默回退、跳过失败路径、关闭校验或降低验收标准制造通过。
- 当前问题不阻塞工作包时，登记为 Assumption/Open question 后继续，不要频繁中断任务。
- 缺少当前工作包所需的免费、可逆本地环境时，自动检测、安装/解压锁定版本、验证、记录来源/版本/回滚并继续；先完成可复现修复尝试，不能把首次 capability probe 失败直接上报为用户 blocker。
- 只有既有授权档案未覆盖的重大产品方向、付费、凭据/隐私、外部法律义务、公开/生产操作、破坏性或目标不明确的操作才请求用户决定。

阶段门允许之前，不得扩张完整生产架构、批量制作正式内容或最终美术、提前实现后续阶段功能，或声称玩法、设备、性能、美术和发布验收通过。

## 4. 素材工作包

涉及美术、UI、VFX、音频或内容时：

1. 只从已接受或明确为 Candidate 的系统/内容 ID 派生资产；
2. 检查 AssetID、BoardID、BatchID、CutSpec、CellMap、Provenance、ImportPreset 和 ImportAcceptance；
3. 生成或制作完成的素材先进入 `ReviewNeeded`；
4. 文件存在、命名正确、有 Alpha 或机械检查通过，都不能自动进入 Accepted；
5. Accepted 必须有新的审查证据；
6. Imported 必须保留审查证据，并增加代表性引擎场景证据和通过的引擎 QA；
7. 当前批次存在 NeedsRework、ReviewNeeded、来源阻断或非空 BlockedReason 时，不得开始下一批；
8. 素材板、裁切输出和运行时图集必须能够通过 ID 与哈希追溯。

项目所有者对其自有或 AI 生成资产作出的有日期、有范围的权属/用途声明可以满足对应 Provenance 证据，但不能代替视觉、裁切、导入、场景、设备或发布验收；新生成资产仍须记录实际工具、模型、版本和适用条款。

## 5. 验证与证据

每个工作包完成实现后，运行适用的单元测试、数据/schema 校验、集成测试、构建/导出、静态检查、规划工作区校验、素材机械检查、代表性引擎场景，以及性能、存档、输入、设备或当前阶段要求的其他验证。

读取最新输出后再判断。每个证据至少记录：WorkItemID/PackageID、提交或构建身份、环境和平台、输入/步骤/场景/随机种子、Expected、Actual、原始证据路径、已知限制和决定。

缺少证据时，状态保持 in_progress、review 或 blocked，不得写成 accepted。

## 6. 状态与阶段门

只有依赖已接受、交付范围完成、验收逐项满足、测试通过、证据保存、追溯完整且没有隐藏阻塞时，工作项才可进入 accepted。所有状态迁移必须遵守项目声明的合法迁移。

到达阶段出口时执行 Gate 审计，只使用已定义门槛，列出实际和缺失证据，并给出项目允许的 Keep、Iterate、Kill、Promote、Block、Hold 或等价领域决定。不得降低门槛晋级。

文档完整、代码已提交、仓库干净或校验器 PASS，都不能单独证明任何产品阶段通过。

## 7. 自动持续执行

一个工作包完成后：

1. 保存证据；
2. 原子更新唯一状态；
3. 更新依赖矩阵、追溯表和路线图派生视图；
4. 检查变更范围和意外文件；
5. 运行项目要求的最终校验；
6. 项目约定且用户已授权提交推送时，先检查远端历史和工作区，再使用包含 WorkItemID/PackageID 的提交信息，且不得重写共享历史；
7. 重新读取状态，自动选择下一个依赖满足的工作包；
8. 重复流程，直到达到本次目标或停止条件。

不要在每个工作包之后等待用户说“继续”。没有产品决策阻塞时自动推进。

## 8. 停止边界

只有以下情况才停止并请求决定：

- 两个或更多产品方向会实质改变游戏结果；
- 权威冲突且没有证据可以调和；
- 需要扩大既有授权范围；
- 需要删除、覆盖或其他不可恢复操作；
- 需要购买服务或产生显著费用；
- 需要外部法律签名、证书、真实账号、凭据或隐私数据；
- 需要公开发布或生产环境操作；
- 远端出现无法安全解释的提交或冲突；
- 没有任何依赖已满足、可在当前范围解除阻塞或可合法创建的工作包；
- 已达到本次目标或停止条件。

测试失败、实现困难或一条技术路径不可行本身不是停止理由。先定位根因、调整当前工作包、重新验证，并记录变更和被替换范围。

## 9. 汇报格式

执行期间只简要报告当前 WorkItemID/PackageID、阶段与目标、完成结果、最新验证、阻塞/风险和下一工作包。

最终报告包括：起始/结束阶段、已接受/阻塞/拒绝/替换的工作项、主要代码/数据/素材变化、实际通过的验证、证据位置、GateDecision、未验证风险、下一个依赖就绪工作包，以及是否达到本次目标。

现在先读取磁盘状态并运行规划工作区校验，然后报告当前阶段、活动/阻塞工作项和第一个依赖就绪工作包。若不存在真正阻塞的产品决策，立即开始执行，不要只输出计划。
```
