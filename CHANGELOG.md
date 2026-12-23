# Changelog

All notable changes to `campus-counselor-agent-h5` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
