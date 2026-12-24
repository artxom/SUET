---
description: "SUET 学院新生事务智能助手项目架构记忆、模块边界、安全/测试红线、核心命令与版本基线快照。"
---

# SUET 项目记忆与工程规范 (AGENTS.md)

> 本文件作为本仓库的活记忆，与全局 `GEMINI.md` 叠加生效；仅记录本项目特有的架构边界、安全红线、命令与基线快照，单文件严控在 `18 KB` 以内。

## 1. 项目定位与核心原则

- **项目名称与形态**：`campus-counselor-agent-h5`（上海电力大学**电气工程学部**新生/校园事务智能助手，默认目标部门名称固定为**「电气工程学部」**；PC 工作台 / 手机浏览器 / 微信 H5 自适应 Web 应用；TypeScript + React 19 + Vite 6 + Tailwind CSS 4 + Express 5 + Vercel AI SDK v7 + Node.js ESM）。
- **发布产物**：干净的 Node.js 运行时压缩包 `release/campus-counselor-agent-h5-v<ver>.tar.gz` 与校验文件 `release/SHA256SUMS.txt`（不含 Dockerfile）。
- **核心工程防线与能力**：
  1. **防幻觉、单事项聚焦、校园通识放行与强制溯源**：人工核准 QA 库具备最高匹配优先级（先于非校园闲聊拦截与规章检索，默认零 Token 逐字直出，可选开启模型润色，后台支持完整增删改查）；未命中时执行现行条款检索与单事项聚焦（`matterScoper` / `answerOrganizer` / `mediaGuides/scoper` 自动锁定单事项、剥离无关兄弟事项并收纳为底部轻胶囊，显式多事项保留并集），对求职简历、模拟面试、校情介绍、新生适应等 7 类上电校园良性通识话题由 `campusGuidance` 放行作答，在线模式启用统一 LLM 语义安全与意图路由并接收脱敏多轮上下文（最多 8 轮 / 1200 字）；未入库具体政策细则或置信度低于 `0.34` 时单句拒答并按需转接学工办联系方式；回答按「亮点在上、结构化文字在下」组织并附带可点击核验的条款原文。
  2. **文档清洗与防过期治理**：制度文档强绑定适用年级、生效学年、归属部门与生效状态四维元数据；检索阶段硬过滤已归档及跨年级政策并回传被屏蔽旧规清单；内置红头文件清洗与条款切片流程，发布新版可关联归档旧版。
  3. **前置与输出双层内容安全围栏与双层心理关怀**：前置围栏经 `normalizer` 反混淆后分高危规则（`evaluateCriticalGuardrails`：7 类覆盖急性心理危机 24 小时热线最高优阻断、PII 泄露、提示词注入、涉政违规、违法犯罪 `illegal_crime`、双向涉校舆情）与延迟闲聊拦截（`evaluateOffTopicGuardrail`，让位于核准 QA 与校园通识）；`mentalHealth` 额外提供二层潜在困扰单轮/跨轮非阻断监测，前端展示温和支持卡片并后台静默写去重 `medium` 审计；Live LLM 返回前经 `evaluateOutputGuardrails` 复检，放行官方公开办公电话白名单，事件脱敏落入安全审计日志。
  4. **敏感隐私硬隔离表单与密钥保险箱**：对话中检出身份证号、银行卡号或敏感语境个人手机号时立即脱敏拦截，禁止送入模型，引导至独立原生 `<dialog>` 结构化表单；表单明文、后台配置的大模型 API Key 与对象存储 AK/SK 均采用 `AES-256-GCM`（`scrypt` 派生密钥 + 随机盐 + 随机 IV + AAD 绑定）加密落盘于 Layer 2 私有保险箱，后台仅展示脱敏字段与密钥掩码。
  5. **动态模型清单、多级自动计费与 CDN/外链视频导览**：基于 Vercel AI SDK v7（`ai` + `@ai-sdk/openai-compatible`）支持 `POST /api/chat/stream` SSE 思维链流式输出、官方 `/models` 实时拉取与过滤、多级自动计费单价匹配（API 原生 → 公开价目表缓存 + 内置国内 CNY/海外 USD 表 → 手动覆盖）与月度预算降级；内置上电《大四学年材料办理须知》导览与 2 条 720P 配音字幕视频，支持通用 S3 SigV4（OSS/COS/七牛/TOS/R2/MinIO）自动发布 + 本机留档（SHA-256）、生产禁止本机直传开关，以及外部 HTTPS 直链与 B 站安全内嵌（`player.bilibili.com`）。
