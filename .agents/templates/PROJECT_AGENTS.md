---
description: "<ProjectName> 项目架构记忆、模块边界、安全/测试红线、核心命令与当前版本基线快照。"
---

# <ProjectName> 项目记忆与工程规范 (AGENTS.md)

> 本文件作为本仓库的**活记忆**，与全局 `~/.gemini/GEMINI.md` 叠加生效；仅记录本项目特有架构、命令与基线，**单文件严控在 `18 KB` 以内**（低于 Antigravity `24 KB` 截断上限）。

## 1. 项目定位与核心原则
- **项目名称与形态**：`<ProjectName>`（仓库：`<GitHub URL>`，核心技术栈：`<Stack>`，主要交付产物：`<Artifact>`）。
- **核心设计原则**：
  1. `<例如：底座共享 + 业务模块严格零私有互引>`
  2. `<例如：程序包 / 本机私有凭据 / 共享业务数据三层分离>`
  3. `<例如：零冗余构建，前后端契约清晰>`

## 2. 分层架构与目录边界
- **核心底座 (`core/` 或 `src/core/`)**：承载配置、存储、凭据、外部客户端、鉴权与日志，严禁反向导入业务模块。
- **独立业务模块 (`modules/` 或 `src/modules/`)**：每个模块自包含路由/服务/模型；**模块之间严禁私有互引**，跨模块协作统一经底座契约或事件完成。
- **前端界面 (`static/` 或 `web/`)**：遵循全局 `apple-hig-ux` Skill（分步聚焦卡片、低文字密度、渐进式披露、浅深双色、零 `innerHTML` XSS、零阻塞弹窗）。
- **内部工具 (`tools/`)**：仅开发/打包使用，发布构建时严格排除。

## 3. 本项目专属安全与兼容红线
- **数据/协议版本锁定**：`<例如：STORAGE_SCHEMA_VERSION = "1.0.0"，常规功能发版严禁误改>`。
- **高危操作硬隔离**：`<例如：AI/只读探查路径强制只读会话 + 无条件回滚 + 行数/超时熔断>`。
- **敏感路径与脱敏**：`<例如：.env / *.key / data/ 严禁入库或出现在日志与 API 响应中>`。

## 4. 核心命令与验证门禁
- **本地启动**：`<如：python3 app.py 或 npm run dev>`
- **全量自动化测试（合并前 100% 必过）**：`<如：python3 -m unittest discover -s tests -p "test_*.py" -v>`
- **极速冒烟自检（合并前 & CI 成品必过）**：`<如：python3 app.py --smoke-test>`
- **本地打包构建**：`<如：python3 build.py>`

## 5. 版本声明同步清单（配合 `release-and-ship` Skill）
每次升版 `vX.Y.Z` 时，必须同步以下全部位置：
1. 代码版本声明：`<如：app.py / package.json / pyproject.toml / Cargo.toml>`
2. 界面/元数据版本：`<如：static/index.html 或 about 元信息>`
3. `CHANGELOG.md`（将 `[Unreleased]` 晋升为 `## [X.Y.Z] - YYYY-MM-DD`）
4. `README.md`（标题版本、版本演进表与测试总数）
5. 本文件第 6 节基线快照

## 6. 当前代码基线快照
- **当前主干最新正式版本**：`v0.1.0`（`<一句话核心能力摘要>`）
- **核心模块清单**：`<模块 A / 模块 B / ...>`
- **自动化测试套件 (`tests/`，共 N 项全绿)**：`<test_core (X)、test_architecture_guardrails (Y)>`
