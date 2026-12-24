# Changelog

All notable changes to `campus-counselor-agent-h5` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.9.1] - 2026-12-24

### Fixed

- **消除结构化回答中“步骤 5 / 步骤 6 / 要点 1”等机械占位标题与内容截断**：
  - `server/modules/rag/answerOrganizer.ts` 重构列表条目解析（`parseListItemToStep`、`parseStepsFromClauseText` 与 `extractStructuredAnswerFromLiveLlm`）：当列表项不含独立小标题时置 `title: ""` 并保留完整正文，不再合成“步骤 N”“要点 N”或 18 字截断重复标题；自动剥离模型自带的“步骤 N / 第一步”冗余前缀；冒号切分保护时刻（如 `23:30`）、URL（`https://`）、未闭合括号与行首连续加粗日期，避免误拆句子；缩进子条目与续行说明归并至父条目，列表后的收尾段落保留至 `extraMarkdown`，遇到多章节小标题、代码块、表格或穿插段落时完整保留原生 Markdown 结构不拍平重排。
  - `server/modules/rag/index.ts` 在线 `campus_guidance`（求职指导、模拟面试、情绪支持与校情介绍等）回复直接保留自然 Markdown 排版，不再强行套用“办理步骤”卡片，消除流式结束时的排版跳变与段落丢失；离线 `campusGuidance.ts` 7 类指引与非流程规章条目通过 `StructuredAnswer.stepsLabel` / `stepsUnit`（`shared/types.ts`）呈现贴合场景的区块标题（如「当下建议 · 3 条」「简历优化要点 · 3 条」「核心要点 · 3 条」）。
  - `src/components/chat/StructuredAnswerBody.tsx` 增加前端防占位渲染兜底，自动隐藏空标题及纯占位标题（如 `步骤 5`、`要点 1`），让无独立小标题的条目直接与圆形序号对齐呈现；`src/components/RichText.tsx` 补齐四级标题（`####`）、缩进二级列表与全角括号编号支持；`server/modules/mediaGuides/index.ts` 离线导览草稿移除冗余 `步骤 N：` 标题前缀。
- **回归测试扩充至 17 套 183 项**：
  - 新增 `tests/answer-formatting.test.ts`（7 项）并增强 `tests/matter-scoping.test.ts` 断言，覆盖在线 `campus_guidance` 情绪/求职回复、无标题列表项、嵌套子条目、时刻/URL 冒号保护、多章节原生保留、全量活跃种子条款扫描、前端 SSR 防占位渲染与离线导览草稿生成。

## [1.9.0] - 2026-12-24

### Added

- **校准 QA 完整增删改查（编辑与删除支持）**：
  - `server/core/storage.ts` 新增 `updateVerifiedQA` 与 `deleteVerifiedQA`（字段裁剪、变体去重、适用年级规范化与原子写盘），`server/app.ts` 新增受 `ADMIN_PASSWORD` 保护的 `PATCH /api/verified-qas/:id` 与 `DELETE /api/verified-qas/:id` 接口（含参数校验与 400/404 响应）。
  - `src/api/client.ts` 与 `src/components/admin/VerifiedQATab.tsx` 补齐编辑与删除操作：原生 `<dialog>` 复用于新增与编辑模式（支持问题、变体、答案、溯源元数据与适用年级标签编辑），删除接入非阻塞 `ConfirmDialog` 确认及选中项平滑回退。
- **双层内容安全围栏与双层心理关怀机制**：
  - 新增 `server/modules/guardrails/normalizer.ts`（Unicode NFKC、零宽字符清除、拆字干扰符归一与安全词繁简转换）与 `server/modules/guardrails/mentalHealth.ts`（一层急性危机高优阻断 + 二层潜在困扰单轮/多轮累积非阻断监测，区分常规校园行政词防误判）。
  - 扩展 `shared/types.ts`（`GuardrailCategory` 新增 `'illegal_crime'`、新增 `MentalHealthAlert`、`ChatResponseMode` 新增 `'campus_guidance'`）与 `server/modules/guardrails/index.ts`：补齐 7 类规则围栏，新增专用违法犯罪分类、双向涉校舆情、扩展涉政/注入检测及校园良性词白名单；在线模式下在 `server/modules/rag/index.ts` 升级统一语义安全与意图分类器。
  - 检出潜在心理困扰时后台静默记录去重 `medium` 级 `mental_health_care` 审计日志，并经 HTTP 与 SSE `meta`/`done` 透传 `mentalHealthAlert`；前端 `AnswerAuxiliaryBlocks` 展示低打扰校园心理支持卡片（含一键拨号），`AuditLogsTab` 区分「潜在心理关注（未阻断）」与「心理危机阻断」，`DebugInspectorPanel` 与 `DebugScenarioRail` 同步支持 7 类围栏标签与专项测试剧本。
- **上电校园广义成长与通识指引（`campus_guidance`）**：
  - 新增 `server/modules/rag/campusGuidance.ts` 并接入 `server/modules/rag/index.ts`，放行并响应求职简历指导、模拟面试（支持多轮连续追问）、面试技巧、新生入校适应、上海电力大学校情介绍、学业生活规划与情绪支持等 7 类校园良性话题，避免误按非校园闲聊拦截。
  - 保持制度防幻觉边界：涉及未入库的具体政策数值、截止时间或具体审批细则时仍触发 `refusal_no_evidence` 单句拒答并转接人工咨询，不编造条文。
