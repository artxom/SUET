# 学院新生事务智能助手（`campus-counselor-agent-h5` v1.2.0）

面向高校辅导员与学院微信公众号挂载场景的校园事务问答、流程导览与表单办理 Web 应用，适配 **PC 端工作台**、**主流手机浏览器**与**微信内置 H5**。服务端默认零配置运行离线现行条款检索，也可通过环境变量或辅导员后台热配置接入多厂商 OpenAI 兼容大模型（支持流式深度思考与 Token 计费统计）。

---

## 核心工程防线

1. **条款溯源与低置信拒答**
   - 人工校准高频 QA 库优先匹配（默认零 Token 直答，可选开启模型润色），未命中时进入现行规章条款检索。
   - 检索置信度低于阈值（`< 0.34`）时拒绝作答，并输出学工办办公地点、工作时间与联系电话作为人工兜底。
   - 回答附带可点击核验的条款原文面板与来源元数据。
2. **制度清洗与跨年级防过期治理**
   - 规章文档强绑定 `适用年级 / 生效学年 / 归属部门 / 生效状态` 四维元数据。
   - 检索层硬过滤已归档及跨年级政策，并在界面回传被自动屏蔽的旧版文件名称。
   - 辅导员后台内置三步制度导入向导：清洗 PDF 页码、页眉分割线与异常断行，按 `第X条` / 章节编号切分条款，发布新版时可选择将对应旧版标记为归档。
3. **前置与输出双层内容安全围栏**
   - 对话进入检索或模型前先经过 Unicode NFKC 规范化与规则校验，识别并拦截提示词注入、涉政违规、诱导评价校领导及非校园闲聊；命中涉心理危机表达时最高优先级转接 24 小时校园心理热线。
   - 启用外部在线模型时，模型响应返回前再次执行 `evaluateOutputGuardrails` 复检，不合规输出回退至离线现行条款合成；同时对学院配置与现行制度原文中公示的官方办公/经办工作电话实行白名单放行，避免误拦截。
   - 全部拦截事件自动脱敏后写入辅导员后台「安全审计」列表。
4. **敏感隐私硬隔离与加密表单**
   - 对话中出现身份证号、银行卡号或敏感语境个人手机号时，服务端在模型调用前立即脱敏拦截，并引导至原生 `<dialog>` 结构化表单办理。
   - 表单明文通过独立接口提交，服务端采用 `AES-256-GCM`（`scrypt` 密钥派生 + 随机盐 + 随机 IV + AAD 绑定）写入本机私有保险箱目录，原始隐私数据不进入模型上下文。
   - 提交后生成带加密摘要与审批流向提示的可打印回执单，辅导员后台台账默认仅展示脱敏字段，并预留外部 HTTPS Webhook 推送能力。

---

## 深度思考、校园导览与模型计费能力（v1.1.0）

- **流式深度思考与多厂商模型接入（Vercel AI SDK v7）**：
  - 基于 `ai` 与 `@ai-sdk/openai-compatible` 提供 `POST /api/chat/stream` SSE 流式回答，前端 `ThinkingTrace` 实时呈现检索核验与深度思考轨迹（兼容原生 `reasoning_content` 与 `<think>` 标签提取）。
  - 辅导员后台「模型接入」内置 DeepSeek、阿里云百炼（通义千问）、火山方舟（豆包）、硅基流动、Moonshot Kimi、OpenAI、Google Gemini 及自定义端点预设，支持在线连通性测试与运行期热切换。
  - 后台保存的 API Key 经 `AES-256-GCM` 加密落盘于 `data/vault/llm-config.json`（权限 `0o600`），接口与页面仅回传脱敏掩码，运行期数据重置不会误删密钥。
- **Token 用量与费用计费看板**：
  - 辅导员后台「用量计费」实时聚合输入、输出、缓存命中与深度思考 Token，按模型自定义单价（CNY/USD）核算费用，展示校准 QA 直答省流、14 天趋势、按模型分布与最近调用流水。
  - 支持配置月度预算上限，超限时自动降级为离线现行条款检索，防止外部调用费用失控。
