# Changelog

All notable changes to `campus-counselor-agent-h5` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