- **自动化回归测试扩充至 16 套 176 项**：
  - 新增 `tests/verified-qa-crud.test.ts`（5 项）与 `tests/campus-guidance-safety.test.ts`（9 项），扩充 `tests/guardrails.test.ts`（至 24 项）与 `tests/suep-brand-ui.test.ts`（至 18 项），覆盖 QA 增删改查、初始化页降噪、7 类内容安全与双层心理关怀、校园通识放行及前端契约渲染。

### Changed

- **门户首页与学生端初始化页降噪**：
  - `PortalHomeView.tsx` 页脚移除常驻办公地点与工作时间，改为展示 `{collegeName} · {assistantName}`；`StudentPortalView.tsx` 移除 0 秒空屏欢迎胶囊中的办公地址锚点与底部输入区办公时段提示，仅在应急热线或无依据拒答等按需场景的回答辅助卡中呈现联系方式。
- **默认学院种子配置对齐**：
  - `data/college.json` 及对应测试与文档的默认院系名称统一更新为上海电力大学「电气工程学部」。

## [1.8.0] - 2026-12-24

### Added

- **基于上海电力大学官方 VI 规范的红/蓝双主题色体系（默认上电红，次选上电蓝）**：
  - 依据上电官方《视觉形象识别系统 / VI 设计规范》（校徽主色 `C26 M100 Y100 K0` / `#CC0000`、第二标准色能源青绿 `#00706B`、书法墨黑），在 `src/index.css` 新增 `:root, [data-theme="red"]` 默认浅色主题色板：主色校准为上电朱印红 `#B01C1E`（白底对比度 `6.93:1`，暖宣纸画布 `#FAF7F6`，暖墨字阶 `#1C1616` / `#4D3F3F` / `#6F6161`），信息色采用官方第二标准色能源青绿 `#00706B` / `#006863`，错误/危险态独立采用警示朱红 `#C23800`（与品牌红保持 `ΔE = 19.5` 视觉区分），全量 105 个 CSS 变量在红/蓝双主题间保持 1:1 对等覆盖。
  - 新增由官方校徽透明 Alpha 通道无损重着色的 `src/assets/brand/suep-crest-red.png`（`384×384`）与 `suep-crest-red-sm.png`（`128×128`），并更新 `index.html` 为 `48×48` 上电红圆形校徽内联 PNG 图标及 `#FAF7F6` 默认 `theme-color`。
- **双主题色与零暗色模式静态守卫测试（全量扩充至 14 套 150 项）**：
  - 升级 `tests/theme-defaults.test.ts`（15 项）与 `tests/suep-brand-ui.test.ts`（11 项），覆盖四端默认 `red`、忽略历史 `light`/`dark` 键值与系统深浅色偏好、`meta[name="color-scheme"]` 恒为 `light`、`src/index.css` 零 `[data-theme="dark"]`、四端零 `Sun`/`Moon` 与夜间文案、6 份红/蓝/白校徽资产完整性以及 `SuepBrandGraphics.tsx` 零硬编码天际线蓝/青色值守卫。

### Changed

- **移除夜间/深色模式并统一四端双主题色切换体验**：
  - `src/utils/theme.ts` 与 `src/App.tsx` 将 `ThemeMode` 迁移为 `'red' | 'blue'`，四端（`#/`、`#/student`、`#/debug`、`#/admin`）默认全部加载上电红，使用统一持久化键 `suet-brand-theme`（自动忽略历史 `suet-theme-mode*` 与 `light`/`dark` 值确保升级用户默认看到上电红），点击开关切换为保留原貌的上电蓝浅色主题（`#004C97` / `#F4F6FA`），`meta[name="color-scheme"]` 始终保持 `light`。
  - `PortalHomeView`、`StudentPortalView`、`DebugWorkbenchView` 与 `AdminWorkbench` 移除全部 `Sun`/`Moon` 图标、夜间/深色/浅色文案与 `theme === 'dark'` 分支，统一改为展示目标主题色的色点切换按钮（`切换上电蓝配色` / `切换上电红配色`），并将顶栏、天幕、校徽徽章、活跃按钮、卡片投影、后台侧栏与解锁页渐变全部接入 CSS 语义变量；`VideoGuideModal` 章节标记点调整为中性黄铜色。
  - `SuepBrandGraphics.tsx` 与 `src/index.css` 将双校区矢量天际线全部改为 `--skyline-*` CSS 变量自适应（红版香槟金光弧、蓝版青蓝光弧），将 `.suep-crest-{light,dark}-only` 重命名为 `.suep-crest-{red,blue}-only`，并同步更新红/蓝双主题 `@media print` 样式。

### Removed

- 删除 `src/index.css` 中全部 `[data-theme="dark"]` 暗色样式块及仅用于夜间模式的 `src/assets/brand/suep-crest-sky.png`、`src/assets/brand/suep-crest-sky-sm.png`。

## [1.7.0] - 2026-12-24

### Added

