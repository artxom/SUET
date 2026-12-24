# 学院新生事务智能助手（`campus-counselor-agent-h5` v1.9.1）

面向高校辅导员与学院微信公众号挂载场景的校园事务问答、流程导览与表单办理 Web 应用，适配 **PC 端工作台**、**主流手机浏览器**与**微信内置 H5**。服务端默认零配置运行离线现行条款检索，也可通过环境变量或辅导员后台热配置接入多厂商 OpenAI 兼容大模型（支持流式深度思考与 Token 计费统计）。

---

## 核心工程防线

1. **条款溯源、单事项聚焦、校园通识放行与低置信拒答**
   - 人工校准高频 QA 库具备最高匹配优先级（先于非校园闲聊拦截与规章检索，默认零 Token 逐字直出，可选开启模型润色），辅导员后台支持完整新增、编辑、启停与删除操作；未命中时进入现行规章条款检索，并在开启在线模型时支持多轮上下文与统一语义路由。
   - 内置原子事项切分与单事项聚焦引擎（`matterScoper` / `answerOrganizer` / `mediaGuides/scoper`）：单事项提问自动锁定主事项、剥离同文档无关兄弟事项并将兄弟事项收纳为底部「相关事项」轻胶囊，显式多事项提问自动保留并集。
   - 内置 `campusGuidance` 上电校园通识指引：对求职简历、模拟面试（支持多轮追问）、面试技巧、新生适应、校情介绍、学业规划与情绪支持等 7 类校园良性话题直接作答；涉及未入库具体政策数字、截止时间或审批细则及低置信（`< 0.34`）场景时仍严格拒答，并按需提供学工办人工联系方式。
   - 回答按「亮点在上、结构化文字在下」组织，附带可点击核验的条款原文面板与来源元数据。
2. **制度清洗与跨年级防过期治理**
   - 规章文档强绑定 `适用年级 / 生效学年 / 归属部门 / 生效状态` 四维元数据。
   - 检索层硬过滤已归档及跨年级政策，并在界面回传被自动屏蔽的旧版文件名称。
   - 辅导员后台内置三步制度导入向导：清洗 PDF 页码、页眉分割线与异常断行，按 `第X条` / 章节编号切分条款，发布新版时可选择将对应旧版标记为归档。
3. **前置与输出双层内容安全围栏与双层心理关怀**
   - 对话进入检索或模型前先经过 `normalizer` 反混淆规范化（NFKC、零宽字符清除、拆字干扰符清理与繁简归一）及 7 类规则围栏，识别并拦截提示词注入、涉政违规、违法犯罪（`illegal_crime`）、涉校舆情攻击与纯非校园闲聊；在线模式同步叠加统一 LLM 语义安全分类。
   - 心理关怀采用双层机制（`mentalHealth`）：一层急性心理危机最高优先级阻断并转接 24 小时校园心理热线；二层潜在心理困扰（单轮或多轮累积信号）不阻断正常对话，在前端追加低打扰校园心理支持卡片并在后台静默写入去重 `medium` 级安全审计记录。
   - 启用外部在线模型时，模型响应返回前再次执行 `evaluateOutputGuardrails` 复检，不合规输出回退至离线现行条款合成；同时对学院配置与现行制度原文中公示的官方办公/经办工作电话实行白名单放行，避免误拦截。
   - 全部拦截与关注事件自动脱敏后写入辅导员后台「安全审计」列表，清晰区分「危机阻断」与「后台关注 · 未阻断」。
4. **敏感隐私硬隔离与加密表单**
   - 对话中出现身份证号、银行卡号或敏感语境个人手机号时，服务端在模型调用前立即脱敏拦截，并引导至原生 `<dialog>` 结构化表单办理。
   - 表单明文通过独立接口提交，服务端采用 `AES-256-GCM`（`scrypt` 密钥派生 + 随机盐 + 随机 IV + AAD 绑定）写入本机私有保险箱目录，原始隐私数据不进入模型上下文。
   - 提交后生成带加密摘要与审批流向提示的可打印回执单，辅导员后台台账默认仅展示脱敏字段，并预留外部 HTTPS Webhook 推送能力。

---

