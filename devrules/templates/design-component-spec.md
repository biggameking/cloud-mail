---
ownership: seed
governs: product
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---

<!-- ============================================================================
组件契约 —— 复杂、复用、争议或长期维护价值较高时使用的可选模板。
项目原生组件文档、平台 API 与 token 权威优先；不要为了填表创建变体、尺寸、
状态、token 或 managed DESIGN.md。简单本地组合可以只留在代码和测试中。
============================================================================ -->

### <组件 / 模式名称>

## 1. 准入依据

- 服务的用户任务或重复问题：
- 当前消费者 / surface：
- 相近组件、模式与重复实现：
- 复用阶梯结论：<复用 / 扩展 meaningful variant / 本地组合 / 新建 shared owner>
- 为什么共享 owner 比本地组合更清晰：
- owner 与决策状态：<canonical / deprecated / experimental / exception / accidental / 项目等价状态>

如果没有重复需要或行为 owner，新建共享组件通常不是最佳答案。

## 2. 语义与边界

- semantic role：
- 什么时候使用：
- 什么时候不使用；替代方案：
- 这是 component 还是解决完整任务的 pattern：
- 内容边界、真实数据与 localization expansion：

## 3. Anatomy 与组合

- 必需与可选部分：
- 可组合区域：
- 顺序、对齐、密度和内容极值：
- 与父 pattern / surface 的责任边界：

## 4. Variants、尺寸与状态

只登记有真实消费者或可达行为的项目。

| Variant / size / state | 使用条件 | 行为与反馈 | 视觉语义 | 消费者 |
| --- | --- | --- | --- | --- |
| <default / selected / loading / error / ...> | | | | |

不要机械生成 `sm/md/lg` 或 hover/focus/loading/error 全套矩阵。按目标平台、
输入方式与可达风险覆盖实际状态。

## 5. Behavior 与 Accessibility

- 输入方式、快捷操作、手势替代与取消/恢复：
- focus / reading order / semantics / announcements：
- 目标平台的控件尺寸、间距、文本缩放与对比要求：
- Reduce Motion、Increase Contrast、RTL、appearance 等相关适配：
- 复杂或破坏性操作的防错与反馈：

使用平台和项目当前标准；不要把某一 Web/iOS 数值写成跨平台常量。

## 6. Token 与资产依赖

优先复用项目/平台语义。需要 token 时保持单向依赖：

```text
primitive/global -> semantic/alias -> component/control
```

| Purpose | Project-native semantic token / API | Component mapping | Exception reason |
| --- | --- | --- | --- |
| <primary action foreground> | | | |

组件 token 可以引用 semantic token；semantic token 不应反向依赖组件。固定品牌
资产、图表和平台专属值可作为有理由的例外。

## 7. Consumers、迁移与退役

- 代表性消费者：
- 新旧映射与迁移范围：
- deprecated owner 与保留例外：
- 回退方式：

## 8. 证据

| Dimension | Surface / state | Method | Result | Evidence | Limitations |
| --- | --- | --- | --- | --- | --- |
| visual | | | pass / partial / fail / not_observed | | |
| interaction | | | | | |
| accessibility | | | | | |

## 完成判断（按实际影响选择）

- [ ] 准入基于重复用户/行为需要，而非为了填满组件库
- [ ] 相近 owner、消费者和不使用边界清楚
- [ ] 只覆盖真实 variant、状态、平台和内容风险
- [ ] 语义 token/平台 API 优先，例外有明确作用
- [ ] 项目实际采用的构建、测试、预览或检查已运行；未采用项为 N/A
- [ ] 证据结果与限制如实记录，没有用截图代替交互或可访问性证明
