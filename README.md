# 学院新生事务智能助手（`campus-counselor-agent-h5` v1.0.0）

面向高校辅导员与学院微信公众号挂载场景的新生事务问答与表单办理 Web 应用，适配 **PC 端工作台**、**主流手机浏览器**与**微信内置 H5**。服务端默认零配置运行离线现行条款检索，也可通过环境变量接入 OpenAI 兼容大模型接口。

---

## 核心工程防线

1. **条款溯源与低置信拒答**
   - 人工校准高频 QA 库优先匹配，未命中时进入现行规章条款检索。
   - 检索置信度低于阈值（`< 0.34`）时拒绝作答，并输出学工办办公地点、工作时间与联系电话作为人工兜底。
   - 回答附带可点击核验的条款原文面板与来源元数据。
2. **制度清洗与跨年级防过期治理**
   - 规章文档强绑定 `适用年级 / 生效学年 / 归属部门 / 生效状态` 四维元数据。
   - 检索层硬过滤已归档及跨年级政策，并在界面回传被自动屏蔽的旧版文件名称。
   - 辅导员后台内置三步制度导入向导：清洗 PDF 页码、页眉分割线与异常断行，按 `第X条` / 章节编号切分条款，发布新版时可选择将对应旧版标记为归档。
3. **前置与输出双层内容安全围栏**
   - 对话进入检索或模型前先经过 Unicode NFKC 规范化与规则校验，识别并拦截提示词注入、涉政违规、诱导评价校领导及非校园闲聊；命中涉心理危机表达时最高优先级转接 24 小时校园心理热线。
   - 启用外部在线模型时，模型响应返回前再次执行 `evaluateOutputGuardrails` 复检，不合规输出回退至离线现行条款合成。
   - 全部拦截事件自动脱敏后写入辅导员后台「安全审计」列表。
4. **敏感隐私硬隔离与加密表单**
   - 对话中出现身份证号、银行卡号或敏感语境手机号时，服务端在模型调用前立即脱敏拦截，并引导至原生 `<dialog>` 结构化表单办理。
   - 表单明文通过独立接口提交，服务端采用 `AES-256-GCM`（`scrypt` 密钥派生 + 随机盐 + 随机 IV + AAD 绑定）写入本机私有保险箱目录，原始隐私数据不进入模型上下文。
   - 提交后生成带加密摘要与审批流向提示的可打印回执单，辅导员后台台账默认仅展示脱敏字段，并预留外部 HTTPS Webhook 推送能力。

---

## 默认简洁界面与独立「演示模式」

- **默认状态**：进入学生端或辅导员后台时保持干净清爽、无提示性文案和演示标签，直接用于日常问答、表单提交与制度维护；顶栏支持浅色/深色主题切换（跟随系统或手动持久化）。
- **独立「演示模式」**：点击顶栏「演示模式」开关后激活：
  - 学生端显示四项工程防线快捷验证卡片（`无据拒答`、`旧规屏蔽`、`安全围栏`、`隐私隔离`）及年级对比快捷入口（`2026级新生` / `2025级本科生`）。
  - 加密表单与制度导入向导中开放示例数据填充按钮，便于演示完整流程；关闭开关后即恢复默认界面。
- **后台访问说明**：当前 `v1.0.0` MVP 阶段辅导员后台不设登录认证门禁；若部署至公网环境，请先在反向代理或应用层接入校内统一身份认证。

---

## 目录结构速览

```text
.
├── server/
│   ├── core/                 # 共享底座：version、config、crypto、storage、llmClient、security
│   ├── modules/              # 独立业务模块：guardrails、ingestion、rag、privacyForms（禁止互引）
│   ├── app.ts                # Express 5 应用装配与路由定义（createApp）
│   └── index.ts              # 启动入口与 --smoke-test 冒烟自检
├── shared/
│   └── types.ts              # 前后端共享 TypeScript 数据契约
├── src/
│   ├── components/           # StudentChatView、CitationPanel、RichText、SecureFormModal、AdminWorkbench
│   │   └── admin/            # 制度版本、校准 QA、安全审计、隐私台账、学院设置与确认弹窗子组件
│   ├── api/client.ts         # 前端 API 客户端封装
│   ├── App.tsx & index.css   # 主布局、浅/深双色语义 Token 与打印样式
├── data/
│   ├── *.json                # Layer 1 只读种子（college、forms、policies、verifiedQAs）
│   ├── runtime/              # Layer 3 运行期业务数据（已 gitignore，不打包）
│   └── vault/                # Layer 2 私有加密保险箱与 .vault.key（已 gitignore，不打包）
├── tests/                    # Vitest 核心单测、API 集成测试与静态架构/安全守卫测试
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

# 4. 源码极速冒烟自检（隔离临时目录，不修改 data/runtime/）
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
| `CAMPUS_DATA_DIR` | `./data` | Layer 1 只读种子 JSON 目录 |
| `CAMPUS_RUNTIME_DIR` | `./data/runtime` | Layer 3 运行期业务数据目录 |
| `CAMPUS_VAULT_DIR` | `./data/vault` | Layer 2 加密表单归档与 `.vault.key` 私有目录 |
| `PRIVACY_ENCRYPTION_SECRET` | 开发态自动生成随机密钥 | 隐私表单加密口令；`production` 模式下必填且长度 >= 32 字符，禁止使用占位示例值 |
| `LLM_API_KEY` | 空（离线条款检索模式） | OpenAI 兼容模型密钥（如 DeepSeek、通义千问、豆包、混元等） |
| `LLM_BASE_URL` | `https://api.deepseek.com/v1` | OpenAI 兼容接口地址 |
| `LLM_MODEL` | `deepseek-chat` | 模型名称 |
| `LLM_PROVIDER_NAME` | `DeepSeek` | 界面展示的模型提供方名称 |
| `EXTERNAL_PLATFORM_WEBHOOK_URL` | 空（仅本地加密归档） | 可选外部平台回调地址，强制要求 `https://` 且 8 秒超时 |
| `EXTERNAL_PLATFORM_NAME` | `暂未对接（本地 AES-256-GCM 加密归档）` | 回执单与后台展示的外部同步目标名称 |

---

## 替换为真实学院数据

- **后台可视化维护**：切换至顶栏「辅导员后台」，在「学院设置」修改校名、院名与学工办联系方式，在「制度版本」通过三步向导上传 `.txt`/`.md` 规章文件或粘贴正文完成清洗切片，在「校准 QA」维护高频核准问答。
- **静态种子替换**：直接替换 `data/college.json`、`data/policies.json`、`data/verifiedQAs.json` 与 `data/forms.json` 后重启或重置运行态数据。

---

## 版本演进摘要

| 版本 | 发布日期 | 数据协议版本 | 自动化测试 | 关键变更 |
| :--- | :--- | :--- | :--- | :--- |
| `v1.0.0` | 2026-12-22 | `1.0.0` | 60 项（6 套）全绿 | 完成服务端分层解耦与三层存储隔离、AES-256-GCM v2 加密与强密钥门禁、双层安全围栏、浅/深双色 Apple HIG 界面与独立演示模式、Vitest 测试套件及 `v*` 标签自动化打包发布流水线。 |

详细变更见 [CHANGELOG.md](./CHANGELOG.md)。