- **实景校园矢量地图与配音字幕视频导览**：
  - 内置上海电力大学电子与信息工程学院配置、《大四学年材料办理须知》（`上电学工须知〔2026〕01号`）、3 套结构化办事导览与 2 条预置 720P 导览 MP4（中文女声教师风格 AI 配音、按人声讲解节奏编排并内嵌底部同步中文字幕）。
  - 学生端回答自动匹配办事导览卡片，支持 Apple 风格杨浦校区矢量地图与楼层切换、可勾选材料清单；移动端点击视频自动进入横屏全屏播放（兼容原生横屏锁与竖屏旋转影院，播放控件自动隐藏不遮挡字幕）。
  - 辅导员后台「视频导览」支持本地上传视频/图片（60 MB 限制、MP4/WebM/MOV/GIF 魔数校验、HTTP `Range` 206 流式分发），并支持基于现行制度文本调用模型生成结构化导览与分镜脚本（离线时自动降级为规则生成）。

---

## 三端分流门户与 Apple HIG 界面设计（v1.2.0）

应用默认打开 **入口首页（`#/`）**，按角色与终端分为三个独立入口，整体采用 Apple HIG 浅/深双色语义 Token（自动跟随系统或手动切换持久化）：

1. **学生端（`#/student` · 最终上线正式版）**：优先适配手机浏览器与微信 H5；顶栏仅保留首页返回、标题与外观切换，正文仅展示现行制度答复、政策原文核验、办事导览（校园地图与手机横屏视频）及隐私加密表单，不暴露思考轨迹、模型状态、Token、费用、置信度或演示控件。
2. **导员 / 开发者调试端（`#/debug`）**：面向辅导员校对知识库与开发者联调；保留深度思考轨迹、在线模型状态、单次 Token 与预估费用、命中置信度、被过滤旧规明细、年级对比，并可通过顶栏「演示模式」开关调出四项防线快捷场景与示例数据填充入口。
3. **辅导员管理后台（`#/admin` · 电脑端工作台）**：面向 PC 宽屏采用左侧分组导航栏 + 右侧宽屏工作区布局，覆盖制度版本清洗、视频导览、校准 QA、模型接入、用量计费、安全审计、隐私台账与学院设置，避免重复导航。

- **后台访问说明**：当前 `v1.2.0` MVP 阶段辅导员后台不设登录认证门禁；若部署至公网环境，请先在反向代理或应用层接入校内统一身份认证。

---

## 目录结构速览

```text
.
├── server/
│   ├── core/                 # 共享底座：version、config、crypto、storage、llmClient（Vercel AI SDK v7）、security
│   ├── modules/              # 独立业务模块：guardrails、ingestion、rag、privacyForms、mediaGuides（禁止互引）
│   ├── app.ts                # Express 5 应用装配、SSE 流式对话与路由定义（createApp）
│   └── index.ts              # 启动入口与 --smoke-test 冒烟自检
├── shared/
│   └── types.ts              # 前后端共享 TypeScript 数据契约
├── src/
│   ├── components/           # PortalHomeView、StudentChatView、ThinkingTrace、CampusGuideCard、CampusMapVisualizer、VideoGuideModal、CitationPanel、RichText、SecureFormModal、AdminWorkbench
│   │   └── admin/            # 制度版本、视频导览、模型接入、用量计费、校准 QA、安全审计、隐私台账、学院设置与确认弹窗子组件
│   ├── api/client.ts         # 前端 API 与 SSE 流式客户端封装
│   ├── App.tsx & index.css   # 三端哈希路由壳层、Apple HIG 浅/深双色语义 Token 与打印样式
├── data/
│   ├── *.json                # Layer 1 只读种子（college、forms、guides、policies、verifiedQAs）
│   ├── media/                # Layer 1 预置 720P 高清导览视频与封面资产
│   ├── runtime/              # Layer 3 运行期业务数据、llm-usage.json 与上传媒体（已 gitignore，不打包）
│   └── vault/                # Layer 2 私有加密保险箱：submissions.json、llm-config.json 与 .vault.key（已 gitignore，不打包）
├── tests/                    # Vitest 核心单测、API 集成测试与静态架构/安全守卫测试（8 套 76 项）
├── tools/
│   └── package-release.mjs   # 干净运行时打包脚本与归档自检
├── .github/workflows/
│   └── release.yml           # v* 标签驱动的版本核对、构建、成品冒烟与 Release 流水线
├── AGENTS.md                 # 项目架构活记忆与工程规范
└── CHANGELOG.md              # Keep a Changelog 版本变更记录
```

