---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

<!-- ============================================================================
Component / Pattern Inventory —— 可选的存量盘点。
目标是发现真实 owner、消费者、重复与覆盖缺口，不是补齐一套通用组件清单。
输出位置服从项目原生文档结构。
============================================================================ -->

# Component / Pattern Inventory：<项目 / 范围>

## 范围

- 受影响 product surfaces / tasks：
- 当前项目设计与实现权威：
- 盘点入口、平台与代表性状态：

## 现有 Owners

| Owner | Layer | File / package | User need / semantic role | Consumer surfaces | Decision status | Related / duplicates | State & a11y coverage | Action |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| <name> | pattern / component / primitive | | | | canonical / deprecated / experimental / exception / accidental | | verified / partial / unknown | retain / repair / merge / retire |

## 复用与重复判断

| Need | Nearest healthy owner | Reuse | Extend variant | Compose locally | New shared owner | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| <task / behavior> | | | | | | |

按顺序判断：复用 → 有意义的扩展 → 本地组合 → 有重复证据时新建 owner。
不要默认每个产品都缺 Button、Card、Hero、Dashboard Tile、List Row 或固定
Loading/Empty/Error 组件；状态可能属于 pattern 或 surface。

## Token 与行为收敛

- primitive/global → semantic/alias → component/control 依赖漂移：
- 同义 token、局部 magic values 与合理例外：
- 行为、反馈、焦点、手势、键盘/读屏差异：
- 平台专属实现应保留的差异：

## 行动

- 保留的健康 owner：
- 修复或扩展的 owner：
- 合并/退役的重复项及迁移：
- 暂缓项、原因与重新评估触发条件：
- deprecated 迁移 owner/范围/回退，experimental 收敛条件与 exception 重评触发：
- 覆盖声明：affected-ready / product-complete（后者仅限显式全界面审计）：
- 项目原生事实源更新位置（未采用 DESIGN.md 时不得强行写入）：
