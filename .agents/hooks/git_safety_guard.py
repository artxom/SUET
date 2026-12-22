#!/usr/bin/env python3
"""Antigravity PreToolUse hook: deterministic Git & secret staging guardrail.

Reads camelCase protojson hook input from stdin and writes strict camelCase
protojson decision output to stdout.
"""

from __future__ import annotations

import json
import re
import shlex
import sys
from typing import Optional

_SECRET_BASENAME_RE = re.compile(
    r"(?:^|/)(?:"
    r"\.env(?:\.(?!example$|sample$|template$)[^/\s]+)?"
    r"|id_(?:rsa|ed25519|ecdsa|dsa)"
    r"|\.keygen_secrets(?:/|$)"
    r"|credentials\.json"
    r"|service[-_]?account.*\.json"
    r"|[^/\s]+\.(?:pem|key|p12|pfx|jks|keystore)"
    r")$",
    re.IGNORECASE,
)

_CHAIN_SPLIT_RE = re.compile(r"\s*(?:&&|\|\||;|\|)\s*")


def _split_tokens(segment: str) -> list[str]:
    try:
        return shlex.split(segment, posix=True)
    except ValueError:
        return segment.strip().split()


def _strip_env_prefix(tokens: list[str]) -> list[str]:
    idx = 0
    while idx < len(tokens) and "=" in tokens[idx] and not tokens[idx].startswith("-"):
        idx += 1
    return tokens[idx:]


def _inspect_git_command(tokens: list[str]) -> Optional[dict[str, str]]:
    if not tokens or tokens[0] != "git":
        return None

    # Skip global git flags like: git -C /path <subcommand>
    idx = 1
    while idx < len(tokens) and tokens[idx].startswith("-"):
        flag = tokens[idx]
        idx += 2 if flag in ("-C", "-c", "--git-dir", "--work-tree") else 1
    if idx >= len(tokens):
        return None

    subcmd = tokens[idx]
    rest = tokens[idx + 1 :]

    if subcmd == "add":
        for arg in rest:
            if arg.startswith("-"):
                continue
            if _SECRET_BASENAME_RE.search(arg.replace("\\", "/")):
                return {
                    "decision": "deny",
                    "reason": (
                        f"安全门禁拦截：禁止将疑似凭据或私钥文件 `{arg}` 加入 Git 暂存区。"
                        "请先将其加入 `.gitignore`，切勿提交至版本库。"
                    ),
                }

    elif subcmd == "push":
        has_force = any(
            a in ("-f", "--force") or a.startswith("--force=") for a in rest
        )
        deletes_tag = any(
            a.startswith(":refs/tags/") for a in rest
        ) or ("--delete" in rest and any("v" in a or "tags" in a for a in rest))
        if has_force:
            return {
                "decision": "force_ask",
                "reason": "检测到 `git push --force / -f` 强推操作，可能覆盖远端历史，需要你显式确认。",
            }
        if deletes_tag:
            return {
                "decision": "force_ask",
                "reason": "检测到删除远端 Git Tag 操作，可能影响已有发版记录，需要你显式确认。",
            }

    elif subcmd == "reset":
        if "--hard" in rest:
            return {
                "decision": "force_ask",
                "reason": "检测到 `git reset --hard`，将永久丢弃未提交改动，需要你显式确认。",
            }

    elif subcmd == "clean":
        has_force = any(
            a == "--force" or (a.startswith("-") and not a.startswith("--") and "f" in a)
            for a in rest
        )
        if has_force:
            return {
                "decision": "force_ask",
                "reason": "检测到 `git clean -f`，将永久删除未跟踪文件，需要你显式确认。",
            }

    elif subcmd == "branch":
        if "-D" in rest and any(b in ("main", "master") for b in rest):
            return {
                "decision": "force_ask",
                "reason": "检测到强制删除主干分支 (`main`/`master`)，需要你显式确认。",
            }

    return None


def evaluate_command_line(command_line: str) -> dict[str, str]:
    if not command_line or "git" not in command_line:
        return {}
    # Order of precedence: deny beats force_ask
    pending_ask: Optional[dict[str, str]] = None
    for segment in _CHAIN_SPLIT_RE.split(command_line):
        tokens = _strip_env_prefix(_split_tokens(segment))
        verdict = _inspect_git_command(tokens)
        if not verdict:
            continue
        if verdict.get("decision") == "deny":
            return verdict
        if pending_ask is None:
            pending_ask = verdict
    return pending_ask or {}


def main() -> int:
    try:
        raw = sys.stdin.read()
        if not raw.strip():
            print("{}")
            return 0
        payload = json.loads(raw)
        tool_call = payload.get("toolCall") or {}
        if tool_call.get("name") != "run_command":
            print("{}")
            return 0
        args = tool_call.get("args") or {}
        cmd = str(args.get("CommandLine") or args.get("commandLine") or "")
        result = evaluate_command_line(cmd)
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except Exception:
        # Fail open on malformed input so normal tool calls are never broken
        print("{}")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
