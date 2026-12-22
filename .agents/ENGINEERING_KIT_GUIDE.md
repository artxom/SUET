# Antigravity 通用工程套件指南（已置入本仓库）

本目录与仓库根目录的 `GEMINI.md` 共同构成一套完整的 **Antigravity 工程治理与研发协作套件**，用于在不改变本项目核心业务需求与功能目标的前提下，全面提升架构清晰度、自动化测试免疫能力、Apple HIG 交互体验、安全纵深防线、版本管理与自动化交付质量。

---

## 一、七大通用工程原则总览

| 维度 | 核心落地标准 |
| :--- | :--- |
| **1. 架构解耦与三层存储** | 公共能力下沉共享层、业务模块严禁私有互引；无状态程序包 × 本机私有配置/凭据 × 可协作业务数据物理分离 |
| **2. 测试金字塔 + 静态守卫** | 核心逻辑离线单测 + 修 Bug 必补回归用例 + 静态守卫测试（架构边界/零 XSS/防密钥泄露）+ 2–3 秒 `--smoke-test` 冒烟自检；合并前本地 100% 全绿 |
| **3. Apple HIG 极简行动线** | 分步聚焦卡片、极低文字密度（2–6 字短标签、删除文字墙）、渐进式披露（次要能力入原生弹窗/折叠区）、宁静进度屏、清晰回执单、浅深双色与真机逐屏验收 |
| **4. 纵深安全与工程韧性** | 代码级硬防线优先于 Prompt 软约束；零密钥/隐私/敏感路径泄露；严格输入校验、原子落盘与明确错误处理 |
| **5. GitHub Flow + Tag 驱动 CI** | `main` 始终可发布，工作分支 + Conventional Commits；SemVer 2.0.0 + Keep a Changelog；本地全量单测 + Tag (`v*`) 触发 GitHub Actions 核对版本、打包、成品冒烟与自动 Release |
| **6. 活文档与项目记忆** | 根目录维护精炼的 `AGENTS.md`（严控 `< 18 KB`，低于 Antigravity `24 KB` 截断上限），同步维护 `README.md` 与 `CHANGELOG.md` |
| **7. 干练务实的同行文案** | 平视同行、克制清晰，以场景、动作与可验证机制说话；既拒绝空泛 PPT 辞藻，也拒绝夸大叫卖与土味口语 |

---

## 二、本仓库内已就位的全套文件

| 文件路径 | Antigravity 加载机制 | 职责说明 |
| :--- | :--- | :--- |
| [../GEMINI.md](../GEMINI.md) | 根规则（`always_on`，`9.1 KB`） | 通用工程宪法与核心红线，每次对话自动生效 |
| [./skills/project-bootstrap/SKILL.md](./skills/project-bootstrap/SKILL.md) | 按需 Skill（渐进式披露） | 项目底座补齐与初始化规范（目录、活记忆、测试、冒烟、CI） |
| [./skills/apple-hig-ux/SKILL.md](./skills/apple-hig-ux/SKILL.md) | 按需 Skill（渐进式披露） | Apple HIG 极简行动线前端与交互设计规范及真机验收清单 |
| [./skills/release-and-ship/SKILL.md](./skills/release-and-ship/SKILL.md) | 按需 Skill（渐进式披露） | SemVer 升版、活文档同步、本地门禁、合入与打标发版闭环 |
| [./skills/pragmatic-docs-copy/SKILL.md](./skills/pragmatic-docs-copy/SKILL.md) | 按需 Skill（渐进式披露） | 干练务实的技术文档、更新日志与产品文案双向红线标准 |
| [./hooks.json](./hooks.json) | 生命周期 Hook（`PreToolUse`） | 对 `run_command` 挂载确定性 Git 与密钥安全门禁 |
| [./hooks/git_safety_guard.py](./hooks/git_safety_guard.py) | Hook 校验脚本 | 阻断 `git add` 暂存 `.env`/私钥，强制确认强推/`reset --hard`/`clean -f`/删 Tag |
| [./templates/PROJECT_AGENTS.md](./templates/PROJECT_AGENTS.md) | 参考模板 | 生成本项目专属 `AGENTS.md` 活记忆时的结构模板 |
| [./templates/release_workflow.yml](./templates/release_workflow.yml) | 参考模板 | 适配本项目技术栈生成 `.github/workflows/release.yml` 时的参考模板 |