- **上海电力大学官方校徽提取与品牌视觉组件层**：
  - 从官方校徽原图无损抠图并生成 6 份透明索引 RGBA PNG 资产（`src/assets/brand/suep-crest-{white,blue,sky}{,-sm}.png`，含小尺寸光学加粗优化），同步新增 `src/vite-env.d.ts` 与 `index.html` 内联官方校徽 PNG 图标。
  - 新增 `src/components/brand/SuepBrandGraphics.tsx`，导出 `isSuepUniversity`、`SuepCrest`、`SuepMonogram` 与 `SuepCampusSkyline`（内置桌面/移动端/横幅三套纯矢量杨浦致远楼 + 临港图文信息中心 + BIPV 天际线，全部 `<defs>` ID 由 React `useId()` 生成防冲突）；当配置为其他院校时自动回退至通用矢量学术盾徽，不泄露 SUEP 校名或校徽资产。
- **品牌视觉与安全回归测试套件（`tests/suep-brand-ui.test.ts`，10 项）**：
  - 覆盖院校判定与非 SUEP 兜底渲染、6 份校徽 PNG 魔数头与 SSR 输出、多实例 SVG `useId()` 唯一性、零外链/零危险 DOM 接口、四端统一接入、官方 PNG Favicon 与缩放可访问性、浅/深 SUEP 蓝 Token 以及学生端 0 秒纯净空屏守卫；全量测试扩充至 14 套 147 项。

### Changed

- **四端界面统一升级为上电深蓝视觉体系（方案 B「致远电光 · 校园画卷版」）**：
  - 升级 `src/index.css` 与 `src/utils/theme.ts` 语义色板：浅色主色升级为上电蓝 `#004C97`（画布 `#F4F6FA`、点缀青 `#0E7C9E` / 黄铜 `#B4843E`），深色主色升级为 `#4DA3FF` / 实体按钮 `#0D5BB8`（深海蓝画布 `#080D16`、卡片 `#101726`），同步提供 `.suep-header-b`、`.suep-canopy-b`、`.suep-home-masthead-b`、`.suep-medallion-ring`、`.suep-composer-capsule`、`.suep-crest-{light,dark}-only` 与 `.font-suep-serif` 工具类。
  - **入口首页（`PortalHomeView.tsx`）**：升级为深蓝全幅校园画卷横幅（官方校徽 + 双校区天际线 + 校训与双校区标识）衔接三角色悬浮入口卡，主推学生端卡片强化顶部渐变边条与高对比主按钮。
  - **正式学生端（`StudentPortalView.tsx` & `ChatComposer.tsx`）**：升级深蓝顶栏并压缩移动端间距（390px 窄屏在展示「新对话」按钮时完整显示「上海电力大学」不截断）；0 秒纯净空屏新增双校区天际线天幕与跨界官方校徽欢迎卡（继续严格隐藏预设题卡、思考轨迹与模型遥测）；15 秒电子辅导员破冰气泡与提问输入框同步接入官方校徽头像、编序提示行与胶囊浮层样式。
  - **演示与调试台（`DebugWorkbenchView.tsx`）与辅导员后台（`AdminWorkbench.tsx`）**：统一接入深蓝顶栏、官方校徽徽章、衬线院校抬头及后台口令解锁页校徽卡片，保留全部 8 个管理页签、AI 理解链路检视器与默认主题策略。

## [1.6.1] - 2026-12-23

### Changed

- **学生端 0 秒纯净空屏改造**：
  - 移除 `StudentPortalView` 首屏 2×2 预设题卡与静态「办事视频导览」列表，打开 `#/student` 后默认呈现聚焦提问输入区的纯净空屏，同步精简首页门户学生端描述文案与 `src/index.css` 样式。
  - 保留单事项聚焦回答、视频章节跳转与条款原文核验机制，仍不暴露思考轨迹、模型遥测与调试控件。

### Added

- **15 秒前景感知「电子辅导员」静默会话破冰**：
  - 服务端 `GET /api/bootstrap`（`server/app.ts`）新增 `buildCohortSuggestedPrompts` 与 `BootstrapResponse.cohortSuggestedPrompts`（`shared/types.ts`），基于现行有效政策条款零 Token 动态提取按年级排序的 3 条高频单事项问法，自动过滤已归档政策与 `isGeneralContext` 通用条文。
  - 新增 `src/utils/studentIdleNudge.ts`（`STUDENT_IDLE_NUDGE_DELAY_MS = 15000`、`STUDENT_IDLE_TYPING_DURATION_MS = 380`、`buildCounselorOpener`）并接入 `StudentPortalView`：用户在空屏停留满 15 秒前景时长后，经 380ms 输入态过渡展示「电子辅导员」会话破冰气泡与 3 条可点击提问；输入任意字符立即取消推送，监听 `visibilitychange` 在切至后台标签页时自动暂停计时。
- **回归测试扩充至 137 项**：
  - 新增 `tests/student-idle-nudge.test.ts`（7 项），覆盖 15 秒/380ms 定时常量、分年级电子辅导员文案构造、系统术语禁词扫描、动态问法合并去重、空屏静态守卫、`buildCohortSuggestedPrompts` 已归档/通用条文过滤及 `/api/bootstrap` 与 `/api/chat` 端到端验证；全量测试增至 13 套 137 项。

## [1.6.0] - 2026-12-23

### Added