## 深度思考、动态模型计费与校园视频 CDN 导览（v1.1.0 – v1.3.0）

- **流式深度思考、官方模型拉取与多级自动计费（Vercel AI SDK v7）**：
  - 基于 `ai` 与 `@ai-sdk/openai-compatible` 提供 `POST /api/chat/stream` SSE 流式回答，前端 `ThinkingTrace` 实时呈现检索核验与深度思考轨迹（兼容原生 `reasoning_content` 与 `<think>` 标签提取）。
  - 辅导员后台「模型接入」内置 DeepSeek、阿里云百炼（通义千问）、火山方舟（豆包）、硅基流动、Moonshot Kimi、OpenAI、Google Gemini、OpenRouter 及自定义端点预设；支持通过 `POST /api/llm/models` 从官方 API 实时拉取模型清单（可搜索下拉、默认过滤非对话模型、保留手动输入兜底），并按 `API 原生返回 → 在线公开价目表缓存 + 内置国内 CNY / 海外 USD 价目表 → 手动覆盖` 自动填充单价与来源标记。
  - 后台保存的 API Key 与对象存储 AK/SK 均经 `AES-256-GCM` 加密落盘于 `data/vault/`（权限 `0o600`），接口与页面仅回传脱敏掩码，运行期数据重置不会误删密钥。
- **Token 用量与费用计费看板**：
  - 辅导员后台「用量计费」实时聚合输入、输出、缓存命中与深度思考 Token，按 CNY/USD 核算费用，展示校准 QA 直答省流、14 天趋势、按模型分布与最近调用流水，支持月度预算上限与超限自动降级。
- **实景校园矢量地图与 CDN / 外链视频导览**：
  - 内置上海电力大学电气工程学部配置、《大四学年材料办理须知》（`上电学工须知〔2026〕01号`）、3 套结构化办事导览与 2 条预置 720P 导览 MP4（中文女声教师风格 AI 配音 + 同步底部中文字幕，已纳入 Git 仓库）。
  - 辅导员后台「视频导览 → 视频源 / CDN」内置零依赖通用 S3 SigV4 上传客户端（兼容阿里云 OSS / 腾讯云 COS / 七牛云 Kodo / 火山引擎 TOS / Cloudflare R2 / MinIO）：上传视频先在服务器落盘留档（含 SHA-256），配置云存储后自动推送至对象存储并绑定 CDN HTTPS 播放外链，未配云存储时仅留档不对学生直传；支持将留档与 2 个内置演示视频批量推送至 CDN，并提供「禁止本机直传视频」生产开关阻断 `/api/media/*.mp4|webm|mov` 外发。
  - 同时支持手工绑定外部 HTTPS 视频直链（保留手机自动横屏全屏剧场）以及 B 站视频链接 / `BV` 号 / `b23.tv` 短链（自动转为白名单 `https://player.bilibili.com/player.html` 安全内嵌，移动端附带原页打开入口）。

---

## 三端分流门户、亮点置顶与 Apple HIG 界面设计（v1.2.0 – v1.9.1）

应用默认打开 **入口首页（`#/`）**，按角色与终端物理解耦为三个独立视图，整体采用面向上海电力大学官方 VI 规范定制的 Apple HIG **红/蓝双主题色语义 Token**（全部采用浅色高对比画布，无夜间/深色模式）：默认呈现**上电红配色**（官方朱印红 `#B01C1E` / 暖宣纸画布 `#FAF7F6` / 官方第二标准色能源青绿 `#00706B` / 独立警示朱红 `#C23800`），点击顶栏或侧栏色点开关可一键切换至**上电蓝配色**（`#004C97` / `#F4F6FA`）；在首页、学生端、调试台与管理后台统一接入提取自官方原图的纯白/上电红/上电蓝校徽 PNG 资产与主题自适应杨浦/临港双校区纯矢量天际线（切换为其他院校名称时自动回退至通用矢量学术徽标）；四端默认统一为上电红，独立于操作系统深浅色偏好且零闪屏加载，由统一持久化键 `suet-brand-theme` 跨端同步：

