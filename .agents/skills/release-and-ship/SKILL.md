---
name: release-and-ship
description: >-
  Use whenever finishing code, frontend, packaging, or runtime changes in a
  repository to execute the full SemVer version bump, CHANGELOG and living-doc
  sync, local full-test and smoke-test gate, GitHub Flow merge to main,
  annotated vX.Y.Z tag push to trigger GitHub Actions build/release, and
  branch cleanup.
---

# 标准版本发布与 GitHub Actions 交付闭环 (Release & Ship)

本规范适用于所有采用 **GitHub Flow + SemVer + 本地全量测试门禁 + GitHub Actions Tag 自动打包发版** 的项目。执行前，先查阅当前项目根目录的 `AGENTS.md`，确认项目具体的版本声明文件清单、测试命令与打包/标签约定。

---

## 1. 确定下一个 SemVer 版本号

1. 查看当前最新正式标签与分支状态：
   ```bash
   git tag -l --sort=-v:refname | head -n 10
   git status -sb
   ```
2. 按变更性质确定 `X.Y.Z`（语义化版本 `SemVer 2.0.0`）：
   - **缺陷修复、性能优化、文档/交互微调**：递增 `PATCH`（如 `1.2.0` → `1.2.1`）。
   - **新增向后兼容的功能特性或模块**：递增 `MINOR` 并归零 `PATCH`（如 `1.2.1` → `1.3.0`）。
   - **破坏性架构升级或不兼容变更**：递增 `MAJOR` 并归零 `MINOR`/`PATCH`（如 `1.3.0` → `2.0.0`）。
   - **多组件单仓独立发版**：若项目对子插件/子包采用命名空间标签（如 `plugin/<id>/vX.Y.Z` 或 `<pkg>/vX.Y.Z`），按项目 `AGENTS.md` 约定分别递增，互不干扰。

> [!CAUTION]
> **切勿误改持久化数据协议版本**：若项目存在独立的数据格式 / 通信协议版本常量（如 `WORKSPACE_FORMAT_VERSION`、`SCHEMA_VERSION`），常规代码发版严禁随应用版本一起修改，仅在数据结构发生真实不兼容演进时按协议规则升级。

---

## 2. 同步版本声明与项目活文档（必查清单）

按项目 `AGENTS.md` 中的版本声明清单，将新版本号 `X.Y.Z` 同步至所有声明点（常见位置示例）：
1. **代码与包清单**：`package.json` / `pyproject.toml` / `Cargo.toml` / `app.py` / `version.*` / UI 界面关于页版本。
2. **`CHANGELOG.md`**（Keep a Changelog）：
   - 将 `## [Unreleased]` 下已完成的变更归并晋升至新章节 `## [X.Y.Z] - YYYY-MM-DD`；
   - 按 `### Added` / `### Changed` / `### Fixed` / `### Security` 清晰分类、去重，顶部保留空的 `## [Unreleased]` 供下次迭代使用；
   - 严禁将已发布的代码变更滞留在 `[Unreleased]`。
3. **`README.md`**：同步标题版本号、版本演进表与自动化测试总项数（若包含）。
4. **项目 `AGENTS.md`**：更新基线快照中的最新正式版本号、核心新增模块摘要与测试总数，同时确认单文件体积仍低于 **`18 KB`**（防止超过 Antigravity `24 KB` 截断上限）。

---

## 3. 本地双门禁校验（合并前 100% 必过）

版本声明与文档同步完成后，在本地执行项目完整验证闭环：

1. **全量自动化测试**（含核心单测、回归测试与静态架构/安全守卫测试）——必须 **100% 通过**，零跳过、零报错。
2. **极速启动冒烟自检**（如 `--smoke-test` 或项目等效健康自检）——必须返回退出码 `0` 且输出 OK 摘要。
3. **工作区干净与安全核查**：
   ```bash
   git status -sb
   git diff --stat
   ```
   逐项确认：无未跟踪临时文件、无 `.env` / 私钥 / `.db` / 日志 / 真实用户样本混入暂存区。

---

## 4. 合入 `main`、推送附注标签与触发 CI 发布

1. **在工作分支提交变更**（Conventional Commits）：
   ```bash
   git add -A
   git commit -m "chore(release): 发布 vX.Y.Z 版本"
   ```
   *(若尚未提交功能改动，先按语义拆分功能提交，再提交发版或合并提交。)*

2. **合并回 `main`（保留清晰分支历史）**：
   ```bash
   git checkout main
   git pull --ff-only origin main
   git merge --no-ff <working-branch> -m "Merge <working-branch>: 发布 vX.Y.Z"
   ```
   *(若合并过程有冲突或并入了其他提交，合并后必须在 `main` 上重新跑通本地双门禁。)*

3. **推送 `main` 并创建推送附注标签（触发 GitHub Actions 打包发布）**：
   ```bash
   git push origin main
   git tag -a vX.Y.Z -m "Release vX.Y.Z: <一句话核心特性与修复摘要>"
   git push origin vX.Y.Z
   ```

4. **分支清理与远端核验**：
   ```bash
   git branch -d <working-branch>
   git ls-remote --tags origin vX.Y.Z
   ```

5. **向用户汇报交付结果**：简洁列出新版本号、测试通过项数、关键变更摘要及远端标签已推送状态（若配置了 GitHub CLI 或可查看 Actions，可一并提醒云端打包进度）。