- **原子事项切分与单事项聚焦防发散引擎**：
  - 新增 `server/modules/rag/matterScoper.ts`、`server/modules/rag/answerOrganizer.ts` 与 `server/modules/mediaGuides/scoper.ts`，并在 `shared/types.ts` 扩展 `FocusTopic`、`AnswerHighlights`、`StructuredAnswer`、`RelatedMatterSuggestion`、`ScopingTrace` 等数据契约。
  - 单事项提问时自动锁定主事项并剥离同文档兄弟事项，将兄弟事项收敛为回复底部的「相关事项」轻胶囊，避免同文档无关流程混入；显式多事项提问（如同时询问成绩单与成绩排名）自动保留跨事项并集。
  - 升级 `data/policies.json` 与 `data/guides.json` 原子事项元数据及 `matterProfiles` 映射，`server/modules/ingestion/index.ts` 导入规章时同步自动提取 `matterId`、`matterTitle`、`isGeneralContext`、`quickFacts` 与 `exclusiveKeywords`。
- **「亮点在上、结构化文字在下」回答呈现组件库**：
  - 新增 `src/components/chat/{AnswerHighlightStrip,StructuredAnswerBody,RelatedMattersBar,AnswerAuxiliaryBlocks,MapPreviewModal,ChatComposer}`、`src/hooks/useChatSession.ts` 与 `src/utils/chatHelpers.ts`。
  - 回答顶部置顶聚焦视频卡、路线地图预览与关键事实速览条（办理地点、时段、线上入口、官方电话拨号/复制），下方分段输出核心结论、办理步骤、可勾选材料清单与默认折叠注意事项；流式输出期间平滑呈现自然语言正文，完成后切换为结构化排版。
- **视频章节精准定位与无覆盖剥离**：
  - 扩展 `VideoGuideModal` 与 `GuideMediaAsset`（`focusStartSec`、`focusEndSec`、`focusChapterLabel`），打开单事项聚焦视频时自动跳转至对应章节起止秒数并展示章节区间与重播本节入口（B 站内嵌同步附加 `t` 起始秒参数）；当命中事项无视频覆盖（`hasVideoCoverage === false`）时自动剥离无关视频。
- **演示与调试台 AI 理解链路检视器**：
  - 新增 `src/components/debug/{DebugWorkbenchView,DebugScenarioRail,DebugInspectorPanel}`，将 `#/debug` 重构为桌面三栏调试工作台：左侧提供「单事项精准聚焦 / 多事项与视听联动 / 版本与年级治理 / 安全防线」场景剧本，中间展示完整对话，右侧检视器实时呈现意图判定、锁定主事项、被剥离兄弟事项、亮点过滤统计、被屏蔽旧规、思考轨迹、置信度与 Token/费用遥测。
- **离线自动化测试扩充至 130 项**：
  - 新增 `tests/matter-scoping.test.ts`（13 项），并扩充 `tests/media-guides.test.ts`（8 项）与 `tests/doc-ingestion.test.ts`（7 项），覆盖单/多事项聚焦、兄弟事项剥离、导览不可变投影、SSE 阶段事件顺序与原子元数据提取；全量测试套件增至 12 套 130 项。

### Changed

- **三端前端视图物理解耦与界面降噪**：
  - 移除混合多模式的 `StudentChatView.tsx` 与全量堆叠的 `CampusGuideCard.tsx`，拆分为面向手机/微信 H5 的正式学生端 `src/components/student/StudentPortalView.tsx` 与桌面调试工作台 `src/components/debug/DebugWorkbenchView.tsx`，并精简首页 `PortalHomeView.tsx` 信息层级；学生端仅呈现聚焦单事项入口、置顶亮点、结构化步骤与原文核验，不暴露思考轨迹与调试遥测。
  - 更新 `src/components/admin/MediaGuidesTab.tsx` 与 `PolicyGovernanceTab.tsx`，展示原子事项映射与元数据标记。
- **SSE 流式管线与 Live LLM 聚焦约束**：
  - 更新 `server/modules/rag/index.ts`、`server/core/llmClient.ts`、`server/app.ts` 与 `ThinkingTrace.tsx`，在 `POST /api/chat/stream` 新增 `intent_scoping` 与 `answer_organize` 阶段事件；在线模型生成前注入单事项不发散约束，高置信单事项提问维持单次调用效率，核准 QA 保持最高优先级逐字直出。

### Fixed

- **步骤序号、地图标签与章节后缀显示缺陷**：
  - 修复分号分隔编号条款（如 `doc-leave-2026`）切分步骤时产生重复序号的问题；修复 `CampusMapVisualizer` 跨校区与动态标题宽度截断重叠；清理视频章节标题重复拼接时间区间后缀的问题。

## [1.5.0] - 2026-12-23

### Added