1. **学生端（`#/student` · 最终上线正式版）**：由独立的 `StudentPortalView` 实现，优先适配手机浏览器与微信 H5；首次进入呈现 0 秒纯净空屏，前景静默停留 15 秒后基于 `/api/bootstrap` 现行政策零 Token 动态生成「电子辅导员」会话破冰气泡与 3 条年级高频问法（打字即取消、切页暂停计时）；回答正文采用「亮点在上（精剪章节视频、路线地图预览与关键事实速览条）、结构化文字在下（核心结论、办理步骤、可勾选材料清单与折叠注意事项）」与底部「相关事项」轻胶囊，支持视频打开自动跳转章节区间并过滤无覆盖视频，不暴露思考轨迹、模型状态、Token、费用、置信度或演示控件。
2. **演示与调试台（`#/debug`）**：由独立的桌面三栏工作台 `DebugWorkbenchView` 实现，面向辅导员校对知识库与开发者联调；左侧内置单事项聚焦、多事项联动、版本治理与安全防线场景剧本，右侧「AI 理解链路检视器」实时呈现意图判定、主事项锁定与兄弟事项剥离、亮点裁剪统计、被过滤旧规、思考轨迹、置信度与 Token/费用遥测。
3. **辅导员管理后台（`#/admin` · 电脑端工作台）**：面向 PC 宽屏采用左侧分组导航栏 + 右侧宽屏工作区布局，覆盖制度版本清洗（含原子事项元数据自动提取）、视频导览与章节映射、校准 QA、模型接入、用量计费、安全审计、隐私台账与学院设置，避免重复导航。

- **公网后台口令保护**：配置环境变量 `ADMIN_PASSWORD`（或通过 Docker Compose 默认首次启动自动生成）即可为 `#/admin` 及管理接口启用签名 HttpOnly Cookie 门禁（含登录限流），学生端继续保持免登录访问；本地开发留空时默认免密。

---

## 目录结构速览

```text
.
├── server/
│   ├── core/                 # 共享底座：version、config、crypto、storage、llmClient、modelCatalog、mediaStorage、adminAuth、security
│   ├── modules/              # 独立业务模块：guardrails（含 normalizer/mentalHealth）、ingestion、rag（含 matterScoper/answerOrganizer/campusGuidance）、privacyForms、mediaGuides（含 scoper）
│   ├── app.ts                # Express 5 应用装配、SSE 流式对话、CDN 推送与路由定义（createApp）
│   └── index.ts              # 启动入口与 --smoke-test 冒烟自检
├── shared/
│   └── types.ts              # 前后端共享 TypeScript 数据契约（含单事项聚焦与结构化回答契约）
├── src/
│   ├── assets/brand/         # 提取自官方原图的 6 份无损透明校徽 PNG 资产（纯白/上电红/上电蓝及小尺寸光学加粗版）
│   ├── components/           # PortalHomeView、CampusMapVisualizer、VideoGuideModal、CitationPanel、RichText、SecureFormModal、ThinkingTrace、AdminWorkbench
│   │   ├── brand/            # SuepBrandGraphics（官方校徽、通用院校矢量兜底与双校区矢量天际线）
│   │   ├── student/          # 正式学生端视图（StudentPortalView）
│   │   ├── debug/            # 桌面三栏演示与调试台（DebugWorkbenchView、DebugScenarioRail、DebugInspectorPanel）
│   │   ├── chat/             # 共享回答组件（AnswerHighlightStrip、StructuredAnswerBody、RelatedMattersBar、AnswerAuxiliaryBlocks、MapPreviewModal、ChatComposer）
│   │   └── admin/            # 制度版本、视频导览、视频源 CDN 弹窗、模型接入、用量计费、校准 QA、安全审计、隐私台账、学院设置与确认弹窗
│   ├── hooks/                # useChatSession 对话状态与 SSE 流式消费 Hook
│   ├── api/client.ts         # 前端 API 与 SSE 流式客户端封装
│   ├── utils/                # theme.ts（三端哈希路由与红/蓝双主题色管理）、chatHelpers.ts（回答与章节时间格式化）、studentIdleNudge.ts（学生端 15 秒静默破冰）
│   ├── App.tsx & index.css   # 三端哈希路由壳层、Apple HIG 红/蓝双主题色语义 Token 与打印样式
├── data/
│   ├── *.json                # Layer 1 只读种子（college、forms、guides、policies、verifiedQAs）
│   ├── media/                # Layer 1 预置 720P 高清导览视频与封面资产（已纳入 Git，克隆即带）
│   ├── runtime/              # Layer 3 运行期业务数据、用量流水、价目表缓存与留档媒体（已 gitignore，不打包）
│   └── vault/                # Layer 2 私有加密保险箱：submissions.json、llm-config.json、media-storage-config.json 与 .vault.key
├── docker/                   # Docker 启动脚本与可选 Caddy 自动 HTTPS 反向代理配置
├── deploy.sh                 # Linux 一键交互式部署与运维脚本（补齐依赖、域名/HTTPS、升级与体检）
├── Dockerfile & docker-compose.yml # 容器编排文件（支持镜像加速参数与自动 HTTPS）
├── tests/                    # Vitest 核心单测、API 集成测试与静态架构/安全守卫测试（17 套 183 项）
├── tools/
│   └── package-release.mjs   # 干净运行时打包脚本与归档自检
├── .github/workflows/
│   └── release.yml           # v* 标签驱动的版本核对、构建、成品冒烟与 Release 流水线
├── AGENTS.md                 # 项目架构活记忆与工程规范
└── CHANGELOG.md              # Keep a Changelog 版本变更记录
```

