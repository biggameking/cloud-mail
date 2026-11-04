---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

<!-- ============================================================================
UI 现状审计表 —— 可选的证据化审计与交接模板。
适用于已有产品的聚焦审计、渐进重构或显式设计系统收编。项目原生产品/IA、
组件、token、平台规范与验证方式优先；未采用 DESIGN.md 或 managed tooling
的项目不要为了填写本表而引入它们。

审计的默认结果是 guidance / review。只有扫描不完整、证据失真、受保护边界
或项目明确提升的规则，才阻断对应的验收声明。
============================================================================ -->

# UI 现状审计：<项目 / 范围>

## 0. 范围与基线

- 审计目标与受影响用户任务：
- 产品界面树范围（surface ID / 入口 / 出口）：
- 当前产品/IA 权威：
- 当前设计与平台权威：
- 代表性设备、视口、内容、语言、外观与状态：
- 明确不改的业务、数据、导航、品牌与平台边界：

## A. 保留（Retain）

记录重构中必须保护的有效事实，而不是把所有现状视为债务。

- 已验证的信息架构、主流程与用户习惯：
- 品牌资产、真实媒体、文案语气与平台资产：
- 健康的模式、组件、token、交互和无障碍行为：
- 运行良好的状态、恢复路径与性能特征：

## B. 修复（Repair）

每项都绑定 surface、状态与证据。以下只是诊断线索，不是禁用清单：

| 发现 | Surface / state | 证据 | 用户影响 | 建议 | 级别 |
| --- | --- | --- | --- | --- | --- |
| <层级、分组、行为、文案、适配、可访问性或视觉漂移> | <ID / state> | <文件、运行态、截图或命令> | <任务影响> | <最小根因修复> | guidance / review / blocker |

可检查：

- P1/P2/P3 层级是否服务当前任务，而非代码模块；
- 控件是否有清晰 signifier、结果、反馈、恢复和输入方式；
- 技术说明、占位文案、同义重复或泛化营销话术是否干扰用户；
- 卡片、圆角、阴影、渐变、玻璃、徽章、monospace、超大标题或动效
  是否承担明确的结构、状态、品牌或焦点作用；
- 内容极值、空/错/载入/离线/权限等可达状态是否破坏结构；
- 动态字体、键盘/读屏、对比度、触控目标、Reduce Motion 等相关条件；
- 邻近界面是否因局部修补产生间距、字体、颜色、radius、图标或行为方言。

## C. 退役（Retire）

| 对象 | 退役依据 | 受影响消费者 | 替代/迁移 | 可回退方式 |
| --- | --- | --- | --- | --- |
| <重复组件、无主模式、无效装饰或旧 token> | <用户/维护证据> | <surfaces> | <健康 owner 或本地组合> | <rollback> |

不要为了“去 AI 味”机械删除有产品依据的表达，也不要为了清单完整默认新增
Card、Hero、Dashboard Tile 或固定断点。

## D. 系统收敛

按项目现有命名填写；只有明确采用 managed DESIGN.md 时才映射到该文件。

- surface / pattern / component 边界：
- primitive/global → semantic/alias → component/control token 单向关系：
- spacing / typography / color / radius / elevation / motion 语义映射：
- 重复实现的复用阶梯结论（复用 → 扩展 → 本地组合 → 新建 owner）：
- candidate / stable / deprecated（或项目等价）状态与 owner：
- canonical / deprecated / experimental / exception / accidental 决策分类：
- deprecated 迁移、exception 重评与 experimental 收敛台账：

## E. 运行证据

`pass / partial / fail / not_observed` 如实填写；截图不能单独证明交互或可访问性。

| Dimension | Surface / state | Method | Result | Evidence | Limitations |
| --- | --- | --- | --- | --- | --- |
| visual | | | | | |
| interaction | | | | | |
| accessibility | | | | | |
| performance（如相关） | | | | | |

视觉对比声称等价时，保留一致环境下的 reference / current / diff 或可复现命令。
自动化可访问性结果注明未覆盖的键盘、读屏、认知与真实可用性范围。

## F. 行动映射

| 发现 | 处置 | Owner / 去向 | 验证 | 状态 |
| --- | --- | --- | --- | --- |
| <条目> | retain / repair / retire / defer | <项目原生事实源、组件或本地实现> | <最小证据> | planned / done / observed |

每个已处理条目应能追溯：标准决策/状态 → token 或 owner → component/pattern →
surface/state → 可复现证据。聚焦审计只声明 affected-ready；只有显式全界面审计
可以声明 product-complete。

## 完成判断

- [ ] 受影响界面树已覆盖，未知范围没有伪装成全量审计
- [ ] 有效资产与受保护边界得到保留
- [ ] 相关问题落到根因和 owner，而非只在截图上做局部微调
- [ ] 所用检查来自项目实际能力；未采用的工具标记 N/A
- [ ] 各证据维度和限制独立报告，未把静态分数或单张截图写成 UI 质量结论