- **Linux 服务器一键交互式部署与运维脚本（`deploy.sh`）**：
  - 兼容 `./deploy.sh` 与 `sh deploy.sh`（POSIX 入口自动切换至 `bash`，Alpine root 下缺失 `bash` 自动补装），覆盖 `apt`、`dnf`、`yum`、`apk`、`pacman`、`zypper` 主流 Linux 发行版。
  - 提供 5 步交互式向导与非交互/演练模式（`--non-interactive`、`--dry-run`），支持国内镜像加速/海外直连切换、Docker Compose 与原生 Node.js + systemd 双运行模式、域名绑定 + 自动 HTTPS 证书（内置 Caddy / 宿主机 Caddy / 已有 Nginx 反代站点自动写入与 SELinux 放行）、IP+端口直连与 `127.0.0.1` 反代模式。
  - 主动检测并补齐服务器缺失环境：自动安装缺失的 `curl`/`git`/`openssl`/`tar`/`gzip`/`iproute2`、Docker Engine + Compose 插件、SHA-256 校验的 Node.js 22 LTS 二进制包及国内 Docker/npm 镜像加速源；内存 `< 2GB` 且 Swap `< 1GB` 时主动创建 2GB `/swapfile`；执行公网 IP 与域名 DNS 解析预检、80/443/应用端口冲突识别以及 `ufw`/`firewalld` 端口放行。
  - 安全配置持久化与 Day-2 运维闭环：无 `source` 安全读写 `.env`（权限 `0600`，变更前自动生成 `.env.bak.*` 备份，保留已有有效 `PRIVACY_ENCRYPTION_SECRET` 与自定义变量）；已部署主机再次运行自动进入运维菜单，支持 `./deploy.sh update`（拉取 GitHub 最新版无损重建重启并校验 `/api/health`）、`status`、`logs`、`restart`、`stop` 与只读体检 `doctor`。
- **部署脚本自动化测试套件**：新增 `tests/deploy-script.test.ts`（10 项），覆盖语法检查、POSIX `sh` 自切换、`doctor` 只读校验、域名/端口/URL 严格校验、`.env` 安全读写与 `dotenv` 双向兼容、Docker/原生/本地反代/Nginx 演练流程、管道交互问答及隐私密钥防误轮换；全量测试套件增至 11 套 113 项。

### Changed

- **容器构建镜像源与端口绑定增强**：更新 `Dockerfile` 与 `docker-compose.yml` 支持可选 `NPM_REGISTRY`、`NODE_IMAGE`、`CADDY_IMAGE` 镜像加速参数、`APP_BIND_PREFIX`（域名 HTTPS 模式下仅将应用端口绑定在 `127.0.0.1:`）及默认 `TZ=Asia/Shanghai` 时区；`tools/package-release.mjs` 同步将 `deploy.sh` 纳入干净 Node 运行时发布包排除列表。

## [1.4.0] - 2026-12-23

### Added

- **核准 QA 绝对最高优先级与多轮上下文感知语义路由**：
  - 将问答管线调整为「核心安全围栏 → 人工核准 QA 确定性匹配（优先于非校园闲聊拦截与规章检索）→ 现行年级条款检索 → 延迟闲聊判定与在线 LLM 语义路由 → 依据条文生成」；`matchVerifiedQA` 支持 NFKC 与标点规范化精确命中、语气词剥离、同义否定归一（如 `开不出/拿不到/无法提供/没找到` → `没有`）、双向字词二元组相似度与否定极性保护，避免误命中相近主题。
  - 在线大模型开启时新增容错语义路由（`runSemanticRouter`），覆盖自定义核准 QA 语义命中、闲聊/问候识别、校园问题改写召回与明确 `no_evidence` 拒答；命中核准 QA 且未开启润色时逐字直出原答案，不产生思考内容或额外模型调用。
  - `POST /api/chat` 与 `POST /api/chat/stream` 新增多轮 `history` 上下文解析（最多保留 8 轮、1200 字符上限并前置 PII 脱敏），结合上下文指代输出简洁自然的依据条款回复。
- **三端独立默认主题与零闪屏启动**：
  - 在 `src/utils/theme.ts` 与 `src/main.tsx` 中统一哈希路由解析并建立独立于操作系统 `prefers-color-scheme` 的默认主题规则：入口首页（`#/`）、学生端（`#/student`）与调试端（`#/debug`）默认浅色，辅导员管理后台（`#/admin`）默认深色；在 `createRoot` 渲染前同步应用主题，`index.html` 保持无内联脚本（CSP 合规）。
  - 将手动外观切换按界面拆分为 `suet-theme-mode:portal` 与 `suet-theme-mode:admin` 两个隔离持久化键，前后台切换互不覆盖。
- **离线自动化测试扩充至 103 项**：新增 `tests/theme-defaults.test.ts`（13 项），并扩充 `tests/guardrails.test.ts`、`tests/rag-engine.test.ts`、`tests/llm-and-billing.test.ts` 与 `tests/storage-and-api.test.ts`，全量覆盖 10 套 103 项测试。

### Changed

- **前置围栏拆分与干练单句拒答**：将 `server/modules/guardrails/index.ts` 拆分为 `evaluateCriticalGuardrails`（心理危机、PII、提示词注入、涉政违规、诱导评价校领导）与 `evaluateOffTopicGuardrail`（保持 `evaluateGuardrails` 向后兼容）；提示词注入、涉政、评价校领导、非校园闲聊及无依据拒答统一收敛为单句回复，保留 24 小时心理热线与加密表单引导；非危机闲聊/拒答去除冗余警告边框、空思考面板与无必要兜底卡（学工办兜底卡严格由 `counselorFallback.show` 控制）。
- **浅/深视觉 Token 与校准 QA 后台体验微调**：优化 `src/index.css` 浅色画布（`#f7f8fa`/`#ffffff`）与深色管理后台工作台（`#0b0d10`/`#16181d`/`#1f2229`）对比层次；`StudentChatView` 在无思考轨迹时省略 `<ThinkingTrace>`（调试端为核准 QA 标注 `核准 QA 直出`）；`VerifiedQATab` 与 `POST /api/verified-qas` 自动裁剪并去重相似问法，新增条目自动重置筛选并立即选中。