---

## Linux 服务器一键交互式部署（`deploy.sh`）

在全新的 Linux 服务器（Ubuntu / Debian / CentOS / Rocky / Alma / 阿里云 Linux / TencentOS / Alpine 等）上，克隆仓库后直接执行 `./deploy.sh`（或 `sh deploy.sh`），按 5 轮交互问答即可完成部署：

```bash
# 1. 从 GitHub 克隆项目（自带 data/media/ 两个演示视频与封面）
git clone https://github.com/artxom/SUET.git suet-assistant
cd suet-assistant

# 2. 启动一键部署向导（自动检测并补齐 Docker / Node.js 22 / Caddy / Swap / 防火墙，支持绑定域名自动 HTTPS）
./deploy.sh
```

脚本按需主动解决新服务器常见缺失项并输出完整访问地址与后台口令回执：
- **网络与镜像加速**：可选国内镜像源（自动配置国内 Docker 镜像源与 `npmmirror`）或海外官方源；
- **双运行模式**：优先支持 Docker Compose（缺 Docker/Compose 自动安装），也支持原生 Node.js 22 + `systemd`（适合无 Docker / LXC 容器，自动校验安装包 SHA-256）；
- **域名与自动 HTTPS**：支持绑定域名自动签发 Let's Encrypt 证书（内置 Caddy / 宿主机 Caddy / 已有 Nginx 自动生成关闭 SSE 缓冲的站点配置并处理 SELinux），提供公网 IP DNS 解析预检与 80/443 端口冲突识别；
- **安全与稳定兜底**：低内存（`< 2GB`）主机主动创建 2GB Swap 防止编译 OOM；自动生成 256 位加密主密钥与 18 位后台口令（`0600` 权限落盘 `.env`，保留历史密钥）；按需放行 `ufw`/`firewalld` 端口。
- **日常无损更新与运维**：
  ```bash
  ./deploy.sh update   # 拉取 GitHub 最新版并无损重建重启（保留制度库、QA、API Key 与保险箱）
  ./deploy.sh status   # 查看运行状态与 /api/health
  ./deploy.sh logs     # 查看实时日志
  ./deploy.sh doctor   # 只读环境体检（系统、内存、Docker、Node、端口、防火墙）
  ```

如需手工使用 Docker Compose 启动，也可以直接运行：

```bash
# 方式 A：公网 IP 直接启动（默认映射 3001 端口，也可加 PUBLIC_PORT=80）
docker compose up -d --build

# 方式 B：已解析域名时启用自动 HTTPS（内置 Caddy 反代并支持 SSE 流式刷新）
DOMAIN=assistant.example.edu.cn docker compose --profile https up -d --build

# 查看首次启动自动生成的辅导员后台初始口令（若未在 .env 中预设 ADMIN_PASSWORD）
docker compose logs app | grep -A 4 "Initial Counselor Admin Password"
```

