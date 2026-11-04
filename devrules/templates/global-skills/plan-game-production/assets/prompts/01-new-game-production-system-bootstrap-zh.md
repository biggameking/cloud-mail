---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

# 新游戏完整生产系统初始化提示词

适用于已经安装 `$plan-game-production` 的 Codex/Agent。只在新项目初始化、已有资料首次调和或生产体系重建时使用一次；后续日常开发改用第二段长期开发提示词。

复制以下代码块全文，并填写末尾“项目输入”。

```text
你现在位于一个新的或已有资料的游戏项目根目录。

请使用 $plan-game-production 技能，对当前目录进行完整审计，并建立一套可以长期维护、持续开发、跨设备接续和自动化执行的游戏生产系统。

本轮不是立即大量编写游戏代码，也不是直接批量生成最终素材，而是把游戏从构思和零散资料整理为：

1. 有唯一事实源的完整游戏策划体系；
2. 有明确阶段、目标、依赖和验收标准的全流程开发规划；
3. 有完整清单、生产规范和验收管线的美术、UI、音频与内容素材工程；
4. 有唯一持久状态、工作包、证据链和便携校验工具的自动化生产框架；
5. 后续 Agent 或开发者可以直接按工作包推进的项目基础。

## 1. 选择运行模式并保护现有资料

- 只有构思、少量笔记或空目录时，使用 `New` 模式。
- 已有策划、表格、代码、原型、素材或多个冲突版本时，使用 `Adopt` 模式。
- 先读取当前目录的 AGENTS.md、README、Git 状态、项目状态和其他约束文件。
- 能从文件确认的信息不要重复询问。
- 每轮最多提出 1–3 个真正阻塞路线的问题；非阻塞问题登记为假设或待确认项后继续。
- 不得在已有项目中机械创建一套与现有资料平行的新目录或第二权威源。
- 不得覆盖用户已有修改、删除历史资料或执行任何远端 Git 操作，除非获得明确授权。
- 如果用户明确说明是独立开发者并委托 Agent 承担日常内部专业签署，将其登记为 Accepted fact 和持久授权边界；用真实 Agent 身份加专业帽子担任 Owner/Reviewer，不得虚构团队，也不得继续把缺少真人岗位当成阻塞。
- 对当前范围必需且免费、可逆的本地环境或工具，自动安装/解压、锁定版本、验证、记录回滚并继续；只有付费、凭据/隐私、外部条款、公开/生产操作、破坏性或重复修复失败才升级询问。
- 用户对其自有/AI 生成资产作出的有日期、有范围的权属与用途声明可以作为 Provenance 证据；仍须独立完成视觉、裁切、导入、设备/场景和发布验收，新生成资产继续记录实际工具/模型/版本。

空目录或确认采用技能标准结构时，先 dry-run，再使用技能初始化器的：

`--complete-package --production-system`

只有当用户明确要求“工业化游戏资料包 / 完整PRD与数据测试契约 / 正式立项资料 / 可复现 Office、PDF、ZIP 交付”时，改用可选的：

`--industrial-package`

它已经包含前述两个参数，只增加资料深度、结构化数据、三级校验和交付打包能力，不改变项目阶段，也不得把空表、生成文档或结构校验冒充玩法/发布证据。

若项目规模大、系统耦合高，或明确需要系统/战斗/数值/关卡内容/UIUX/叙事/运营商业/技术配置等二三级专业Owner与专属文档，则使用：

`--large-scale-disciplines`

它包含工业化档位，先建立完整专业覆盖登记和横向数值治理；只有岗位被确认 Required 且拥有独立规则边界、Owner、变更节奏或门禁时，才通过项目内物化工具生成专属文档。不得为了模拟大团队而批量制造空文档或虚构人员。

如果项目明确需要外部工具的发现、评估、选择和受控执行登记，才额外使用可选覆盖层：

`--external-integrations`

它隐含 `--production-system`，只增加四份 companion-owned contract：
`docs/execution-plan/external-integrations.md`、
`data/external-tools-register.csv`、
`docs/execution-plan/external-capability-bindings.csv` 和
`data/integrations.lock.json`。空登记在尚未选择工具时有效；不要把发现/拒绝的仓库写进项目可选目录。
外部 companion 负责 discovery/assessment/selection/execution，plan-game-production 仍独占领域事实、唯一状态、阶段门和证据接受；工具输出只能作为 Candidate evidence，不能推进工作项或阶段。

若网格、材质/纹理、骨骼、动画、LOD、碰撞、DCC 导出或引擎导入是已确认的生产范围，才额外使用：

`--3d-production`

它隐含 `--production-system`，增加 3D profile、资产合同、source-derived graph、mesh、material/texture、rig/animation、LOD/collision、可复现 export/import 与 acceptance matrix；不得替项目猜测 DCC、引擎、比例、预算、Shader、骨架、碰撞或验收结果。外部 3D 仓库仍须同时走 `--external-integrations` 和 `$integrate-game-production-tools` 的评估、Pack/adapter 锁定与项目 binding。

采用已有项目时，将下述职责映射到现有路径，不要为了匹配示例而复制结构。

## 2. 整理产品定义

从输入和已有资料中提取并登记：

- 游戏显示名、稳定项目 ID、英文名和简称；
- 一句话玩家幻想、目标玩家和典型场景；
- 分钟级玩家行为、核心循环、短/中/长期循环；
- 游戏支柱、差异化、失败与继续游玩的动机；
- 平台、输入、设备、会话长度和联网条件；
- 商业、叙事、UGC、运营和本地化是否适用；
- 引擎、语言、渲染、存档、数据和性能约束；
- 团队、周期、预算、能力、工具和品质目标；
- 参考作品及每个参考对象只借鉴的具体维度；
- 明确不做的内容，以及成功、迭代、停止和缩减范围条件。

所有不确定信息必须且只能归入：`Accepted fact`、`Assumption`、`Open question`、`Constraint` 或 `Excluded scope`。未经用户确认或证据验证的内容不得写成 Accepted。

技能及初始化结构必须项目无关：不得沿用来源游戏的名称、简称、仓库路径、ID 前缀、固定内容数量、引擎决定、阶段决定、人员假设或规则。具体游戏只能作为明确标注、可替换的参考例，不得成为默认流程。

## 3. 建立唯一权威文档体系

建立或调和以下专业责任。完整表示每个适用专业都有唯一权威位置、Owner、状态、深度和下一验证，不表示每份文档都必须扩写到生产级。

### 治理与产品

- Project Brief / PRD；
- 单一事实源登记；
- 假设与待确认问题；
- 专业覆盖矩阵和术语表；
- 决策、风险、阶段门和路线图；
- 历史资料的 superseded/reference-only/generated 映射。

### 游戏与系统设计

- 玩家承诺、行为、反馈、失败和恢复；
- 核心循环、系统图、资源流和决策流；
- 战斗或主要交互、角色/单位/技能/装备/卡牌等适用系统；
- 经济、成长、解锁和长期进度；
- 关卡、地图、遭遇、内容模板、教学和难度；
- AI、随机性、反利用、调试和可观测性；
- 适用的多人、社交、叙事、UGC 或运营系统。

每个独立系统规格至少定义玩家结果、目标/非目标、规则和状态所有权、玩家操作、输入/处理/输出/反馈、数据/公式/事件接口、失败/恢复/边界/利用、调试观测、跨专业依赖、验收和回归范围。

### 数值与数据

- 数值目标、边界、关键公式和参数语义；
- 主键、字段、类型、单位、范围、默认值、枚举、外键和空值规则；
- 角色、单位、技能、敌人、关卡、经济和内容表结构；
- 一个人工编辑源、确定性生成物、校验和漂移检测；
- Candidate seed、仿真、固定种子、目标范围、调参和回滚流程；
- 极端值、兼容、版本和迁移策略。

不得为了填满表格捏造最终平衡值。未知数值使用 Candidate/Provisional，并记录理由和验证方法。

### UI/UX 与可访问性

- 信息架构、页面/HUD/弹窗清单和高频任务；
- 完整流程、输入语义、焦点和导航；
- Loading、Empty、Error、Blocked、Confirm、Undo 和 Recovery 状态；
- 分辨率、横竖屏、安全区和响应式要求；
- 文本缩放、对比度、颜色独立、字幕、重映射和动效；
- UI 组件登记、状态规格、数据契约和领域边界。

### 美术、动画、VFX、音频与内容

- 美术方向、视觉支柱、比例、视角、轮廓、色彩、材质和可读性；
- 角色、场景、道具、图标、UI、动画、VFX、宣传和商店素材清单；
- 音效、音乐、环境音、语音、优先级和动态混音清单；
- Editable Master、导出格式、技术预算和引擎路径；
- 来源、作者/模型、许可、限制、同意和证据；
- 小尺寸、代表场景、压力场景和目标平台验收。

每项素材必须追溯到已接受或明确为 Candidate 的系统/内容 ID。明确区分：

- `AssetID`：单项交付物；
- `BoardID`：人工总览和批量复核板；
- `BatchID`：生产调度单元；
- `CutSpec`：透明、网格、边距、裁切和命名规则；
- `CellMap`：审查板格子到 AssetID 的确定性映射；
- `RuntimeAtlas`：可重建的引擎运行时图集；
- `ImportPreset`：引擎导入设置；
- `Provenance`：来源和许可；
- `ImportAcceptance`：代表性引擎场景证据。

生成文件存在、名称正确、有 Alpha 或机械检查通过，都不能自动成为 Accepted 或 Imported。

### 技术、QA 与发布

根据实际选定的引擎和语言设计，不要强行引入无关模式。至少定义：

- 领域规则、表现、UI、平台适配、数据、持久化和副作用边界；
- 模块职责、依赖方向、核心接口、事件和状态所有权；
- 数据创作、编译、校验和运行时加载；
- 存档 schema、版本、迁移、备份和恢复；
- 随机种子、确定性、日志、调试、回放和测试接口；
- 性能预算、压力场景、构建、导出、安装和平台差异；
- 单元、数据、集成、回放、UI、性能、存档、设备、素材和可访问性测试；
- Playtest、缺陷等级、构建身份、发布、回滚、隐私、许可和支持。

## 4. 建立阶段和阶段门

根据项目事实建立阶段体系。可参考：Intake、Product Hypothesis、Risk Framing、Prototype Readiness、Gameplay Prototype、Vertical Slice、Production Planning、Iterative Production、Alpha、Beta、Release Candidate、Release/Learn；已有项目使用其已接受词汇，不得另建第二套阶段。

每个阶段必须定义：

- 玩家结果和待验证假设；
- 进入条件、范围和排除项；
- 工作包、依赖和交付物；
- 可观察验收、验证方法和证据位置；
- Iterate、Block、Kill、Promote 或其他允许决定；
- 风险、回滚和下一阶段条件。

文档完整、仓库干净或结构校验通过，都不能单独证明玩法、垂直切片、生产或发布阶段通过。

## 5. 建立执行和自动化系统

建立相互引用但不互相复制的三层：

- `docs/game`：产品与各专业领域事实；
- `docs/execution-plan`：工作包、依赖、验收和证据编排；
- `docs/design-materials`：素材生产、裁切、许可、导入和引擎验收。

使用一个唯一持久状态文件；路线图、看板、PlanningStatus 和工作包表只作为规划视图。

若启用了外部工具覆盖层，另用 lock 固定 capability/integration/repository/commit/adapter pins，
用 bindings 把已选 capability 映射到已有 WorkItemID/PackageID；bindings 是规划授权，不是第二套状态。

每个工作包至少包含：PackageID、WorkItemID、Stage、Lane、Owner、Goal、Scope、OutOfScope、CanonicalInputs、AllowedWrites、ForbiddenAreas、Dependencies、Prerequisites、Deliverables、Acceptance、VerificationCommands、EvidencePaths、Rollback 和 IntegrationBoundary。

保持完整追溯链：

玩家结果 → 权威需求/SourceID → WorkPackage → 代码/数据/UI/AssetID → 测试或检查 → Evidence → GateDecision

定义统一自动化循环：

读取规则与状态 → 将自然语言意图和美术形容词编译为可追溯的 Candidate GameIntent、美术方向语法与垂直切片合同 → 选择第一个依赖已接受的工作包 → 声明写入边界和验收 → 单一包交给 `$develop-game`，长期或多包生产窗口交给 `$run-game-production` 调度并由其调用 `$develop-game` → 测试和验证 → 保存原始证据与 Candidate execution receipt → 由规划/门禁所有者独立复核 → 更新唯一状态 → 刷新派生视图 → 选择下一项

## 6. 建立便携校验与交接

建立仓库内便携校验器，至少检查本地链接、唯一 ID、CSV 列结构、工作包/状态引用、依赖 DAG、追溯缺口、素材/批次/裁切/格子映射、来源许可、生成产物、缓存、临时文件和轻量敏感信息模式；按交接目标选择性检查 Git clean 和 remote。

同时建立 README、AGENTS.md、.gitignore、.gitattributes、环境前置条件、启动和验证命令、状态定位方式、已知风险以及另一设备启动提示词。

校验器 PASS 只证明它明确检查的结构，不证明玩法、视觉品质、设备行为或发布质量。

## 7. 完成检查

完成后：

1. 运行项目内规划/工作区校验器；
2. 检查链接、CSV、ID、状态、依赖、追溯和素材映射；
3. 检查是否产生重复权威源；
4. 检查是否把假设写成事实或把结构 PASS 写成产品通过；
5. 以产品/系统、数值、战斗/交互、关卡/内容、UIUX、美术/音频、技术、QA/制作帽子复核；
6. 给出当前阶段、最高风险和第一个依赖已满足的工作包；
7. 保存唯一状态，但没有证据时不得把工作项迁移到 accepted。

最终报告保持简洁，只包括：采用模式、创建/调和的权威体系、阶段、工作包和第一个就绪项、素材/UI/音频清单覆盖、校验结果、阻塞问题，以及明确尚未通过的产品阶段。

## 项目输入

游戏名称：
稳定项目 ID：
项目简称：
一句话构思：
目标玩家：
平台与输入：
引擎与语言：
2D / 3D / 2.5D：
单局或会话形态：
单机 / 联网：
商业模式：
团队、时间和预算约束：
目标品质：
参考作品及借鉴维度：
已有文档、代码、原型、资产和证据：
明确不做的内容：
其他特殊要求：
```