## [1.3.0] - 2026-12-23

### Added

- **官方 API 动态拉取模型清单**：新增 `POST /api/llm/models` 服务端代理（支持读取页面未保存配置或 Layer 2 保险箱密钥）并新增 OpenRouter 预设；前端 `LlmConfigTab` 升级为可搜索模型选择器，支持按对话/推理模型自动分类过滤（可切换显示全部），同时保留手动输入模型 ID 兜底（兼容火山方舟 `ep-xxx` 等自定义接入点）。
- **多级自动计费单价匹配与公开价目表缓存**：新增 `server/core/modelCatalog.ts`、`POST /api/llm/pricing/refresh` 与 `POST /api/llm/pricing/lookup`；按 `服务商 API 实时返回 → 在线公开价目表缓存 + 扩充内置国内 CNY / 海外 USD 价目表 → 手动覆盖` 三级自动填充单价并展示来源与更新时间。
- **对象存储 + CDN 自动发布、本机留档与外部/B 站视频引用**：
  - 新增零依赖 AWS SigV4 对象存储核心模块 `server/core/mediaStorage.ts` 及后台 `MediaStorageDialog`，兼容阿里云 OSS、腾讯云 COS、七牛云 Kodo、火山引擎 TOS、Cloudflare R2 与自定义 S3/MinIO；访问密钥（AK/SK）经 `AES-256-GCM` 加密落盘于 `data/vault/media-storage-config.json`（权限 `0o600`），同步支持 `.env` 预填与连通性测试。
  - 上传视频先在服务器落盘留档并记录 SHA-256 校验值；已配云存储时自动推送至对象存储并写入 CDN HTTPS 播放外链，未配云存储时标记为 `archived_pending` 且不对学生端播放；支持单条及批量将留档与 2 个内置演示视频推送至 CDN，并提供「禁止本机直传视频」生产带宽保护开关与管理员留档下载接口 `GET /api/media/archive/:filename`。
  - 新增 `POST /api/media/guides/:id/external` 支持直接绑定外部 HTTPS 视频直链（保留手机自动横屏全屏剧场）以及 B 站视频链接 / `BV` 号 / `b23.tv` 短链（自动转为 `https://player.bilibili.com/player.html` 安全内嵌播放并在移动端附带跳转原页入口）。
- **Docker Compose 一键公网部署与可选后台口令门禁**：
  - 新增 `Dockerfile`、`docker-compose.yml`、`.dockerignore`、`docker/docker-entrypoint.sh` 与可选 `--profile https` 的 `docker/Caddyfile`；镜像内置仓库已跟踪的 2 个演示视频与封面图，挂载 `campus_runtime` 与 `campus_vault` 持久化卷，首次启动自动生成高熵加密主密钥与强管理员口令。
  - 新增 `server/core/adminAuth.ts` 与 `GET /api/admin/auth/status`、`POST /api/admin/auth/login`、`POST /api/admin/auth/logout`；配置 `ADMIN_PASSWORD` 后对辅导员后台界面与管理接口启用签名 HttpOnly Cookie 鉴权（动态适配 HTTP 公网 IP 与 HTTPS 反代，含登录限流），学生端继续免登录访问，本地开发留空时保持免密。
- **离线自动化测试扩充至 83 项**：新增 `tests/dynamic-models-cdn-auth.test.ts`（7 项），覆盖模型拉取与分类过滤、多级计费匹配、SigV4 签名、Vault 密钥隔离、CDN 自动发布与批量迁移、B 站短链解析与 CSP 校验、后台口令门禁及 Docker 部署文件守卫。

### Changed

- **CSP 安全头精准放行外部视频与 B 站内嵌白名单**：更新 `server/core/security.ts` 的 `Content-Security-Policy`，将 `img-src` 与 `media-src` 扩展至允许 `https:` 外部加速源，`frame-src` 严格仅放行 `'self' https://player.bilibili.com`。
- **发布打包器排除容器编排文件**：更新 `tools/package-release.mjs` 显式禁止将 `Dockerfile`、`docker-compose.yml`、`.dockerignore` 与 `docker/` 打入干净 Node 运行时发布包 `release/*.tar.gz`。

## [1.2.0] - 2026-12-23

### Added

- **三端分流首页门户与哈希路由**：新增 `PortalHomeView`（`#/`）入口页并支持 `#/student`、`#/debug`、`#/admin` 哈希路由与会话隔离；通过三张入口卡与 Apple Inset Grouped 对照表清晰说明适用人群、优先终端与界面范围，高亮标注**学生端**为最终上线正式版。
- **人声配音与底部字幕校园导览视频**：重制两套预置 720P 导览视频（`suet-senior-transcript-ranking.mp4` 74 秒、`suet-student-id-certificate.mp4` 91 秒）与对应 PNG 封面，采用中文女声教师风格神经语音配音（`zh-CN-XiaoxiaoNeural`，48 kHz 立体声 AAC）、按句测时的平缓讲解节奏、Apple Keynote 浅色版式及底部无遮挡同步中文字幕，并同步更新 `data/guides.json` 分镜脚本与时长/字节元数据。
- **手机端自动横屏全屏视频播放**：升级 `VideoGuideModal` 与 `CampusGuideCard`，移动端点击视频预览即尝试原生全屏与 `screen.orientation.lock('landscape')`，在竖屏 iOS Safari / 微信 WebView 下自动进入 90° 旋转全屏横屏影院，适配刘海屏安全区、旋转坐标进度条拖动、实体横屏切换监听及 3 秒自动隐藏控件（避免遮挡底部字幕）。