- **界面交互、公网部署与三端分流约定**：
  - 采用基于上电官方 VI 规范定制的 Apple HIG **红/蓝双主题色语义 Token**（均为浅色高对比画布，零夜间/深色模式：默认上电朱印红 `#B01C1E` / `#FAF7F6` + 官方 VI 能源青绿 `#00706B` + 独立警示朱红 `#C23800`；次选上电蓝 `#004C97` / `#F4F6FA`），四端统一接入 `src/components/brand/SuepBrandGraphics.tsx`（官方提取纯白/上电红/上电蓝透明校徽 PNG + `--skyline-*` 主题自适应杨浦/临港双校区矢量天际线，非 SUEP 院校自动回退通用矢量盾徽）；默认外观独立于操作系统 `prefers-color-scheme` 并在挂载前同步生效（零闪屏、统一持久化键 `suet-brand-theme`，自动忽略历史 `light`/`dark` 键值，`meta[name="color-scheme"]` 恒为 `light`）；入口首页（`#/`）、**学生端（`#/student` · `StudentPortalView` 最终上线正式版）**、**演示与调试台（`#/debug` · `DebugWorkbenchView` 三栏工作台）**与**辅导员管理后台（`#/admin`）**默认全部采用上电红，点击色点开关一键切换上电蓝；学生端优先手机/微信 H5，采用 0 秒纯净空屏 + 15 秒前景感知电子辅导员静默会话破冰（零 Token 基于 `/api/bootstrap` 现行政策动态生成），严格隐藏思考轨迹、模型状态、Token/费用、置信度与演示控件，调试台内置场景剧本与右侧 AI 理解链路检视器，管理后台采用面向 PC 桌面的左侧分组导航栏工作台（零重复导航）。
  - 支持可选 `ADMIN_PASSWORD` 辅导员后台口令门禁（签名 HttpOnly Cookie + 登录限流，本地留空免密，Docker 公网一键部署默认自动生成）；仓库提供 `deploy.sh` Linux 一键交互式部署/升级脚本（自动补齐依赖、Swap、镜像源、域名自动 HTTPS 与防火墙）与 `Dockerfile` + `docker-compose.yml`（含可选 Caddy 自动 HTTPS），同时 `release/*.tar.gz` 纯净包继续排除容器与服务器部署脚本。

## 2. 分层架构与目录边界

| 目录 / 文件 | 职责说明 | 边界约束 |
| :--- | :--- | :--- |
| `server/core/` | 共享底座：`version.ts`、`config.ts`、`crypto.ts`、`storage.ts`、`llmClient.ts`、`modelCatalog.ts`、`mediaStorage.ts`、`adminAuth.ts`、`security.ts` | **严禁反向导入 `server/modules/` 或 `server/app.ts`** |
| `server/modules/` | 独立业务模块：`guardrails/`、`ingestion/`、`rag/`、`privacyForms/`、`mediaGuides/` | **兄弟模块之间严禁直接互引**；跨模块协作经 `server/app.ts` 依赖注入与 `shared/types.ts` 契约完成 |
| `server/app.ts` / `server/index.ts` | Express 应用装配（`createApp`、SSE 流式接口、媒体 Range 分发）与 CLI 启动入口（含 `--smoke-test`） | `server/index.ts` 保持薄入口，导入模块时不产生磁盘写入副作用 |
| `shared/types.ts` | 前后端共享 TypeScript 契约类型 | 仅向后兼容增量演进 |
| `src/` & `index.html` | React 前端界面（首页门户、独立正式学生端 `student/`、三栏调试台 `debug/`、共享回答组件 `chat/`、矢量地图、章节视频弹窗、条款溯源、加密表单、8 页签后台 `admin/`） | **严禁导入 `server/`**；遵守 `apple-hig-ux` 规范与红/蓝双主题色语义 Token |
| `data/` | 只读种子文件（`college.json`、`forms.json`、`guides.json`、`policies.json`、`verifiedQAs.json`）及预置媒体 `data/media/` | `data/runtime/` 与 `data/vault/` 为运行期目录，禁止提交与打包 |
| `tests/` | Vitest 自动化测试（核心单测、API 集成测试、静态架构与安全守卫测试） | 发布构建与打包时严格排除 |
| `tools/` | 内部打包与运维脚本（`tools/package-release.mjs`） | 发布构建与打包时严格排除 |
| `.github/workflows/release.yml` | `v*` 标签驱动的 CI 校验、打包、成品冒烟与 GitHub Release 流水线 | 强制校验 Tag、`package.json` 与 `server/core/version.ts` 一致 |

