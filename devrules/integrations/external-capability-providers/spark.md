---
description: Source-pinned Spark operational-fit and scenario reference; candidate metadata is not runtime readiness.
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: none
document_role: capability_reference
scope: spark-gaussian-scene-production
---

# Spark：场景选择、直接使用与素材交接

只在 Spark、高斯场景、Three.js 空间展示或场景镜头需求命中时读取。本文件是使用参考，不是安装器、执行器、项目采用决定或第二套媒体/游戏流程。

## 1. 先判断价值，再判断系统是否需要改变

Spark 的直接价值是：将已有 Gaussian Splat 场景带入 Three.js 页面，组合空间外观、视角与交互；需要重复镜头时，也可成为受控出图工具的渲染部分。不是从单张图片自动生产完整游戏资产、碰撞网格、导航网格或成片的工具。

最强采用理由：项目已有合法场景和 Three.js，用户确实需要从不同视角理解空间，或需要反复调整同一场景的镜头。最强反对理由：普通图片/视频/现成 viewer 已经满足任务，三维反而增加加载、维护和操作成本。后者应结束该项目的采用，而不是据此否定 Spark 在其他场景的价值。

| 原生能力 | 输入 → 操作 → 输出 | 使用判断 | 本次系统判断 |
| --- | --- | --- | --- |
| 网页高斯显示与组合 | 既有场景、相机 → Three.js 渲染/交互 → 可探索画面 | `direct`，项目依赖优先 | 不增加公共 Host 能力或逐帧 Agent 调用 |
| 场景细节分级与分页 | 场景母版 → 固定版本 LoD 工具/分发 → 可加载场景集合 | `direct` 或窄 `adapt`，有测量需求才试 | 通用意图登记；无可执行 LoD offer |
| 固定镜头出图 | 本地场景、镜头和时轴 → 受控渲染/像素读取 → 图片或帧序列 | `sidecar-candidate`，需要小型 Adapter | 复用现有 `frontend.visual.procedural-asset@1` |
| 游戏环境外观 | 场景 + 项目代理几何 → 对齐并验证玩法 → 可玩环境 | 条件 `direct` | 不修改游戏协调器/执行白名单 |

来源接口可支持可行性判断；漂亮示例、Star、候选 JSON 和本 PR 的校验结果，都不是实际项目效果证明。核心无需改变与工具有生产价值可以同时成立。

## 2. 固定来源与当前状态

| 项目 | 当前事实 |
| --- | --- |
| 上游 | `sparkjsdev/spark`；包名 `@sparkjsdev/spark` |
| 本候选来源 | `v2.1.0` / `f22236f95fdd8078f0c12e3aab479523d401daf6` |
| 另一个研究对象 | main `722255799e26db7cc41c2649638b0aa5214624c6`，不是本候选的制品依据 |
| 许可 | 源码 MIT；素材、扫描内容、字体和输出传播权分别核对 |
| Provider | `provider:sparkjsdev.spark`，`health.status=unknown`，源码完整摘要与 npm 制品对应关系未验证 |
| 通用外挂 | `spark`，`state=candidate`；没有设备安装或启用声明 |
| 当前已实现 | 来源固定的描述性记录、场景指引、目录合同校验 |
| 当前未实现 | 安装、设备健康、项目采用、Adapter、真实渲染、LoD、成片或游戏验证 |