### Changed

- **Apple HIG 视觉体系与浅/深双色 Token 重构**：重构 `src/index.css` 语义化颜色与材质（浅色 `#f5f5f7`/`#ffffff`/主色 `#1d4e89`，深色 `#000000`/`#1c1c1e`/`#2c2c2e`/主色 `#0a84ff` 与半透明细描边），移除过载的极光渐变、多色霓虹光晕与雷达闪烁环，地图组件与聊天卡片统一为克制的 Apple 风格排版。
- **正式学生端与导员/开发者调试端严格分流**：
  - **学生端（`mode="student"`）**：面向手机浏览器与微信 H5，顶栏仅保留首页返回、标题与主题切换；隐藏 `ThinkingTrace` 思考轨迹、Token、费用、延迟、模型标识、匹配置信度、被过滤旧规列表及演示填充入口，仅展示答复、办事导览、原文条款核验与加密表单。
  - **导员 / 开发者调试端（`mode="debug"`）**：完整保留实时思考轨迹、模型状态、Token 与预估费用、命中置信度、旧规过滤提示、年级对比及「演示模式」快捷入口。
- **辅导员管理后台桌面端侧栏工作台重构**：将 `AdminWorkbench` 及 `src/components/admin/` 全部 8 个业务页签重构为面向 PC 宽屏的 macOS Split-View 工作台（左侧 248px 分组导航栏 + 底部引擎状态与三端切换，移除重复顶部导航），并在制度治理、视频导览、模型接入、用量计费、校准 QA、安全审计与隐私台账中采用 Master-Detail 与 Inset Grouped 桌面排版。
- **媒体集成测试动态文件大小校验**：更新 `tests/media-guides.test.ts` 使用 `fs.statSync` 校验预置 MP4 字节数，避免后续更新导览视频时硬编码体积漂移。

## [1.1.0] - 2026-12-23

### Added

- **上海电力大学实景案例与 720P 预置导览视频**：新增电子与信息工程学院配置及《大四学年材料办理须知》（`上电学工须知〔2026〕01号`），配套 3 套结构化办事导览（`data/guides.json`）与 2 条预置 720P 高清导览 MP4 及 PNG 封面（`data/media/`）。
- **交互式校区地图、材料盘点卡与高清视频弹窗**：前端新增 `CampusMapVisualizer`（杨浦校区楼栋节点与楼层切换）、`CampusGuideCard`（可勾选材料准备清单、流程步骤与注意事项）及原生 `<dialog>` 播放弹窗 `VideoGuideModal`。
- **Vercel AI SDK v7 流式深度思考与多厂商后台接入**：基于 `ai` 与 `@ai-sdk/openai-compatible` 重构 `server/core/llmClient.ts`，新增 `POST /api/chat/stream` SSE 流式接口与前端 `ThinkingTrace` 思考轨迹面板（同时兼容原生 `reasoning_content` 与 `<think>` 标签提取）；辅导员后台新增 `LlmConfigTab`，支持 DeepSeek、通义千问、火山方舟、硅基流动、Moonshot、OpenAI、Gemini 及自定义端点热配置、核准 QA 润色开关与 `POST /api/llm/test` 连通性测试。
- **Token 与费用计费统计看板**：辅导员后台新增 `TokenBillingTab` 与 `GET /api/llm/usage`、`POST /api/llm/usage/reset` 接口，实时落账于 `data/runtime/llm-usage.json`，统计输入/输出/思考/缓存命中 Token、CNY/USD 估算费用、校准 QA 直答省流、14 天趋势与按模型分布，支持设置月度预算上限并在超限时自动降级为离线检索。
- **校园媒体导览模块与 AI 分镜生成**：新增独立业务模块 `server/modules/mediaGuides/index.ts` 与辅导员后台 `MediaGuidesTab`，支持 `/api/guides` CRUD、`POST /api/media/upload` 本地视频/图片上传与 `GET /api/media/:filename` HTTP `Range` 206 流式分发，并提供 `POST /api/guides/generate` 基于制度文本生成导览与分镜脚本（经 Zod 校验，离线或异常时自动降级）。
- **离线自动化测试扩充至 76 项**：新增 `tests/llm-and-billing.test.ts`（10 项）与 `tests/media-guides.test.ts`（6 项），全量测试套件增至 8 套 76 项。

### Changed