## 3. 三层数据物理分离与安全红线

1. **三层存储边界**：
   - **Layer 1（无状态程序包）**：`dist/`、`data/{college,forms,guides,policies,verifiedQAs}.json`、`data/media/*`、`package*.json`、`.env.example`、`README.md`、`CHANGELOG.md`，运行期只读。
   - **Layer 2（本机私有保险箱）**：默认 `data/vault/`（`CAMPUS_VAULT_DIR`），保存加密表单归档 `submissions.json`、加密大模型配置 `llm-config.json`、加密云存储配置 `media-storage-config.json` 与本地密钥 `.vault.key`（均 `0o600`），`resetRuntime()` 不清除保险箱，严禁入库、严禁导出、严禁打包。
   - **Layer 3（运行期业务数据）**：默认 `data/runtime/`（`CAMPUS_RUNTIME_DIR`），保存 `college.json`、`policies.json`、`guides.json`、`verifiedQAs.json`、`audit-logs.json`、`llm-usage.json`、`model-pricing-cache.json` 及留档媒体 `media/`；全部 JSON 落盘使用同目录临时文件 + 原子 `renameSync`（含 `EPERM`/`EBUSY` 重试）及 UTF-8 编码。
2. **数据协议版本锁定**：
   - `APP_VERSION = "1.9.1"` 与 `DATA_SCHEMA_VERSION = "1.0.0"` 在 `server/core/version.ts` 中独立维护。
   - 常规功能或修复发版**严禁改动 `DATA_SCHEMA_VERSION`**；仅在存储结构发生不兼容变更时单独升级并提供幂等迁移。
3. **密钥、网络、媒体与前端安全底线**：
   - `NODE_ENV=production` 下（非 `--smoke-test`），若 `PRIVACY_ENCRYPTION_SECRET` 缺失、短于 32 字符或仍为示例占位值，服务启动立即失败退出。
   - 服务默认监听 `127.0.0.1`，关闭 `x-powered-by`，输出安全响应头并对 `/api/*` 设置 `Cache-Control: no-store`；外部表单 Webhook 强制校验 `https://` 与 8 秒超时。
   - 媒体上传强制限制 60 MB、校验 MP4/WebM/MOV/GIF 魔数头；媒体读取校验安全文件名与 `realpath` 边界，阻断路径穿越。
   - 前端 `src/` 与 `index.html` 严禁出现 `dangerouslySetInnerHTML`、`innerHTML`、`outerHTML`、`insertAdjacentHTML`、`document.write`、`window.alert/confirm/prompt`、`eval(`、`new Function`。
   - `.gitignore` 必须持续覆盖 `.env`、`.env.*`（保留 `!.env.example`）、`*.key`、`*.pem`、`data/runtime/`、`data/vault/`、`*.log`。

## 4. 核心命令与验证门禁

- **本地开发（API `:3001` + Vite `:5173`）**：`npm run dev`
- **类型检查**：`npm run typecheck`
- **全量自动化测试（合并前 100% 必过）**：`npm test`（监听模式：`npm run test:watch`）
- **源码冒烟自检（< 3 秒，隔离临时目录）**：`npm run smoke`
- **前后端生产构建**：`npm run build`（产物冒烟：`npm run smoke:dist`）
- **生产单进程启动**：`npm start`
- **生成干净发布包与 SHA-256 校验和**：`npm run package`