[正式标签](https://github.com/sparkjsdev/spark/tree/f22236f95fdd8078f0c12e3aab479523d401daf6)、[Release](https://github.com/sparkjsdev/spark/releases/tag/v2.1.0)、[package.json](https://github.com/sparkjsdev/spark/blob/f22236f95fdd8078f0c12e3aab479523d401daf6/package.json)、[LICENSE](https://github.com/sparkjsdev/spark/blob/f22236f95fdd8078f0c12e3aab479523d401daf6/LICENSE) 是来源复核入口。安装前按这些固定版本文件检查实际 API，不混用主分支文档。

该标签的 Three.js peer 范围为 `>=0.180.0`，不是任意未来组合已测试的保证。项目固定自己验证过的组合。Git 源安装可能触发 `prepare`/WASM 构建；先审阅实际安装脚本和制品映射，不把下载依赖误写成已经验证渲染。

通用目录的 `frontend.visual.gaussian-scene` 和 `media.asset.gaussian-lod` 只是可移植意图标签，不是已登记的 Host capability。当前 Provider 仅描述固定帧输出提案；不能借它路由网页 runtime、LoD、WebGPU、训练、物理或发布。Spark 库自身不附带此提案所需的受控 Adapter、输出清单和摘要。

## 3. 两条不同的使用路径

**项目依赖。** 先走项目既有设计、依赖选择、源码/制品审阅、构建和验收。采用后的正常页面渲染属于产品 runtime，不让每一帧经过 Agent 的调用审批。文字、导航、主操作、无障碍与用户流程仍归项目页面拥有者；GPU 场景不是整个 UI。

**素材工具。** 只有实际镜头生产需求才实现固定操作：明确输入场景、相机清单、时间区间、画幅、帧率和输出工作区。复用 [现有接入流程](../external-capability-protocol/ONBOARDING.md) 的 Provider、项目采用、DomainBinding、Adapter、设备和证据合同；不允许调用者传任意 shell、脚本、URL 或无界工作量。登记不增加原来没有的权限。

来源许可不清只暂停依赖该素材的使用/传播；缺 GPU 只暂停相应画面验证；普通本地开发沿用已有授权，不新增虚构角色签字。未知证据也不能被写成通过。

## 4. 六个场景工作流

### W1 · 网页空间展示或导览

**触发与负责方：** 用户要从多个视角理解空间；产品前端 owner 使用项目原有 UI/设计流程。已有 Three.js 和合法场景时优先考虑。

**输入与目标：** 场景母版、版本/摘要、默认视点、真实用户任务、目标浏览器和页面。输出一个可进入、观察、操作、重置和退出的完整页面路径，不是只有飞行相机的技术 demo。

**执行：** 先比较静态多图、视频和现成 viewer。三维确实改善任务才直接集成。加载与取消归组件拥有；保留语义文本/导航，按实际产品需要提供静态替代。不要让三维下载阻塞整页，不释放共享资源或结束其他进程。

**验证与退出：** 实测用户动作、默认角度、转动、近远变化、遮挡、失败恢复、重复进入/退出、资源释放和项目选定设备。记录可感知改善及加载/维护代价；无收益则保留更简单方案。通用候选不因此被删除。

### W2 · 同一场景生产图片和镜头素材

**触发与负责方：** 已有场景，需要反复调整镜头/画幅；项目媒体 owner，营销时衔接 AutoGrowth `creative-media`，不另建内容赛道。

**输入输出：** 固定场景、品牌/内容依据、镜头清单、输出规格 → 图片或帧序列及来源/运行/输出清单。成片剪辑、内容采用和发布仍由现有媒体流程负责。

**执行：** 首次采用小型非分页场景、固定制品、单一串行驱动。按实际版本核验时间控制 API；加载、更新、排序和分页的异步关系必须实际验证，不能假设一次 await 就代表画面就绪。像素缓冲需及时复制或消费；检查上下翻转、颜色和 alpha。任务资源预算决定界限；取消、超时和清理可诊断，不无限重试。

**验证与退出：** 检查确切帧数/区间、同设备重复输出、代表帧、变化连续性、失败清理、输入输出摘要和无额外网络请求。不同 GPU 不要求未经证明的字节一致。分页未验证就明确不支持，不伪造就绪接口。一次截图已足够时，不长期维护 Adapter。

**营销真实性：** 独立场景渲染是素材，不是产品功能已实现的证据。实际构建中的录制才能支持相应产品声明。复用 AutoGrowth 当前 `src/programmatic-video-production-readiness.js`、内容/品牌/审阅合同；默认零源码调整，不能表达时先给最小失败用例。

### W3 · 大场景 LoD 与真实分发

**触发与负责方：** W1/W2 的测量已发现加载或驻留成本问题；项目资产/分发 owner，而非新 CDN 平台。

**输入输出：** 已固定且可保留的场景母版 → 隔离工作区中固定工具转换 → LoD/RAD 输出集合、摘要、加载配方和观测。quick/quality 按所选版本实参核验，不猜命令。

**执行：** 先证明直接加载基线，再比较转换结果。测试实际部署文件关系；单文件 Range 路径核对正确范围响应，分块文件路径核对元数据与子文件。覆盖整文件回应、截断、404、越界、旧缓存混合等实际可能进入的状态；不得默认将私有场景发布到公共 CDN。

**验证与退出：** 同路径观察细节切换、近远画面、资源与加载改进。不以论文数字代替实测；没有收益或瑕疵变严重就回到母版直接加载/缩小范围。只处理当前分发链，不扩建存储控制面。

### W4 · Web 游戏：高斯外观与代理几何

**触发与负责方：** 现有游戏计划已经有场景工作包。由 jax-skills 的 `plan-game-production` / `develop-game` 和已有资产 owner 推进，不从研究自动创建游戏。

**输入输出：** 环境外观、坐标约定、角色/交互对象、碰撞/导航代理 → 对齐的可玩环境与动作到结果的证据。无需的属性按实际玩法标为不适用。

**执行与验证：** 高斯负责外观，普通几何负责所需物理/导航/交互。验证障碍、移动、镜头遮挡与一个真实玩家目标。射线选择不等于物理，splat 也不等于已导出的 GLB/Unity/Godot 原生资产。只有浏览场景不算游戏验收。

**替代与退出：** 常规网格、skybox 或预渲染背景能满足时优先简单方案。原生引擎目标没有已验证路径则不直接宣称支持。不得增加游戏 runner 白名单或新增 Spark 核心 Skill；未来核心 Skill 数量可按用户需求演进，并非永久限额。

### W5 · 目前没有可用场景资产

**触发与负责方：** 只有参考图片/构想或资产来源不清；交回项目资产选择 owner。

**执行：** 分开选择自有扫描、合法现成素材、既有生成/重建工具、普通网格、程序化物件或静态图片。Spark 是显示层，不自动承担训练与重建。制作计划、页面结构、候选资料仍可继续；不把缺素材升级为整个项目阻塞。

**产出与验收：** 得到一项明确资产获取/替代决定及其验收条件。只有权利/格式/尺度和代表视角质量满足后进入相应 W1–W4。拒绝为填满流水线而安装整套训练生态或付费上传私有素材。

### W6 · 升级、替换与退出

**触发与负责方：** 有可复现缺陷、上游必要修复或兼容/维护成本变化；项目依赖/外部能力 owner。

**执行：** 保存现有锁定来源和资产，比较同输入同路径的新旧结果。源码、npm/本地制品、Three.js、浏览器与 Adapter 版本各自固定；更新会使旧健康/采用/绑定证据失效，按其原 owner 复核，不能静默跟随 main。

**产出与验收：** 继续、回退、替换或退出的有据决定。用静态多图、SuperSplat viewer 或原有网格路径作为适配任务的候选替代，不强制预建所有后备实现。删除仅限项目确实拥有且无共享引用的资源；通用意图退出与已采用项目的退出不是同一操作。

## 5. 六份可嵌入原项目文档的模板

这些字段是工作示例，不是新 schema；只填适用字段，不机械创建六个文件，不把占位符当实测值。

| 模板 | 最小记录 |
| --- | --- |
| Scene brief | 项目/现有工作项；唯一用户目标；W 场景；直接依赖或素材工具；输入；最简单替代；收益假设；退出条件；负责方 |
| Asset input | 资产 ID；来源/权利依据；实际文件摘要与格式；坐标/尺度；母版保留位置的项目相对引用；分页依赖；使用限制；未知项 |
| Capture plan | 精确场景与依赖；相机清单；明确时间区间；有理数帧率；画幅/颜色/alpha；输出引用；单机资源预算；失败/取消；所选版本真实就绪条件 |
| Acceptance matrix | 声明；测试输入；执行环境；预期结果；实际结果 `pass/fail/not_run/not_applicable`；证据；不适用理由；失败影响；下一动作 |
| Source assessment | URL/固定提交；源码/制品映射与摘要；许可；原生输入输出；直接使用反正两例；替代；证据级别；来源使用决定；系统改动决定 |
| Local handoff | 原始需求/为何做；DEC/REQ；PR/精确 head；变更；真实已跑检查；未跑检查与命令；项目/资产绑定；阻塞的具体声明；不受影响工作；回退 |

验收必须覆盖：版本真实、合法资产、用户路径、连续运动、加载失败、资源清理；W2 另看时间/帧数/像素；W3 另看分发与收益；W4 另看玩家结果。数字预算沿用项目，不把单一设备数值变成全局硬门槛。

## 6. 下一位 Agent 的执行顺序

1. 先读 [本 PR 的需求与验证交接](../../delivery/changes/2026-09-06-spark-sidecar-candidate/report.md)，重新读取当前 PR/head 和原目录，处理真实冲突，不按历史 SHA 覆盖其他工作。
2. 完成该 PR 的本地源码验收；这只接受候选和参考，不要求先跑 Spark，不代表设备/产品采用。
3. 命中真实项目时填 Scene brief，选择一条 W1 或 W2 主线。没有项目/资产时留在登记已完成，别虚构产品试用。
4. 核验固定源码到实际制品映射、依赖与许可，按原项目权限完成准备。在具备目标环境时产生真实渲染证据；缺设备仅推迟相应声明。
5. 只有重复需求和可观察收益证明现有 owner 不足，才补最小 Adapter 或原流程条件说明。AutoGrowth、jax-skills 和小说创作核心无需因为这份登记而改变。

### 通用目录更新与设备私有记录

更新通用目录会改变 catalog digest；已有 device overlay 可能因此被原校验器判为 stale。本 PR 不读取或修改真实设备记录。当前 sidecar CLI 只有 plan/realize/inventory/audit，`realize` 会先校验旧 overlay，不能假设它可自动修复 stale digest。

本地 Agent 先保留原 overlay 与绑定的旧目录；按旧目录验证原记录，再比较每个已实现来源的 identity/ref/digest 及设备专用条目。只有所有绑定仍完全一致、无命名遮蔽，才可在既有设备状态维护权限下用原 seal/validate 函数生成并复核候选重绑定记录，原子替换前备份与二次比对。不得手改健康、启用状态，不得删除 overlay 伪装首次安装，也不能编造 `sidecar reconcile` 命令。存在来源变化则回到对应采用/设备 owner；只暂停受影响的外挂使用，其他开发继续。

## 7. 来源与职责入口

- [Spark 固定版 SplatMesh](https://github.com/sparkjsdev/spark/blob/f22236f95fdd8078f0c12e3aab479523d401daf6/src/SplatMesh.ts)：加载、LoD、raycast 与修改选项；接口证据不是本项目运行证据。
- [Spark 固定版 SparkRenderer](https://github.com/sparkjsdev/spark/blob/f22236f95fdd8078f0c12e3aab479523d401daf6/src/SparkRenderer.ts)：渲染、更新和像素路径；使用前读实际制品。
- [Spark 固定版 SplatPager](https://github.com/sparkjsdev/spark/blob/f22236f95fdd8078f0c12e3aab479523d401daf6/src/SplatPager.ts)：分页输入边界。
- [SuperSplat 官方文档](https://developer.playcanvas.com/user-manual/supersplat/)：独立编辑/观看交付的候选替代，使用前重新核验当前实现与许可。
- [来源实际价值合同](../external-capability-protocol/OPERATIONAL-FIT.md)、[接入合同](../external-capability-protocol/ONBOARDING.md)、[跨域协议](../external-capability-protocol/README.md)：已有治理 owner，本文件不替代它们。
- [通用外挂说明](../../docs/external-capability-sidecars.md)：共享意图与私有设备状态分离。
- [AutoGrowth 媒体就绪源码](https://github.com/biggameking/AutoGrowth/blob/26784fa42fdb8221f282a9c306e8c66445169bcd/src/programmatic-video-production-readiness.js)、[jax-skills 工具接入](https://github.com/biggameking/jax-skills/blob/edf5b9a600a0d8cfd3ef180e5dae73198daa3e72/skills/game/integrate-game-production-tools/SKILL.md)：本轮比较基线，执行时回到各仓当前 owner。