- **官方公开联系电话白名单校验与系统提示词优化**：安全围栏与 RAG 提示词明确放行学院配置及现行制度原文中公示的办公座机与经办老师工作手机号（如致远楼 908 文文老师公开工作电话），避免被误拦截或被推理模型主动省略，同时继续拦截私人号码与身份证号。
- **发布打包白名单扩展**：`tools/package-release.mjs` 支持将只读种子 `data/guides.json` 与 `data/media/` 合法媒体资产打入运行时发布包，并继续阻断 `data/runtime/`、`data/vault/`、`.env`、`tests/` 与 `src/`。
- **移动端排版与后台对比度优化**：精简 375px 手机 H5 输入框占位符防止折行截断，修复矢量地图节点与楼栋标注重叠，优化后台视频占位区对比度与封面角标布局。

### Security

- **大模型 API Key 保险箱加密落盘**：后台配置的大模型密钥使用 `AES-256-GCM`（`scrypt` 派生密钥）加密保存于 Layer 2 私有保险箱 `data/vault/llm-config.json`（文件权限 `0o600`），调用运行期重置不会清除密钥，接口与前端 DOM 仅展示脱敏掩码。
- **媒体上传魔数校验与路径穿越防护**：本地上传强制限制 60 MB 上限并对 MP4/WebM/MOV/GIF 校验文件魔数头，拒绝伪造扩展名与空文件；媒体分发接口校验安全文件名与 `realpath` 边界，阻断路径穿越访问。

## [1.0.0] - 2026-12-22

### Added

- **分层服务端底座与业务模块解耦**：将后端拆分为共享核心层 `server/core/{version,config,crypto,storage,llmClient,security}.ts` 与独立业务模块 `server/modules/{guardrails,ingestion,rag,privacyForms}/index.ts`，通过 `server/app.ts`（`createApp`）统一装配注入。
- **独立版本常量与极速冒烟入口**：引入 `APP_VERSION = 1.0.0` 与独立锁定的 `DATA_SCHEMA_VERSION = 1.0.0`；`server/index.ts --smoke-test` 在隔离临时目录中校验种子数据、健康接口、离线 RAG 过期间隔过滤、安全围栏与构建产物。
- **三层存储与原子落盘**：分离只读种子（`data/*.json`）、私有加密保险箱（`data/vault/`，存放加密表单归档与 `.vault.key`）和运行期业务数据（`data/runtime/`）；全部 JSON 写入采用同目录临时文件与原子替换重试机制。
- **浅/深双色主题与独立「演示模式」**：新增语义化 CSS 设计 Token、顶栏主题切换与独立「演示模式」开关；默认打开为无冗余提示的简洁界面，开启演示模式后呈现四项工程防线场景卡片、年级对比与示例填充入口。
- **原生 `<dialog>` 表单、回执与三步制度导入向导**：加密隐私表单、安全确认框及三步制度清洗导入弹窗全部迁移至原生 HTML `<dialog>`；表单提交完成后输出清晰分组回执单并支持高对比度打印。
- **模块化辅导员工作台**：拆分后台为 `PolicyGovernanceTab`、`PolicyImportDialog`、`VerifiedQATab`、`AuditLogsTab`、`FormLedgerTab`、`CollegeSettingsTab` 与 `ConfirmDialog`。
- **自动化测试与发布流水线**：接入 Vitest 测试套件（核心单测、API 集成测试及静态架构/安全/规范守卫）、干净运行时打包脚本 `tools/package-release.mjs`（生成 `.tar.gz` 与 `SHA256SUMS.txt`）以及 `v*` 标签驱动的 `.github/workflows/release.yml`。

### Changed

- **双层安全围栏与 Live LLM 复检**：统一 Unicode NFKC 与去空白规范化拦截，修复正则有状态匹配问题，增加 `evaluateOutputGuardrails` 输出复检及调用在线模型前的二次 PII 脱敏。
- **精简界面与技术文档文案**：移除重复导航、过长免责横幅及重复的旧规提示区块，全面采用平实准确的工程文案并修复中文输入法组合态误触发提交问题。
- **默认监听与安全响应头**：服务端默认绑定 `127.0.0.1`（支持通过 `HOST` 覆盖），关闭 `x-powered-by`，补充 CSP、`nosniff`、`SAMEORIGIN`、`Referrer-Policy`、`/api/*` 禁缓存头及脱敏错误处理。

### Fixed

- **请假表单日期校验缺陷**：严格校验 `YYYY-MM-DD` 格式与有效日期范围，修复非法日期导致请假天数计算出现 `NaN 天` 的问题。
- **移动端缩放与可访问性**：移除 `index.html` viewport 中禁止用户缩放的限制属性，保留移动端输入框 16px 防自动放大与微信 H5 视口适配。

### Security

- **AES-256-GCM 密钥派生与防篡改增强**：表单加密升级为 `scrypt` 派生密钥 + 随机 16 字节盐 + 随机 12 字节 IV + AAD 绑定（`v2` 信封格式并向后兼容 `v1` 解密）；`NODE_ENV=production` 下强制拒绝缺失、过短或占位示例加密密钥。
- **输入边界与防原型污染**：限制表单载荷为普通对象并拒绝 `__proto__`/`constructor`/`prototype` 键；外部 Webhook 地址强制校验 `https://` 并设置 8 秒超时熔断。
- **仓库与发布包隔离**：加固 `.gitignore` 规则并在 `tools/package-release.mjs` 中对归档内容执行自检，阻断测试目录、源码、私钥、`.env` 与运行期数据进入交付压缩包。