- **公网视频带宽建议**：登录 `#/admin` → 「视频导览 → 视频源 / CDN」配置对象存储后，点击「一键推送至 CDN」并将「禁止本机直传视频」开启，即可把 2 个内置演示视频及后续新上传视频全部切换至 CDN 分发。

---

## 本地开发与常用命令

环境要求：**Node.js >= 20**（推荐 Node 22 LTS）。

```bash
# 1. 安装依赖
npm install

# 2. 启动开发模式（同时启动 API :3001 与 Vite H5 :5173）
npm run dev

# 3. 类型检查与全量自动化测试
npm run typecheck
npm test

# 4. 源码极速冒烟自检（隔离临时目录，不修改 data/runtime/ 与 data/vault/）
npm run smoke

# 5. 生产构建、产物冒烟与单进程启动
npm run build
npm run smoke:dist
npm start

# 6. 生成干净运行时发布包（输出至 release/ 目录）
npm run package
```

---

## 环境变量说明

复制 `.env.example` 为 `.env` 按需配置（`.env` 已在 `.gitignore` 中排除，严禁提交至代码库）：

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `PORT` / `PUBLIC_PORT` | `3001` | HTTP 服务监听端口 / Docker 对外映射端口 |
| `APP_BIND_PREFIX` | 空 | Docker 端口绑定前缀；设为 `127.0.0.1:` 时仅本机/反代可访问 |
| `DOMAIN` | 空 | 启用自动 HTTPS 时填写已解析域名 |
| `NPM_REGISTRY` | 空 | 可选 npm 镜像源（如 `https://registry.npmmirror.com`），供国内服务器加速构建 |
| `HOST` | `127.0.0.1` | 绑定地址；Docker 容器内默认为 `0.0.0.0` |
| `NODE_ENV` | `development` | 设为 `production` 时开启强密钥启动门禁 |
| `CORS_ALLOWED_ORIGINS` | 空（允许同源及本机回环） | 逗号分隔的允许跨域来源白名单 |
| `CAMPUS_DATA_DIR` | `./data` | Layer 1 只读种子 JSON 与预置媒体目录 |
| `CAMPUS_RUNTIME_DIR` | `./data/runtime` | Layer 3 运行期业务数据、用量流水、价目表缓存与留档媒体目录 |
| `CAMPUS_VAULT_DIR` | `./data/vault` | Layer 2 加密表单归档、`llm-config.json`、`media-storage-config.json` 与 `.vault.key` 私有目录 |
| `PRIVACY_ENCRYPTION_SECRET` | 开发态/Docker 首次启动自动生成 | 隐私表单与密钥保险箱加密主口令；`production` 下必填且 >= 32 字符 |
| `ADMIN_PASSWORD` | 本地留空免密 / Docker 自动生成 | 辅导员后台（`#/admin`）访问口令；公网部署建议显式配置 |
| `LLM_API_KEY` | 空（离线条款检索模式） | OpenAI 兼容模型密钥；也可在「辅导员后台 → 模型接入」热配置并加密落盘 |
| `LLM_BASE_URL` | `https://api.deepseek.com/v1` | OpenAI 兼容接口地址 |
| `LLM_MODEL` | `deepseek-reasoner` | 默认模型 ID（可在后台实时拉取官方模型清单选择） |
| `LLM_PROVIDER_NAME` | `DeepSeek` | 界面展示的模型提供方名称 |
| `MEDIA_S3_ENDPOINT` / `BUCKET` / `REGION` / `ACCESS_KEY_ID` / `SECRET_ACCESS_KEY` | 空 | 可选对象存储 S3 兼容连接参数（也可在后台可视化配置并加密存保险箱） |
| `MEDIA_CDN_BASE_URL` / `MEDIA_S3_KEY_PREFIX` | 空 / `campus-guides` | 对象存储绑定的 HTTPS CDN 加速域名与路径前缀 |
| `MEDIA_BLOCK_LOCAL_VIDEO_STREAMING` | `false` | 设为 `true` 后禁止应用服务器对外直传视频流，强制走 CDN/外链 |
| `EXTERNAL_PLATFORM_WEBHOOK_URL` | 空（仅本地加密归档） | 可选外部平台回调地址，强制要求 `https://` 且 8 秒超时 |
| `EXTERNAL_PLATFORM_NAME` | `暂未对接（本地 AES-256-GCM 加密归档）` | 回执单与后台展示的外部同步目标名称 |