---

## 快速开始与常用命令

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
| `PORT` | `3001` | HTTP 服务监听端口 |
| `HOST` | `127.0.0.1` | 绑定地址；需局域网或容器访问时设为 `0.0.0.0` |
| `NODE_ENV` | `development` | 设为 `production` 时开启强密钥启动门禁 |
| `CORS_ALLOWED_ORIGINS` | 空（允许同源及本机回环） | 逗号分隔的允许跨域来源白名单 |
| `CAMPUS_DATA_DIR` | `./data` | Layer 1 只读种子 JSON 与预置媒体目录 |
| `CAMPUS_RUNTIME_DIR` | `./data/runtime` | Layer 3 运行期业务数据、用量流水与上传媒体目录 |
| `CAMPUS_VAULT_DIR` | `./data/vault` | Layer 2 加密表单归档、`llm-config.json` 与 `.vault.key` 私有目录 |
| `PRIVACY_ENCRYPTION_SECRET` | 开发态自动生成随机密钥 | 隐私表单与模型密钥加密主口令；`production` 模式下必填且长度 >= 32 字符，禁止使用占位示例值 |
| `LLM_API_KEY` | 空（离线条款检索模式） | OpenAI 兼容模型密钥；也可在「辅导员后台 → 模型接入」热配置并加密落盘至保险箱 |
| `LLM_BASE_URL` | `https://api.deepseek.com/v1` | OpenAI 兼容接口地址 |
| `LLM_MODEL` | `deepseek-reasoner` | 默认模型名称（支持深度思考模型与常规对话模型） |
| `LLM_PROVIDER_NAME` | `DeepSeek` | 界面展示的模型提供方名称 |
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
| `v1.2.0` | 2026-12-23 | `1.0.0` | 76 项（8 套）全绿 | 重构 Apple HIG 视觉 Token 与浅/深双色界面；新增三端分流首页（`#/`）并严格分离手机优先正式学生端（隐藏思考与费用等调试信息）、导员/开发者调试端与 PC 桌面侧栏辅导员管理后台；重制中文女声教师配音+底部同步字幕导览视频，并支持手机端自动横屏全屏播放。 |
| `v1.1.0` | 2026-12-23 | `1.0.0` | 76 项（8 套）全绿 | 新增上海电力大学《大四学年材料办理须知》实景案例与 2 条预置 720P 导览 MP4、交互式校区地图与材料盘点卡、Vercel AI SDK v7 流式深度思考与多厂商后台热配置（Vault AES-256-GCM 加密）、Token/费用计费统计看板、本地视频上传/Range 206 流式分发、AI 分镜生成及官方公开电话白名单放行。 |
| `v1.0.0` | 2026-12-22 | `1.0.0` | 60 项（6 套）全绿 | 完成服务端分层解耦与三层存储隔离、AES-256-GCM v2 加密与强密钥门禁、双层安全围栏、浅/深双色 Apple HIG 界面与独立演示模式、Vitest 测试套件及 `v*` 标签自动化打包发布流水线。 |

详细变更见 [CHANGELOG.md](./CHANGELOG.md)。
