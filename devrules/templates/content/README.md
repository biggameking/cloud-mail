---
title: Content Artifact Template Library
description: Reusable content-delivery templates for documents whose structure and visual system should remain consistent across projects.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: user
side_effects: none
last_reviewed: 2026-07-26
---

# Content Artifact Template Library

本目录保存可跨项目复用的内容成品模板。模板只规定成品结构、版式令牌、选择优先级和
验收方法，不携带某篇作品的正文、作者身份、私有路径或设备专属配置。

## 当前模板

| Template ID | 文件 | 默认使用条件 | 不适用条件 |
| --- | --- | --- | --- |
| `short-story-docx-editorial` | `short-story-docx.md` | 用户要求把中文短篇小说、短篇网文或故事输出为 DOCX，且没有指定其他参考文档或版式。 | 仅输出 Markdown/TXT；用户提供了另一份 DOCX 作为版式权威；学术、合同、商务报告等非小说文档。 |

## 选择顺序

1. 用户明确指定的参考 DOCX、模板或排版要求优先。
2. 没有显式版式时，中文短篇小说 DOCX 默认使用
   `short-story-docx-editorial`。
3. 字体不可用时按模板中的回退栈替换，但不得改变版面层级、段落节奏和色彩角色。
4. 项目或任务可以局部覆盖模板；未被覆盖的令牌继续沿用。
5. Markdown、TXT 和发布平台粘贴稿不自动套用 DOCX 视觉模板。

## 维护边界

- 模板必须使用占位字段和通用示例，不得复制参考作品正文。
- 精确尺寸、字号、颜色和段落参数写入模板文件，避免依赖 Word 默认值。
- 新模板必须说明默认条件、覆盖顺序、不适用范围和验证方法。
- DOCX 成品必须渲染为逐页图像检查；文本抽取不能替代版面验证。
- 本库是 devrules 模板，不依赖 Codex Personal Template、插件或个人技能目录。