---

## 替换为真实学院数据

- **后台可视化维护**：从首页进入「辅导员管理后台」（`#/admin`），在「学院设置」修改校名、院名与学工办联系方式，在「制度版本」通过三步向导上传 `.txt`/`.md` 规章文件或粘贴正文完成清洗切片，在「视频导览」上传实景视频或用 AI 生成导览分镜，在「校准 QA」维护高频核准问答，在「模型接入」与「用量计费」管理模型密钥与月度预算。
- **静态种子替换**：直接替换 `data/college.json`、`data/policies.json`、`data/guides.json`、`data/verifiedQAs.json`、`data/forms.json` 及 `data/media/` 后重启或重置运行态数据。

---

## 版本演进摘要

| 版本 | 发布日期 | 数据协议版本 | 自动化测试 | 关键变更 |
| :--- | :--- | :--- | :--- | :--- |
| `v1.9.1` | 2026-12-24 | `1.0.0` | 183 项（17 套）全绿 | 消除结构化回答中“步骤 5 / 步骤 6 / 要点 1”等机械占位标题与段落静默丢弃：在线 `campus_guidance` 直接保留自然 Markdown 排版，离线通识指引与非流程规章改用贴合场景的分组标签（`stepsLabel` / `stepsUnit`）；`answerOrganizer` 保护时刻/URL 冒号与缩进子条目、支持无标题条目与多章节原生保留；`StructuredAnswerBody` 与 `RichText` 补齐前端防占位渲染、四级标题与缩进列表支持；新增 `tests/answer-formatting.test.ts`（7 项），全量测试增至 17 套 183 项。 |
| `v1.9.0` | 2026-12-24 | `1.0.0` | 176 项（16 套）全绿 | 补齐校准 QA 编辑/删除全栈 CRUD；精简门户首页与学生端 0 秒初始化页（移除常驻办公地点、时段与个人教师归属）；升级双层内容安全围栏（新增 `normalizer` 反混淆、专用 `illegal_crime` 违法犯罪拦截、双向涉校舆情、扩展涉政/注入检测及 `mentalHealth` 双层心理关怀：急性危机阻断 + 潜在困扰非阻断关怀卡片与后台静默审计）；新增 `campusGuidance` 放行校情、简历/模拟面试、新生适应等 7 类校园通识话题并严守未入库政策细节拒答边界；默认院系对齐为「电气工程学部」；全量测试扩充至 16 套 176 项。 |
| `v1.8.0` | 2026-12-24 | `1.0.0` | 150 项（14 套）全绿 | 移除夜间/深色模式，重构为基于上海电力大学官方 VI 规范的红/蓝双浅色主题体系：四端默认采用上电朱印红（`#B01C1E` / `#FAF7F6`，辅以官方第二标准色能源青绿 `#00706B` 与独立警示朱红 `#C23800`），点击色点开关切换至上电蓝配色（`#004C97` / `#F4F6FA`，统一键 `suet-brand-theme` 持久化）；生成红版校徽 PNG 与内联红徽 Favicon、天际线与四端界面全量 Token 化（105 项 CSS 变量对等覆盖），更新并新增暗色/硬编码守卫测试，全量测试增至 14 套 150 项。 |
| `v1.7.0` | 2026-12-24 | `1.0.0` | 147 项（14 套）全绿 | 统一四端（首页、学生端、调试台、管理后台）为上电深蓝视觉体系（方案 B）：提取官方校徽 PNG 资产（含小尺寸光学加粗与内联 PNG Favicon）并构建 `SuepBrandGraphics`（含杨浦/临港双校区纯矢量天际线及非 SUEP 通用矢量徽标兜底）；升级浅/深 SUEP 蓝语义 Token 与移动端 390px 防截断顶栏，保留 0 秒纯净空屏与 15 秒电子辅导员破冰；新增 `tests/suep-brand-ui.test.ts`（10 项），全量测试扩充至 14 套 147 项。 |
| `v1.6.1` | 2026-12-23 | `1.0.0` | 137 项（13 套）全绿 | 学生端改版为 0 秒纯净空屏（移除首屏 2×2 预设题卡与静态视频列表）；新增 15 秒前景感知「电子辅导员」静默会话破冰（基于 `/api/bootstrap` 现行政策零 Token 按年级动态提取 3 条高频问法，打字即取消、切页暂停计时）；新增 `src/utils/studentIdleNudge.ts` 与 `tests/student-idle-nudge.test.ts`（7 项），全量测试扩充至 13 套 137 项。 |
| `v1.6.0` | 2026-12-23 | `1.0.0` | 130 项（12 套）全绿 | 新增原子事项切分与单事项聚焦防发散引擎（`matterScoper`、`answerOrganizer`、`mediaGuides/scoper`）与导入自动提取原子元数据；物理解耦正式学生端（`StudentPortalView`）与三栏桌面调试台（`DebugWorkbenchView` + AI 理解链路检视器）；重构回答为「亮点在上、结构化文字在下」呈现并支持视频章节精准跳转与无覆盖剥离；新增 `tests/matter-scoping.test.ts`，测试扩充至 12 套 130 项。 |
| `v1.5.0` | 2026-12-23 | `1.0.0` | 113 项（11 套）全绿 | 新增 Linux 一键交互式部署与运维脚本 `deploy.sh`（自动补齐 Docker / Node.js 22 / Caddy / Swap / 防火墙、支持国内镜像加速、域名绑定与自动 HTTPS、已有 Nginx SSE 零缓冲反代适配、DNS/端口冲突检测及 `./deploy.sh update` 无损更新）；增强 `Dockerfile` 与 `docker-compose.yml` 镜像源参数、反代回环绑定前缀与 `Asia/Shanghai` 时区默认配置。 |
| `v1.4.0` | 2026-12-23 | `1.0.0` | 103 项（10 套）全绿 | 核准 QA 升级为最高匹配优先级（确定性匹配与容错在线 LLM 语义路由、默认零思考逐字直出）；新增多轮历史上下文传递与干练单句拒答策略；三端默认主题解耦系统偏好（首页/学生端/调试端默认浅色，后台默认深色，零闪屏加载且前后台切换状态独立持久化）。 |
| `v1.3.0` | 2026-12-23 | `1.0.0` | 83 项（9 套）全绿 | 新增官方 API 实时模型清单拉取与智能过滤、多级自动计费单价匹配与公开价目表缓存、零依赖 S3 SigV4 对象存储/CDN 自动发布与本地留档、B 站/外部 HTTPS 视频安全绑定及 CSP 白名单、可选辅导员后台口令门禁与 Docker Compose 公网一键部署方案。 |
| `v1.2.0` | 2026-12-23 | `1.0.0` | 76 项（8 套）全绿 | 重构 Apple HIG 视觉 Token 与浅/深双色界面；新增三端分流首页（`#/`）并严格分离手机优先正式学生端（隐藏思考与费用等调试信息）、导员/开发者调试端与 PC 桌面侧栏辅导员管理后台；重制中文女声教师配音+底部同步字幕导览视频，并支持手机端自动横屏全屏播放。 |
| `v1.1.0` | 2026-12-23 | `1.0.0` | 76 项（8 套）全绿 | 新增上海电力大学《大四学年材料办理须知》实景案例与 2 条预置 720P 导览 MP4、交互式校区地图与材料盘点卡、Vercel AI SDK v7 流式深度思考与多厂商后台热配置（Vault AES-256-GCM 加密）、Token/费用计费统计看板、本地视频上传/Range 206 流式分发、AI 分镜生成及官方公开电话白名单放行。 |
| `v1.0.0` | 2026-12-22 | `1.0.0` | 60 项（6 套）全绿 | 完成服务端分层解耦与三层存储隔离、AES-256-GCM v2 加密与强密钥门禁、双层安全围栏、浅/深双色 Apple HIG 界面与独立演示模式、Vitest 测试套件及 `v*` 标签自动化打包发布流水线。 |

详细变更见 [CHANGELOG.md](./CHANGELOG.md)。
