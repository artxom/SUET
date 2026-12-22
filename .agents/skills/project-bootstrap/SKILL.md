---
name: project-bootstrap
description: >-
  Use when initializing a new project repository or upgrading an existing project
  with production-grade engineering foundations: layered architecture skeleton,
  living AGENTS.md memory, hardened .gitignore, Keep a Changelog, testing pyramid
  with static guardrail tests, fast --smoke-test entrypoint, and tag-driven
  GitHub Actions packaging/release pipeline.
---

# 新项目工程底座初始化规范 (Project Bootstrap)

在开启一个新项目，或为现有仓库补齐完整工程底座时，按以下顺序一步到位落齐基础设施，避免后期返工。

## 1. 明确项目边界与交付形态（先问清楚再建骨架）

在生成目录前，快速确认以下 4 项（若用户已说明则直接跳过）：
1. **技术栈与形态**：桌面应用 / Web 应用 / 后端服务 / CLI 工具 / SDK 库 / 多模块单仓。
2. **交付产物**：源码发布 / Docker 镜像 / Windows `.exe` 或安装包 / macOS `.dmg` / PyPI 或 npm 包。
3. **状态与安全边界**：是否有本机私密凭据、可分享工作区数据、外部数据库或 AI 密钥。
4. **GitHub 仓库地址与发版模式**：是否启用 `v*` 标签触发 GitHub Actions 自动打包并发布 GitHub Release。

## 2. 建立高内聚、低耦合的目录骨架

遵循「共享核心底座 + 独立业务模块 + 明确测试与工具隔离」：

```text
<project-root>/
├── AGENTS.md                     # 项目活记忆（架构地图、红线、命令、版本清单、基线快照，< 18 KB）
├── README.md                     # 项目说明、快速启动、目录速览与版本演进表
├── CHANGELOG.md                  # Keep a Changelog + SemVer 变更记录
├── .gitignore                    # 强制隔离密钥、本地库、日志、构建产物与样本数据
├── .github/workflows/release.yml # Tag (v*) 驱动的构建、冒烟自检与 GitHub Release 流水线
├── .agents/skills/               # 项目专属领域 Skill（仅放项目特有流程，通用规范复用全局 Skill）
├── core/ (or src/core/)          # 平台共享底座（配置、存储、凭据隔离、公共客户端、通用工具）
├── modules/ (or src/modules/)    # 独立业务模块（严格零私有互引，经底座契约交互）
├── tests/                        # 自动化测试套件（含核心单测 + 静态架构安全守卫测试）
└── tools/                        # 内部构建/运维/脚本工具（打包时严格排除出客户产物）
```

> 若项目为纯前端或特定框架（如 Next.js / Go / Rust / Tauri），保留上述逻辑分层原则并按该生态惯例命名目录。

## 3. 落盘五大核心工程基建

### 3.1 安全 `.gitignore` 防线
必须从第一天就排除：
- 凭据与密钥：`.env`、`.env.*`、`*.key`、`*.pem`、`*.p12`、`secrets/`、`.secrets/`
- 运行期状态与日志：`data/`、`*.db`、`*.sqlite*`、`*.log`、`logs/`
- 构建与缓存产物：`dist/`、`build/`、`out/`、`target/`、`node_modules/`、`__pycache__/`、`.pytest_cache/`、`.DS_Store`
- 真实用户/客户样本：`samples/`、`*.xlsx`（视项目而定）

### 3.2 活记忆 `AGENTS.md`（严守 `< 18 KB`）
项目根 `AGENTS.md` 聚焦“**本项目特有**”的信息，不重复全局 `GEMINI.md` 的通用条款：
1. 项目定位与核心设计原则（3–5 条）
2. 分层架构与模块边界（明确禁止哪些跨目录互引）
3. 本项目专属安全/兼容红线（例如数据协议版本是否锁定）
4. 核心命令清单（启动命令、全量单测命令、冒烟命令、构建打包命令）
5. 版本声明同步清单（发版时必须同步修改哪几个文件的版本号）
6. 当前代码基线快照（最新正式版本、核心模块列表、自动化测试总数）

### 3.3 文档基线 (`README.md` & `CHANGELOG.md`)
- `CHANGELOG.md` 严格采用 Keep a Changelog 模板，顶部保留 `## [Unreleased]`，下方按 `## [X.Y.Z] - YYYY-MM-DD` 记录 `Added / Changed / Fixed / Security`。
- `README.md` 遵循干练务实风格：一句话定位 + 核心能力 + 目录速览 + 开发/测试/构建命令 + 版本演进摘要。

### 3.4 三层测试骨架与极速冒烟 (`--smoke-test`)
1. **冒烟入口**：在程序主入口实现 `--smoke-test`（耗时 < 3 秒、不污染用户目录、无需外网），至少校验：
   - 应用版本号与核心模块可正常导入；
   - 最小初始化流程（配置/路由/静态资源/关键扩展）无异常；
   - 输出明确机器可判定的成功摘要（如 `[SMOKE] OK version=0.1.0 ...`）并以退出码 `0` 结束。
2. **核心单测**：创建首个核心逻辑测试文件，验证关键路径与边界异常。
3. **静态架构与安全守卫测试 (`tests/test_architecture_guardrails.*`)**：
   - 自动扫描业务模块源码，阻断违法的模块间私有互引；
   - 若含 Web/前端代码，自动扫描禁止 `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `document.write` 及阻塞式 `window.alert` / `confirm` / `prompt`；
   - 校验版本声明文件之间版本号一致；
   - 校验构建配置中不包含测试文件与敏感目录。

### 3.5 Tag 驱动的 GitHub Actions 发版流水线 (`.github/workflows/release.yml`)
- 触发条件：`push.tags: ["v*"]` 与 `workflow_dispatch`（避免每次普通 commit 浪费 CI 打包配额；全量单测由开发者合入 `main` 前在本地强制跑绿）。
- 流水线必含 4 个步骤：
  1. **版本一致性门禁**：断言 `v<代码版本号> == github.ref_name`，防止打错标签。
  2. **干净构建打包**：编译/打包交付产物，清理任何残留运行期目录。
  3. **成品冒烟自检**：直接运行打包出来的成品执行 `--smoke-test`（在隔离临时环境中验证），未输出成功标记直接失败中止。
  4. **自动发布 GitHub Release**：提取对应版本变更摘要，上传成品包及校验和文件。

## 4. 验收收尾清单

初始化完成后，必须本地运行并确认全部通过后再提交首次基线：
1. 全量单元测试 100% 通过；
2. 冒烟自检（`--smoke-test`）退出码为 `0` 且输出 OK 摘要；
3. `git status` 干净，无遗漏忽略项或临时垃圾文件；
4. 检查项目 `AGENTS.md` 体积 `< 18 KB`。
