---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

<!-- ============================================================================
页面规格 / Screen Spec —— 一个可选的思考与交接模板，不是所有 UI 工作的
前置门禁。只在页面复杂度、跨角色协作或后续维护价值足以抵消文档成本时使用。
项目原生产品/IA 与设计权威优先；未采用 DESIGN.md 的项目使用自己的组件和 token
命名。缺失描述字段通常是 guidance，只有真实产品决策、受保护边界或项目明确声明
的检查才会暂停其对应动作。
============================================================================ -->

# Screen Spec：<页面名 / 路由>

## 当前设计方向
<引用项目现有设计权威；只有方向确实开放时，才补充 design-read.md 的结论。>

## 基础信息
- product_ia_baseline:
- product_readiness_artifact:
- surface_id:
- screen_name:
- product_domain:
- surface_role: <primary_destination / secondary_destination / contextual_action / setting>
- capability_ids:
- flow_ids:
- decision_ids:
- file_path / route:
- refactor_mode: <none / incremental / hybrid / full_redesign>
- entry_points:
- exit_paths:

## 页面目的与任务
- purpose:
- primary_task（只能有一个，动词开头）:
- secondary_tasks:
- success_definition（用户完成该页的标志）:

## 布局骨架
- 框架：<沿用全局框架（侧栏+顶栏）？还是聚焦模式（如编辑器全屏）？>
- 主内容约束：<引用项目/平台当前布局权威，并说明内容、设备与输入依据>
- 区块划分：<自上而下列出区块；间距引用项目语义值，光学校正保持局部明确>

## 内容块（P1/P2/P3）
| Block | Priority | Purpose | Component | Content Summary | Interactions |
|---|---|---|---|---|---|
| <block_id> | P1 | <服务 primary_task> | <项目原生 owner 或本地组合> | <真实内容摘要> | <用户动作> |

## 组件清单（来自项目当前组件权威）
| 区块 | 组件（项目原生或已采用的组件键名） | 变体/尺寸 | 备注 |
|---|---|---|---|
| <头部> | button-primary | md | 本页唯一 primary |
| <列表> | <健康 list/table/pattern owner> | - | - |
| <缺口> | <尚无健康复用点> | - | 按复用 → 扩展 → 本地组合 → 新建 owner 判断 |

## 页面状态
- Loading：<骨架屏结构（对齐 States & Feedback 章）>
- Empty：<空状态文案 + 主行动>
- Error：<错误呈现方式>
- Success：<成功反馈与下一步>
- 权限/降级：<如适用>
- Offline / No results / Long content：<如适用>

## 行动优先级
- Primary CTA（唯一）:
- Secondary actions:
- Destructive actions:

## 响应式
<按项目/平台已有适配策略，记录信息优先级、布局和交互真正变化的条件；不要
机械套固定断点或只缩放桌面结构。>

## 保留 / 改动 / 禁止改动
- What to keep:
- What to change:
- What not to change（业务逻辑、API、数据模型、导航等受保护项）:

## 风险与回退
- risks:
- rollback_plan:
- 如果本页审核不通过，回退到：<Design Read / IA / Screen Spec / Component / Visual>

## 完成检查（按实际影响选择）
- [ ] primary_task 清晰；若一个页面确有多个并列工作区，已说明其关系
- [ ] 页面与当前产品/IA 基线一致，没有私自新增入口或改变 scope
- [ ] P1/P2/P3 内容块优先级清楚，技术细节仅在目标用户需要时可见
- [ ] 行动优先级清楚；同一决策上下文没有互相竞争的 primary 行动
- [ ] 已覆盖本次改动可能进入的状态，而不是机械要求固定四态
- [ ] 复用了健康组件；确需新模式时由项目当前设计权威承接
- [ ] 项目实际采用的相关检查已运行，未采用的 devrules 工具保持 N/A
- [ ] What not to change 中的受保护边界未被 UI 工作顺手修改
- [ ] 按影响范围使用 devrules/templates/design-acceptance.md