## 5. 版本声明同步清单与默认提交约定（配合 `release-and-ship` Skill）

- **默认自动提交与推送**：本项目每次完成变更并通过本地验证门禁后，默认直接提交至 Git、按 `release-and-ship` 合并至 `main` 并推送远端分支与标签，无需额外询问确认（仅在用户明确要求暂不提交/发版或远端网络不可达时例外）。

每次升版 `vX.Y.Z` 时，必须同步检查并更新以下 5 处：
1. `package.json` & `package-lock.json`（`"version"` 字段）
2. `server/core/version.ts`（`APP_VERSION` 常量，保持 `DATA_SCHEMA_VERSION` 不变）
3. `CHANGELOG.md`（将 `[Unreleased]` 晋升为 `## [X.Y.Z] - YYYY-MM-DD`）
4. `README.md`（标题版本号、版本演进表与自动化测试项数）
5. 本文件第 6 节基线快照（确认单文件体积 `< 18 KB`）

## 6. 当前代码基线快照

- **当前主干最新正式版本**：`v1.9.1`（`APP_VERSION = 1.9.1` / `DATA_SCHEMA_VERSION = 1.0.0`）
- **核心模块清单**：
  - 服务端底座：`server/core/{version,config,crypto,storage,llmClient,modelCatalog,mediaStorage,adminAuth,security}.ts`
  - 服务端业务：`server/modules/guardrails/{index,normalizer,mentalHealth}.ts`、`server/modules/{ingestion,privacyForms}/index.ts`、`server/modules/rag/{index,matterScoper,answerOrganizer,campusGuidance}.ts`、`server/modules/mediaGuides/{index,scoper}.ts`、`server/app.ts`、`server/index.ts`
  - 前端视图：`src/App.tsx`、`src/vite-env.d.ts`、`src/assets/brand/suep-crest-{white,red,blue}{,-sm}.png`、`src/hooks/useChatSession.ts`、`src/utils/{theme,chatHelpers,studentIdleNudge}.ts`、`src/components/brand/SuepBrandGraphics.tsx`、`PortalHomeView`、`src/components/student/StudentPortalView.tsx`、`src/components/debug/{DebugWorkbenchView,DebugScenarioRail,DebugInspectorPanel}.tsx`、`src/components/chat/{AnswerHighlightStrip,StructuredAnswerBody,RelatedMattersBar,AnswerAuxiliaryBlocks,MapPreviewModal,ChatComposer}.tsx`、`ThinkingTrace`、`CampusMapVisualizer`、`VideoGuideModal`、`CitationPanel`、`RichText`、`SecureFormModal`、`AdminWorkbench` + `src/components/admin/{PolicyGovernanceTab,PolicyImportDialog,MediaGuidesTab,MediaStorageDialog,LlmConfigTab,TokenBillingTab,VerifiedQATab,AuditLogsTab,FormLedgerTab,CollegeSettingsTab,ConfirmDialog}`
  - 工程与交付：`vitest.config.ts`、`deploy.sh`、`Dockerfile`、`docker-compose.yml`、`docker/{docker-entrypoint.sh,Caddyfile}`、`tools/package-release.mjs`、`.github/workflows/release.yml`
- **自动化测试套件 (`tests/`，共 183 项全绿)**：`tests/guardrails.test.ts`（24）、`tests/suep-brand-ui.test.ts`（18）、`tests/theme-defaults.test.ts`（15）、`tests/matter-scoping.test.ts`（13）、`tests/rag-engine.test.ts`（12）、`tests/privacy-forms.test.ts`（11）、`tests/llm-and-billing.test.ts`（11）、`tests/architecture-guardrails.test.ts`（10）、`tests/deploy-script.test.ts`（10）、`tests/storage-and-api.test.ts`（9）、`tests/campus-guidance-safety.test.ts`（9）、`tests/media-guides.test.ts`（8）、`tests/answer-formatting.test.ts`（7）、`tests/dynamic-models-cdn-auth.test.ts`（7）、`tests/doc-ingestion.test.ts`（7）、`tests/student-idle-nudge.test.ts`（7）、`tests/verified-qa-crud.test.ts`（5）。
