#!/usr/bin/env bash
# ==============================================================================
# campus-counselor-agent-h5 (SUET) — Linux 一键部署与运维管理脚本
#
# 目标：全新 Linux 服务器 `git clone` 后，直接执行 `./deploy.sh` 或 `sh deploy.sh`，
# 通过几轮问答即可完成环境检测、缺失组件补齐、域名绑定与 HTTPS 配置、防火墙放行、
# 启动健康检查以及后续一键拉取 GitHub 更新。
# ==============================================================================

# 兼容通过 `sh deploy.sh`（dash/ash 或 POSIX 模式 bash）误调用：自动无缝切换到 bash
if [ -z "${BASH_VERSION:-}" ] || [ -n "${POSIXLY_CORRECT:-}" ]; then
  if ! command -v bash >/dev/null 2>&1; then
    if [ "$(id -u)" -eq 0 ] && command -v apk >/dev/null 2>&1; then
      echo "[INFO] 检测到 Alpine 缺少 bash，自动安装 bash..."
      apk add --no-cache bash >/dev/null && exec bash "$0" "$@"
    fi
    echo "[ERROR] 本脚本需要 bash 运行，请先安装 bash（例如：apt install -y bash / dnf install -y bash / apk add --no-cache bash）。" >&2
    exit 1
  fi
  exec bash "$0" "$@"
fi

set -Eeuo pipefail
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

# ==============================================================================
# 全局常量与运行上下文
# ==============================================================================
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$SCRIPT_DIR"
ENV_FILE="$REPO_DIR/.env"
ENV_EXAMPLE_FILE="$REPO_DIR/.env.example"
DEPLOY_META_FILE="$REPO_DIR/.env.deploy"
SERVICE_NAME="suet-campus-assistant"
SYSTEMD_UNIT_PATH="/etc/systemd/system/${SERVICE_NAME}.service"
APP_CONTAINER_NAME="suet-campus-assistant"
CADDY_CONTAINER_NAME="suet-campus-caddy"
NATIVE_LOG_DIR="$REPO_DIR/logs"
NATIVE_PID_FILE="$NATIVE_LOG_DIR/app.pid"
NATIVE_LOG_FILE="$NATIVE_LOG_DIR/app.log"
CHINA_NPM_REGISTRY="https://registry.npmmirror.com"
NODE_MAJOR_REQUIRED=20
NODE_INSTALL_MAJOR=22

# CLI 开关与预设参数
ACTION=""
NON_INTERACTIVE=0
DRY_RUN=0
ASSUME_YES=0
ARG_DEPLOY_MODE=""
ARG_NETWORK_REGION=""
ARG_ACCESS_MODE=""
ARG_DOMAIN=""
ARG_PORT=""
ARG_ADMIN_PASSWORD=""
ARG_DISABLE_ADMIN_AUTH=0
ARG_PROXY_ENGINE=""
ARG_LLM_PRESET=""
ARG_LLM_API_KEY=""
ARG_LLM_BASE_URL=""
ARG_LLM_MODEL=""
ARG_LLM_PROVIDER_NAME=""

# 环境检测状态
OS_KERNEL=""
DISTRO_ID="unknown"
DISTRO_NAME="Linux"
DISTRO_VERSION=""
PKG_MANAGER="unknown"
CPU_ARCH=""
NODE_ARCH=""
TOTAL_RAM_MB=0
TOTAL_SWAP_MB=0
FREE_DISK_MB=0
IS_ROOT=0
SUDO_CMD=""
HAS_SYSTEMD=0
HAS_DOCKER=0
DOCKER_RUNNING=0
DOCKER_COMPOSE_STYLE="none"   # plugin | legacy | none
HAS_NODE=0
NODE_VERSION_RAW=""
NODE_MAJOR=0
HAS_CADDY=0
HAS_NGINX=0
FIREWALL_TYPE="none"          # ufw | firewalld | none
PUBLIC_IP=""

# 本次部署配置状态
CFG_NETWORK_REGION="overseas" # china | overseas
CFG_DEPLOY_MODE="docker"      # docker | native
CFG_ACCESS_MODE="ip"          # domain | ip | local
CFG_DOMAIN=""
CFG_PUBLIC_PORT="3001"
CFG_APP_BIND_PREFIX=""
CFG_HOST="127.0.0.1"
CFG_CORS_ORIGINS=""
CFG_NPM_REGISTRY=""
CFG_PROXY_ENGINE="none"       # caddy-docker | caddy-host | nginx-host | none
CFG_PRIVACY_SECRET=""
CFG_ADMIN_PASSWORD=""
CFG_ADMIN_AUTH_DISABLE="false"
CFG_ADMIN_PASSWORD_FRESH=0
CFG_LLM_API_KEY=""
CFG_LLM_BASE_URL=""
CFG_LLM_MODEL=""
CFG_LLM_PROVIDER_NAME=""
CFG_CONFIGURE_LLM=0
CFG_SETUP_SWAP=0
CFG_OPEN_FIREWALL=0

# ==============================================================================
# 终端样式与输出辅助
# ==============================================================================
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  C_RESET=$'\033[0m'
  C_BOLD=$'\033[1m'
  C_DIM=$'\033[2m'
  C_RED=$'\033[31m'
  C_GREEN=$'\033[32m'
  C_YELLOW=$'\033[33m'
  C_BLUE=$'\033[34m'
  C_CYAN=$'\033[36m'
else
  C_RESET=""
  C_BOLD=""
  C_DIM=""
  C_RED=""
  C_GREEN=""
  C_YELLOW=""
  C_BLUE=""
  C_CYAN=""
fi

hr() {
  printf '%s\n' "${C_DIM}----------------------------------------------------------------${C_RESET}"
}

log_info() {
  printf '%s[INFO]%s %s\n' "$C_BLUE" "$C_RESET" "$*"
}

log_ok() {
  printf '%s[ OK ]%s %s\n' "$C_GREEN" "$C_RESET" "$*"
}

log_warn() {
  printf '%s[WARN]%s %s\n' "$C_YELLOW" "$C_RESET" "$*"
}

log_err() {
  printf '%s[FAIL]%s %s\n' "$C_RED" "$C_RESET" "$*" >&2
}

log_step() {
  printf '\n%s==> %s%s\n' "${C_BOLD}${C_CYAN}" "$*" "$C_RESET"
}

die() {
  log_err "$*"
  exit 1
}

# ==============================================================================
# 安全校验与基础工具函数
# ==============================================================================
command_exists() {
  command -v "$1" >/dev/null 2>&1
}

run_root() {
  if [ "$DRY_RUN" -eq 1 ]; then
    log_info "[dry-run] root> $*"
    return 0
  fi
  if [ "$IS_ROOT" -eq 1 ]; then
    "$@"
  elif [ -n "$SUDO_CMD" ]; then
    "$SUDO_CMD" "$@"
  else
    die "此操作需要 root 或 sudo 权限：$*"
  fi
}

run_cmd() {
  if [ "$DRY_RUN" -eq 1 ]; then
    log_info "[dry-run] $*"
    return 0
  fi
  "$@"
}

run_docker() {
  if [ "$DRY_RUN" -eq 1 ]; then
    log_info "[dry-run] docker $*"
    return 0
  fi
  if docker info >/dev/null 2>&1; then
    docker "$@"
  elif [ "$IS_ROOT" -eq 1 ]; then
    docker "$@"
  elif [ -n "$SUDO_CMD" ]; then
    "$SUDO_CMD" docker "$@"
  else
    docker "$@"
  fi
}

run_compose() {
  if [ "$DRY_RUN" -eq 1 ]; then
    log_info "[dry-run] docker compose $*"
    return 0
  fi
  if [ "$DOCKER_COMPOSE_STYLE" = "plugin" ]; then
    run_docker compose "$@"
  elif [ "$DOCKER_COMPOSE_STYLE" = "legacy" ]; then
    if docker info >/dev/null 2>&1 || [ "$IS_ROOT" -eq 1 ]; then
      docker-compose "$@"
    elif [ -n "$SUDO_CMD" ]; then
      "$SUDO_CMD" docker-compose "$@"
    else
      docker-compose "$@"
    fi
  else
    die "未检测到可用的 docker compose 命令。"
  fi
}

sanitize_domain() {
  local raw="${1:-}"
  raw="$(printf '%s' "$raw" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
  raw="${raw#http://}"
  raw="${raw#https://}"
  raw="${raw%%/*}"
  raw="${raw%%:*}"
  printf '%s' "$raw"
}

is_valid_domain() {
  local d="${1:-}"
  [ -n "$d" ] && [ "${#d}" -le 253 ] || return 1
  [[ "$d" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$ ]]
}

is_valid_port() {
  local p="${1:-}"
  [[ "$p" =~ ^[0-9]+$ ]] || return 1
  [ "$p" -ge 1 ] && [ "$p" -le 65535 ]
}

is_valid_http_url() {
  local u="${1:-}"
  [[ "$u" =~ ^https?://[^[:space:]]+$ ]]
}

generate_hex_secret() {
  local bytes="${1:-32}"
  if command_exists openssl; then
    openssl rand -hex "$bytes"
  elif command_exists node; then
    node -e "process.stdout.write(require('node:crypto').randomBytes(${bytes}).toString('hex'))"
  elif command_exists python3; then
    python3 -c "import secrets; print(secrets.token_hex(${bytes}), end='')"
  elif [ -r /dev/urandom ]; then
    LC_ALL=C tr -dc '0-9a-f' </dev/urandom | head -c $((bytes * 2))
  else
    die "无法生成安全随机密钥（缺少 openssl / node / python3 / /dev/urandom）。"
  fi
}

generate_strong_password() {
  # 使用字母与数字组成高熵 18 位口令，避免在 shell/.env 中出现转义歧义
  if command_exists openssl; then
    openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | head -c 18
  elif command_exists node; then
    node -e "process.stdout.write(require('node:crypto').randomBytes(18).toString('base64').replace(/[^A-Za-z0-9]/g,'').slice(0,18))"
  elif [ -r /dev/urandom ]; then
    LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 18
  else
    generate_hex_secret 10
  fi
}

mask_secret_display() {
  local val="${1:-}"
  local len="${#val}"
  if [ "$len" -eq 0 ]; then
    printf '（未设置）'
  elif [ "$len" -le 8 ]; then
    printf '%s****' "${val:0:2}"
  else
    printf '%s****%s' "${val:0:4}" "${val: -4}"
  fi
}

# ==============================================================================
# 安全 .env 读写（永不 source .env，防止特殊字符/中文空格触发命令执行）
# ==============================================================================
env_get() {
  local file="$1"
  local key="$2"
  [ -f "$file" ] || return 0
  local line val=""
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    case "$line" in
      "${key}="*)
        val="${line#*=}"
        ;;
    esac
  done <"$file"

  if [ "${#val}" -ge 2 ]; then
    if [[ "$val" == \"*\" ]]; then
      val="${val:1:${#val}-2}"
      val="${val//\\\"/\"}"
      val="${val//\\\$/\$}"
      val="${val//\\\\/\\}"
    elif [[ "$val" == \'*\' ]]; then
      val="${val:1:${#val}-2}"
    fi
  fi
  printf '%s' "$val"
}

format_env_value() {
  local val="${1:-}"
  if [ -z "$val" ]; then
    printf ''
    return 0
  fi
  # 纯安全字符不加引号，兼容 dotenv 与 Docker Compose
  if [[ "$val" =~ ^[A-Za-z0-9_./:@+-]+$ ]]; then
    printf '%s' "$val"
    return 0
  fi
  # 包含空格、中文、括号、$ 或特殊符号时：
  # 无单引号则用单引号包裹（dotenv v16 / Docker Compose v2 / systemd 均按字面量解析，$ 不会被插值）
  if [[ "$val" != *"'"* ]]; then
    printf "'%s'" "$val"
    return 0
  fi
  # 含单引号时改用双引号并转义反斜杠与双引号
  local escaped="$val"
  escaped="${escaped//\\/\\\\}"
  escaped="${escaped//\"/\\\"}"
  printf '"%s"' "$escaped"
}

write_env_kv_file() {
  local target_file="$1"
  local template_file="$2"
  shift 2
  # 剩余参数格式为 KEY=VALUE（仅更新指定键，保留文件原有注释和其他自定义变量）
  local keys=()
  local vals=()
  local pair k v
  for pair in "$@"; do
    k="${pair%%=*}"
    v="${pair#*=}"
    keys+=("$k")
    vals+=("$v")
  done

  local src_file=""
  if [ -f "$target_file" ]; then
    src_file="$target_file"
  elif [ -n "$template_file" ] && [ -f "$template_file" ]; then
    src_file="$template_file"
  fi

  local tmp_file
  tmp_file="$(mktemp "${target_file}.tmp.XXXXXX")"
  chmod 600 "$tmp_file"

  local seen=()
  local idx found line out_val
  for ((idx = 0; idx < ${#keys[@]}; idx++)); do
    seen+=("0")
  done

  if [ -n "$src_file" ]; then
    while IFS= read -r line || [ -n "$line" ]; do
      line="${line%$'\r'}"
      found=0
      for ((idx = 0; idx < ${#keys[@]}; idx++)); do
        if [[ "$line" == "${keys[$idx]}="* ]]; then
          if [ "${seen[$idx]}" -eq 0 ]; then
            out_val="$(format_env_value "${vals[$idx]}")"
            printf '%s=%s\n' "${keys[$idx]}" "$out_val" >>"$tmp_file"
            seen[$idx]="1"
          fi
          found=1
          break
        fi
      done
      if [ "$found" -eq 0 ]; then
        printf '%s\n' "$line" >>"$tmp_file"
      fi
    done <"$src_file"
  fi

  for ((idx = 0; idx < ${#keys[@]}; idx++)); do
    if [ "${seen[$idx]}" -eq 0 ]; then
      out_val="$(format_env_value "${vals[$idx]}")"
      printf '%s=%s\n' "${keys[$idx]}" "$out_val" >>"$tmp_file"
    fi
  done

  if [ -f "$target_file" ] && ! cmp -s "$target_file" "$tmp_file" 2>/dev/null; then
    local backup_file="${target_file}.bak.$(date +%Y%m%d-%H%M%S)"
    cp "$target_file" "$backup_file"
    chmod 600 "$backup_file" 2>/dev/null || true
    log_info "已备份原配置至 $(basename "$backup_file")"
  fi

  mv "$tmp_file" "$target_file"
  chmod 600 "$target_file" 2>/dev/null || true
}

# ==============================================================================
# 交互式问答工具
# ==============================================================================
prompt_input() {
  local prompt_text="$1"
  local default_val="${2:-}"
  local ans=""
  if [ "$NON_INTERACTIVE" -eq 1 ]; then
    printf '%s' "$default_val"
    return 0
  fi
  if [ -n "$default_val" ]; then
    printf '%s [%s]: ' "$prompt_text" "$default_val" >&2
  else
    printf '%s: ' "$prompt_text" >&2
  fi
  IFS= read -r ans || true
  ans="${ans%$'\r'}"
  if [ -z "$ans" ]; then
    printf '%s' "$default_val"
  else
    printf '%s' "$ans"
  fi
}

prompt_secret() {
  local prompt_text="$1"
  local ans=""
  if [ "$NON_INTERACTIVE" -eq 1 ]; then
    printf ''
    return 0
  fi
  printf '%s（输入时不回显）: ' "$prompt_text" >&2
  IFS= read -r -s ans || true
  printf '\n' >&2
  ans="${ans%$'\r'}"
  printf '%s' "$ans"
}

prompt_confirm() {
  local prompt_text="$1"
  local default_yn="${2:-Y}" # Y or N
  if [ "$NON_INTERACTIVE" -eq 1 ] || [ "$ASSUME_YES" -eq 1 ]; then
    [ "$default_yn" = "Y" ] && return 0 || return 1
  fi
  local hint="[Y/n]"
  [ "$default_yn" = "N" ] && hint="[y/N]"
  local ans=""
  while true; do
    printf '%s %s: ' "$prompt_text" "$hint" >&2
    IFS= read -r ans || true
    ans="$(printf '%s' "${ans%$'\r'}" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
    if [ -z "$ans" ]; then
      [ "$default_yn" = "Y" ] && return 0 || return 1
    fi
    case "$ans" in
      y|yes) return 0 ;;
      n|no) return 1 ;;
      *) printf '请输入 y 或 n。\n' >&2 ;;
    esac
  done
}

# ==============================================================================
# 服务器环境全面诊断
# ==============================================================================
detect_system_env() {
  OS_KERNEL="$(uname -s 2>/dev/null || printf 'Unknown')"
  CPU_ARCH="$(uname -m 2>/dev/null || printf 'x86_64')"
  case "$CPU_ARCH" in
    x86_64|amd64) NODE_ARCH="x64" ;;
    aarch64|arm64) NODE_ARCH="arm64" ;;
    armv7l|armv7) NODE_ARCH="armv7l" ;;
    *) NODE_ARCH="" ;;
  esac

  if [ -r /etc/os-release ]; then
    # 安全解析，避免 source 不可信文件
    DISTRO_ID="$(awk -F= '/^ID=/{gsub(/"/, "", $2); print tolower($2); exit}' /etc/os-release)"
    DISTRO_NAME="$(awk -F= '/^PRETTY_NAME=/{gsub(/"/, "", $2); print $2; exit}' /etc/os-release)"
    DISTRO_VERSION="$(awk -F= '/^VERSION_ID=/{gsub(/"/, "", $2); print $2; exit}' /etc/os-release)"
  elif [ "$OS_KERNEL" = "Darwin" ]; then
    DISTRO_ID="macos"
    DISTRO_NAME="macOS $(sw_vers -productVersion 2>/dev/null || true)"
  fi

  if command_exists apt-get; then
    PKG_MANAGER="apt"
  elif command_exists dnf; then
    PKG_MANAGER="dnf"
  elif command_exists yum; then
    PKG_MANAGER="yum"
  elif command_exists apk; then
    PKG_MANAGER="apk"
  elif command_exists pacman; then
    PKG_MANAGER="pacman"
  elif command_exists zypper; then
    PKG_MANAGER="zypper"
  else
    PKG_MANAGER="unknown"
  fi

  if [ "$(id -u)" -eq 0 ]; then
    IS_ROOT=1
    SUDO_CMD=""
  elif command_exists sudo; then
    IS_ROOT=0
    SUDO_CMD="sudo"
  else
    IS_ROOT=0
    SUDO_CMD=""
  fi

  if [ -r /proc/meminfo ]; then
    local mem_kb swap_kb
    mem_kb="$(awk '/^MemTotal:/{print $2; exit}' /proc/meminfo 2>/dev/null || echo 0)"
    swap_kb="$(awk '/^SwapTotal:/{print $2; exit}' /proc/meminfo 2>/dev/null || echo 0)"
    TOTAL_RAM_MB=$(( ${mem_kb:-0} / 1024 ))
    TOTAL_SWAP_MB=$(( ${swap_kb:-0} / 1024 ))
  elif [ "$OS_KERNEL" = "Darwin" ] && command_exists sysctl; then
    local mem_bytes
    mem_bytes="$(sysctl -n hw.memsize 2>/dev/null || echo 0)"
    TOTAL_RAM_MB=$(( ${mem_bytes:-0} / 1024 / 1024 ))
  fi

  local df_kb
  df_kb="$(df -Pk "$REPO_DIR" 2>/dev/null | awk 'NR==2{print $4}' || echo 0)"
  FREE_DISK_MB=$(( ${df_kb:-0} / 1024 ))

  if [ -d /run/systemd/system ] && command_exists systemctl; then
    HAS_SYSTEMD=1
  else
    HAS_SYSTEMD=0
  fi

  if command_exists docker; then
    HAS_DOCKER=1
    if docker info >/dev/null 2>&1 || ([ -n "$SUDO_CMD" ] && "$SUDO_CMD" -n docker info >/dev/null 2>&1); then
      DOCKER_RUNNING=1
    else
      DOCKER_RUNNING=0
    fi
    if docker compose version >/dev/null 2>&1 || ([ -n "$SUDO_CMD" ] && "$SUDO_CMD" -n docker compose version >/dev/null 2>&1); then
      DOCKER_COMPOSE_STYLE="plugin"
    elif command_exists docker-compose; then
      DOCKER_COMPOSE_STYLE="legacy"
    else
      DOCKER_COMPOSE_STYLE="none"
    fi
  else
    HAS_DOCKER=0
    DOCKER_RUNNING=0
    DOCKER_COMPOSE_STYLE="none"
  fi

  if command_exists node; then
    HAS_NODE=1
    NODE_VERSION_RAW="$(node -v 2>/dev/null || true)"
    NODE_MAJOR="$(printf '%s' "$NODE_VERSION_RAW" | sed -E 's/^v([0-9]+).*/\1/' || echo 0)"
    [[ "$NODE_MAJOR" =~ ^[0-9]+$ ]] || NODE_MAJOR=0
  else
    HAS_NODE=0
    NODE_VERSION_RAW=""
    NODE_MAJOR=0
  fi

  command_exists caddy && HAS_CADDY=1 || HAS_CADDY=0
  command_exists nginx && HAS_NGINX=1 || HAS_NGINX=0

  FIREWALL_TYPE="none"
  if command_exists ufw && (ufw status 2>/dev/null | grep -qi "Status: active" || ([ -n "$SUDO_CMD" ] && "$SUDO_CMD" -n ufw status 2>/dev/null | grep -qi "Status: active")); then
    FIREWALL_TYPE="ufw"
  elif command_exists firewall-cmd && (firewall-cmd --state 2>/dev/null | grep -qi "running" || ([ -n "$SUDO_CMD" ] && "$SUDO_CMD" -n firewall-cmd --state 2>/dev/null | grep -qi "running")); then
    FIREWALL_TYPE="firewalld"
  fi
}

detect_public_ip() {
  [ -n "$PUBLIC_IP" ] && return 0
  if [ "$DRY_RUN" -eq 1 ]; then
    PUBLIC_IP="127.0.0.1"
    return 0
  fi
  local url ip=""
  for url in "https://api.ipify.org" "https://ip.sb" "https://ifconfig.me" "https://4.ipw.cn"; do
    if command_exists curl; then
      ip="$(curl -4 -fsS --connect-timeout 2 --max-time 3 "$url" 2>/dev/null | tr -d '[:space:]' || true)"
    elif command_exists wget; then
      ip="$(wget -4 -qO- --timeout=3 "$url" 2>/dev/null | tr -d '[:space:]' || true)"
    else
      return 0
    fi
    if [[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      PUBLIC_IP="$ip"
      return 0
    fi
  done
}

resolve_domain_ips() {
  local domain="$1"
  local ips=""
  if command_exists dig; then
    ips="$(dig +short +time=2 +tries=1 A "$domain" 2>/dev/null | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' | sort -u | tr '\n' ' ' || true)"
  fi
  if [ -z "$ips" ] && command_exists getent; then
    ips="$(getent ahostsv4 "$domain" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ' || true)"
  fi
  if [ -z "$ips" ] && command_exists host; then
    ips="$(host -W 2 -t A "$domain" 2>/dev/null | awk '/has address/{print $4}' | sort -u | tr '\n' ' ' || true)"
  fi
  if [ -z "$ips" ] && command_exists python3; then
    ips="$(python3 -c "import socket,sys; print(' '.join(sorted({r[4][0] for r in socket.getaddrinfo(sys.argv[1], None, socket.AF_INET)})))" "$domain" 2>/dev/null || true)"
  fi
  printf '%s' "${ips% }"
}

# 返回占用指定 TCP 端口的进程摘要；空闲时返回空字符串
port_owner_info() {
  local port="$1"
  local info=""
  if command_exists ss; then
    info="$(ss -H -ltnp "sport = :${port}" 2>/dev/null | head -n 1 || true)"
    if [ -z "$info" ] && [ -n "$SUDO_CMD" ]; then
      info="$("$SUDO_CMD" -n ss -H -ltnp "sport = :${port}" 2>/dev/null | head -n 1 || true)"
    fi
  elif command_exists lsof; then
    info="$(lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | awk 'NR==2{print $1 " (pid=" $2 ")"}' || true)"
  elif command_exists netstat; then
    info="$(netstat -tlnp 2>/dev/null | awk -v p=":${port}" '$4 ~ p"$" {print $7; exit}' || true)"
  fi
  printf '%s' "$info"
}

# 返回端口状态短标签（空闲 / 已占用）
port_status_label() {
  local owner
  owner="$(port_owner_info "$1")"
  if [ -n "$owner" ]; then
    printf '已占用'
  else
    printf '空闲'
  fi
}

is_port_owned_by_self() {
  local port="$1"
  local owner="$2"
  [ -z "$owner" ] && return 1
  if [ "$HAS_DOCKER" -eq 1 ] && [ "$DOCKER_RUNNING" -eq 1 ]; then
    local self_ports=""
    self_ports="$(run_docker ps --filter "name=^/${APP_CONTAINER_NAME}$" --filter "name=^/${CADDY_CONTAINER_NAME}$" --format '{{.Ports}}' 2>/dev/null || true)"
    if printf '%s' "$self_ports" | grep -qE "(^|[^0-9]):${port}->"; then
      return 0
    fi
  fi
  if [ "$HAS_SYSTEMD" -eq 1 ] && systemctl is-active --quiet "$SERVICE_NAME" 2>/dev/null; then
    local main_pid
    main_pid="$(systemctl show -p MainPID --value "$SERVICE_NAME" 2>/dev/null || true)"
    if [ -n "$main_pid" ] && [ "$main_pid" != "0" ] && printf '%s' "$owner" | grep -q "pid=${main_pid}"; then
      return 0
    fi
  fi
  if [ -f "$NATIVE_PID_FILE" ]; then
    local bg_pid
    bg_pid="$(tr -d '[:space:]' <"$NATIVE_PID_FILE" 2>/dev/null || true)"
    if [ -n "$bg_pid" ] && printf '%s' "$owner" | grep -q "pid=${bg_pid}"; then
      return 0
    fi
  fi
  return 1
}

# ==============================================================================
# 自动补齐缺失系统依赖、Swap、Docker、Node.js、Caddy 与防火墙
# ==============================================================================
pkg_install() {
  local pkgs=("$@")
  [ "${#pkgs[@]}" -eq 0 ] && return 0
  log_info "安装系统软件包：${pkgs[*]}"
  case "$PKG_MANAGER" in
    apt)
      run_root env DEBIAN_FRONTEND=noninteractive apt-get update -y -qq
      run_root env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${pkgs[@]}"
      ;;
    dnf)
      run_root dnf install -y -q "${pkgs[@]}"
      ;;
    yum)
      run_root yum install -y -q "${pkgs[@]}"
      ;;
    apk)
      run_root apk add --no-cache "${pkgs[@]}"
      ;;
    pacman)
      run_root pacman -Sy --noconfirm --needed "${pkgs[@]}"
      ;;
    zypper)
      run_root zypper --non-interactive install "${pkgs[@]}"
      ;;
    *)
      die "未能识别当前系统的包管理器，请手动安装：${pkgs[*]}"
      ;;
  esac
}

ensure_base_tools() {
  local missing=()
  command_exists curl || missing+=("curl")
  command_exists git || missing+=("git")
  command_exists openssl || missing+=("openssl")
  command_exists tar || missing+=("tar")
  command_exists gzip || missing+=("gzip")

  if ! command_exists ss && ! command_exists lsof && ! command_exists netstat; then
    case "$PKG_MANAGER" in
      apt|dnf|yum|apk|pacman|zypper) missing+=("iproute2") ;;
    esac
  fi

  if [ "${#missing[@]}" -eq 0 ]; then
    log_ok "基础系统工具齐全（curl / git / openssl / tar）"
    return 0
  fi

  log_step "补齐缺失的基础系统工具：${missing[*]}"
  if [ "$PKG_MANAGER" = "apt" ]; then
    missing+=("ca-certificates" "gnupg")
  elif [ "$PKG_MANAGER" = "dnf" ] || [ "$PKG_MANAGER" = "yum" ] || [ "$PKG_MANAGER" = "apk" ]; then
    missing+=("ca-certificates")
  fi
  pkg_install "${missing[@]}"
  log_ok "基础工具补齐完成"
}

setup_swap_2gb() {
  [ "$CFG_SETUP_SWAP" -eq 1 ] || return 0
  if [ "$OS_KERNEL" != "Linux" ]; then
    log_warn "非 Linux 系统，跳过 Swap 创建。"
    return 0
  fi
  if [ -f /swapfile ]; then
    log_info "/swapfile 已存在，跳过重复创建。"
    return 0
  fi
  log_step "创建 2GB 虚拟内存 (/swapfile) 防止低配主机编译 OOM"
  if command_exists fallocate; then
    run_root fallocate -l 2G /swapfile || run_root dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  else
    run_root dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  fi
  run_root chmod 600 /swapfile
  run_root mkswap /swapfile >/dev/null
  run_root swapon /swapfile
  if [ "$DRY_RUN" -eq 0 ] && ! grep -q '^/swapfile ' /etc/fstab 2>/dev/null; then
    printf '/swapfile none swap sw 0 0\n' | run_root tee -a /etc/fstab >/dev/null
  fi
  log_ok "已启用 2GB Swap 虚拟内存并写入 /etc/fstab"
}

configure_docker_china_mirrors() {
  [ "$CFG_NETWORK_REGION" = "china" ] || return 0
  [ "$OS_KERNEL" = "Linux" ] || return 0
  log_info "配置国内 Docker 镜像加速源（/etc/docker/daemon.json，保留已有字段）"
  if [ "$DRY_RUN" -eq 1 ]; then
    log_info "[dry-run] 合并 registry-mirrors 至 /etc/docker/daemon.json 并重载 dockerd"
    return 0
  fi

  run_root mkdir -p /etc/docker
  local daemon_json="/etc/docker/daemon.json"
  local tmp_json
  tmp_json="$(mktemp)"

  if [ -f "$daemon_json" ]; then
    run_root cp "$daemon_json" "${daemon_json}.bak.$(date +%Y%m%d-%H%M%S)"
  fi

  local updated=0
  if command_exists python3; then
    python3 - "$daemon_json" "$tmp_json" <<'PYEOF'
import json, os, sys
src, dst = sys.argv[1], sys.argv[2]
data = {}
if os.path.isfile(src):
    try:
        with open(src, "r", encoding="utf-8") as f:
            loaded = json.load(f)
            if isinstance(loaded, dict):
                data = loaded
    except Exception:
        data = {}
mirrors = data.get("registry-mirrors")
if not isinstance(mirrors, list):
    mirrors = []
for m in [
    "https://docker.1ms.run",
    "https://docker.xuanyuan.me",
    "https://docker.m.daocloud.io",
]:
    if m not in mirrors:
        mirrors.append(m)
data["registry-mirrors"] = mirrors
with open(dst, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
    f.write("\n")
PYEOF
    updated=1
  elif [ ! -s "$daemon_json" ]; then
    cat >"$tmp_json" <<'EOF'
{
  "registry-mirrors": [
    "https://docker.1ms.run",
    "https://docker.xuanyuan.me",
    "https://docker.m.daocloud.io"
  ]
}
EOF
    updated=1
  else
    log_warn "检测到已有 /etc/docker/daemon.json 且未安装 python3，为避免覆盖现有配置已跳过自动合并。"
  fi

  if [ "$updated" -eq 1 ]; then
    if ! [ -f "$daemon_json" ] || ! cmp -s "$daemon_json" "$tmp_json" 2>/dev/null; then
      run_root cp "$tmp_json" "$daemon_json"
      run_root chmod 644 "$daemon_json"
      if [ "$HAS_SYSTEMD" -eq 1 ]; then
        run_root systemctl daemon-reload 2>/dev/null || true
        run_root systemctl restart docker 2>/dev/null || true
      elif command_exists service; then
        run_root service docker restart 2>/dev/null || true
      fi
      log_ok "已更新 Docker 镜像加速配置并重载 Docker 服务"
    fi
  fi
  rm -f "$tmp_json"
}

ensure_docker_ready() {
  if [ "$OS_KERNEL" != "Linux" ] && [ "$DRY_RUN" -eq 0 ]; then
    die "Docker 自动安装仅面向 Linux 服务器。"
  fi

  if [ "$HAS_DOCKER" -eq 0 ]; then
    log_step "未检测到 Docker，开始自动安装 Docker Engine 与 Compose 插件"
    if [ "$PKG_MANAGER" = "apk" ]; then
      pkg_install docker docker-cli-compose
    elif [ "$PKG_MANAGER" = "pacman" ]; then
      pkg_install docker docker-compose
    else
      local install_script
      install_script="$(mktemp)"
      if [ "$CFG_NETWORK_REGION" = "china" ]; then
        log_info "使用国内镜像源安装 Docker（get.docker.com --mirror Aliyun）"
        if ! run_cmd curl -fsSL --connect-timeout 10 --max-time 60 "https://get.docker.com" -o "$install_script"; then
          run_cmd curl -fsSL --connect-timeout 10 --max-time 60 "https://mirrors.aliyun.com/docker-ce/linux/docker-ce-install.sh" -o "$install_script" || true
        fi
        if [ "$DRY_RUN" -eq 0 ] && [ -s "$install_script" ]; then
          run_root sh "$install_script" --mirror Aliyun
        elif [ "$DRY_RUN" -eq 1 ]; then
          log_info "[dry-run] sh get-docker.sh --mirror Aliyun"
        else
          rm -f "$install_script"
          die "下载 Docker 安装脚本失败，请检查网络连通性，或改选「原生 Node.js 部署」。"
        fi
      else
        run_cmd curl -fsSL --connect-timeout 10 --max-time 60 "https://get.docker.com" -o "$install_script"
        if [ "$DRY_RUN" -eq 0 ]; then
          run_root sh "$install_script"
        else
          log_info "[dry-run] sh get-docker.sh"
        fi
      fi
      rm -f "$install_script"
    fi
    HAS_DOCKER=1
    log_ok "Docker 安装完成"
  fi

  # 启动 Docker 守护进程
  if [ "$DOCKER_RUNNING" -eq 0 ]; then
    log_info "启动并设置 Docker 开机自启..."
    if [ "$HAS_SYSTEMD" -eq 1 ]; then
      run_root systemctl enable --now docker
    elif command_exists rc-service; then
      run_root rc-update add docker default 2>/dev/null || true
      run_root rc-service docker start
    elif command_exists service; then
      run_root service docker start
    fi
    DOCKER_RUNNING=1
  fi

  # 若当前是非 root 用户，自动尝试加入 docker 用户组（便于下次免 sudo）
  if [ "$IS_ROOT" -eq 0 ] && [ -n "${USER:-}" ] && ! id -nG "$USER" 2>/dev/null | grep -qw docker; then
    run_root usermod -aG docker "$USER" 2>/dev/null || true
  fi

  # 校验 docker compose v2 插件
  if [ "$DRY_RUN" -eq 0 ]; then
    if run_docker compose version >/dev/null 2>&1; then
      DOCKER_COMPOSE_STYLE="plugin"
    elif command_exists docker-compose; then
      DOCKER_COMPOSE_STYLE="legacy"
    else
      log_info "未检测到 docker compose 插件，尝试自动补装 docker-compose-plugin..."
      case "$PKG_MANAGER" in
        apt|dnf|yum) pkg_install docker-compose-plugin || true ;;
        apk) pkg_install docker-cli-compose || true ;;
        pacman) pkg_install docker-compose || true ;;
      esac
      if run_docker compose version >/dev/null 2>&1; then
        DOCKER_COMPOSE_STYLE="plugin"
      elif command_exists docker-compose; then
        DOCKER_COMPOSE_STYLE="legacy"
      else
        die "无法自动安装 docker compose 插件，请手动安装后重试，或选择「原生 Node.js 部署」。"
      fi
    fi
  else
    DOCKER_COMPOSE_STYLE="plugin"
  fi

  configure_docker_china_mirrors
  log_ok "Docker 运行环境就绪（compose 模式: ${DOCKER_COMPOSE_STYLE}）"
}

ensure_node_ready() {
  if [ "$HAS_NODE" -eq 1 ] && [ "$NODE_MAJOR" -ge "$NODE_MAJOR_REQUIRED" ] && command_exists npm; then
    log_ok "已检测到满足要求的 Node.js ${NODE_VERSION_RAW}"
    return 0
  fi

  log_step "未检测到 Node.js >= ${NODE_MAJOR_REQUIRED}（当前: ${NODE_VERSION_RAW:-未安装}），自动安装 Node.js ${NODE_INSTALL_MAJOR} LTS"
  if [ "$PKG_MANAGER" = "apk" ]; then
    pkg_install nodejs npm
  else
    [ -n "$NODE_ARCH" ] || die "暂不支持当前 CPU 架构 (${CPU_ARCH}) 自动下载 Node.js 二进制包，请手动安装 Node.js >= 20。"

    local base_url="https://nodejs.org/dist/latest-v${NODE_INSTALL_MAJOR}.x"
    if [ "$CFG_NETWORK_REGION" = "china" ]; then
      base_url="https://npmmirror.com/mirrors/node/latest-v${NODE_INSTALL_MAJOR}.x"
    fi

    if [ "$DRY_RUN" -eq 1 ]; then
      log_info "[dry-run] 从 ${base_url} 下载并校验 Node.js v${NODE_INSTALL_MAJOR} (${NODE_ARCH}) 至 /usr/local/lib/nodejs"
      HAS_NODE=1
      NODE_MAJOR=$NODE_INSTALL_MAJOR
      return 0
    fi

    local tmp_dir
    tmp_dir="$(mktemp -d)"
    local shasums_file="${tmp_dir}/SHASUMS256.txt"
    log_info "获取 Node.js ${NODE_INSTALL_MAJOR} LTS 校验清单：${base_url}/SHASUMS256.txt"
    curl -fsSL --connect-timeout 15 --max-time 60 "${base_url}/SHASUMS256.txt" -o "$shasums_file" \
      || { rm -rf "$tmp_dir"; die "下载 Node.js 版本清单失败，请检查网络。"; }

    local sha_line tarball_name expected_sha
    sha_line="$(awk -v arch="linux-${NODE_ARCH}.tar.gz" '$2 ~ ("^node-v[0-9.]+-" arch "$") {print $1 " " $2; exit}' "$shasums_file")"
    expected_sha="${sha_line%% *}"
    tarball_name="${sha_line#* }"
    [ "$sha_line" = "$expected_sha" ] && tarball_name=""
    if [ -z "${tarball_name:-}" ] || [ -z "${expected_sha:-}" ]; then
      rm -rf "$tmp_dir"
      die "未能从 SHASUMS256.txt 解析适合 linux-${NODE_ARCH} 的 Node.js 安装包。"
    fi

    local tarball_path="${tmp_dir}/${tarball_name}"
    log_info "正在下载 ${tarball_name} ..."
    curl -fL --connect-timeout 15 --max-time 300 "${base_url}/${tarball_name}" -o "$tarball_path" \
      || { rm -rf "$tmp_dir"; die "下载 ${tarball_name} 失败。"; }

    # 校验 SHA-256 完整性
    local actual_sha=""
    if command_exists sha256sum; then
      actual_sha="$(sha256sum "$tarball_path" | awk '{print $1}')"
    elif command_exists shasum; then
      actual_sha="$(shasum -a 256 "$tarball_path" | awk '{print $1}')"
    fi
    if [ -n "$actual_sha" ] && [ "$actual_sha" != "$expected_sha" ]; then
      rm -rf "$tmp_dir"
      die "Node.js 安装包 SHA-256 校验失败（预期 ${expected_sha}，实际 ${actual_sha}）！"
    fi
    log_ok "Node.js 安装包 SHA-256 校验通过"

    local install_base="/usr/local/lib/nodejs"
    local extracted_dir="${tarball_name%.tar.gz}"
    run_root mkdir -p "$install_base"
    run_root rm -rf "${install_base}/${extracted_dir}"
    run_root tar -xzf "$tarball_path" -C "$install_base"
    run_root ln -sfn "${install_base}/${extracted_dir}" "${install_base}/current"
    run_root ln -sfn "${install_base}/current/bin/node" /usr/local/bin/node
    run_root ln -sfn "${install_base}/current/bin/npm" /usr/local/bin/npm
    run_root ln -sfn "${install_base}/current/bin/npx" /usr/local/bin/npx
    rm -rf "$tmp_dir"
    export PATH="/usr/local/bin:$PATH"
  fi

  HAS_NODE=1
  NODE_VERSION_RAW="$(node -v 2>/dev/null || echo "v${NODE_INSTALL_MAJOR}")"
  NODE_MAJOR="$(printf '%s' "$NODE_VERSION_RAW" | sed -E 's/^v([0-9]+).*/\1/' || echo "$NODE_INSTALL_MAJOR")"
  log_ok "Node.js ${NODE_VERSION_RAW} 安装就绪"
}

ensure_host_caddy_ready() {
  if [ "$HAS_CADDY" -eq 1 ]; then
    log_ok "已检测到宿主机 Caddy"
    return 0
  fi

  log_step "未检测到 Caddy，开始自动安装 Caddy（用于自动申请 HTTPS 证书与 SSE 零缓冲反代）"
  case "$PKG_MANAGER" in
    apt)
      pkg_install debian-keyring debian-archive-keyring apt-transport-https curl
      if [ "$DRY_RUN" -eq 0 ]; then
        curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
          | run_root gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
        curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
          | run_root tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
      else
        log_info "[dry-run] 添加 Caddy 官方 apt 源"
      fi
      pkg_install caddy
      ;;
    dnf)
      pkg_install 'dnf-command(copr)' || true
      run_root dnf copr enable -y @caddy/caddy
      pkg_install caddy
      ;;
    yum)
      pkg_install yum-plugin-copr || true
      run_root yum copr enable -y @caddy/caddy
      pkg_install caddy
      ;;
    apk)
      pkg_install caddy
      ;;
    pacman)
      pkg_install caddy
      ;;
    *)
      die "当前系统不支持自动安装 Caddy，请先安装 Caddy 或改用已有 Nginx 反代。"
      ;;
  esac
  HAS_CADDY=1
  log_ok "Caddy 安装完成"
}

configure_host_caddy_site() {
  local domain="$1"
  local upstream_port="$2"
  log_step "写入 Caddy 自动 HTTPS 配置（${domain} -> 127.0.0.1:${upstream_port}）"

  local site_block
  site_block="$(cat <<EOF
# Managed by ${SERVICE_NAME} deploy.sh
${domain} {
  encode zstd gzip

  reverse_proxy 127.0.0.1:${upstream_port} {
    # Disable buffering so SSE streaming (/api/chat/stream) flushes token deltas immediately
    flush_interval -1
  }
}
EOF
)"

  if [ "$DRY_RUN" -eq 1 ]; then
    log_info "[dry-run] 生成 Caddy 配置：\n${site_block}"
    return 0
  fi

  run_root mkdir -p /etc/caddy/conf.d
  local site_file="/etc/caddy/conf.d/${SERVICE_NAME}.caddy"
  printf '%s\n' "$site_block" | run_root tee "$site_file" >/dev/null

  local main_caddyfile="/etc/caddy/Caddyfile"
  if [ ! -f "$main_caddyfile" ]; then
    printf 'import /etc/caddy/conf.d/*.caddy\n' | run_root tee "$main_caddyfile" >/dev/null
  elif grep -q '/usr/share/caddy' "$main_caddyfile" 2>/dev/null && ! grep -q '/etc/caddy/conf.d/\*.caddy' "$main_caddyfile" 2>/dev/null; then
    # 替换为干净的 conf.d 引入模式，避免默认欢迎页占用 :80
    run_root cp "$main_caddyfile" "${main_caddyfile}.bak.$(date +%Y%m%d-%H%M%S)"
    printf 'import /etc/caddy/conf.d/*.caddy\n' | run_root tee "$main_caddyfile" >/dev/null
  elif ! grep -q '/etc/caddy/conf.d/\*.caddy' "$main_caddyfile" 2>/dev/null; then
    run_root cp "$main_caddyfile" "${main_caddyfile}.bak.$(date +%Y%m%d-%H%M%S)"
    printf '\nimport /etc/caddy/conf.d/*.caddy\n' | run_root tee -a "$main_caddyfile" >/dev/null
  fi

  if ! run_root caddy validate --config "$main_caddyfile" >/dev/null 2>&1; then
    log_warn "Caddy 配置校验未通过，尝试直接使用单站点配置备份恢复..."
    run_root rm -f "$site_file"
    die "Caddy 现有配置与新站点冲突，请检查 ${main_caddyfile} 后重试。"
  fi

  if [ "$HAS_SYSTEMD" -eq 1 ]; then
    run_root systemctl enable --now caddy
    run_root systemctl reload caddy || run_root systemctl restart caddy
  elif command_exists rc-service; then
    run_root rc-update add caddy default 2>/dev/null || true
    run_root rc-service caddy restart
  fi
  log_ok "Caddy 已重载，将自动为 ${domain} 申请并续期 HTTPS 证书"
}

configure_host_nginx_site() {
  local domain="$1"
  local upstream_port="$2"
  log_step "写入 Nginx 反向代理配置（${domain} -> 127.0.0.1:${upstream_port}，已关闭 SSE 缓冲）"

  local nginx_conf
  nginx_conf="$(cat <<EOF
# Managed by ${SERVICE_NAME} deploy.sh
server {
    listen 80;
    listen [::]:80;
    server_name ${domain};

    client_max_body_size 64m;

    location / {
        proxy_pass http://127.0.0.1:${upstream_port};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 300s;
        chunked_transfer_encoding on;
        add_header X-Accel-Buffering no;
    }
}
EOF
)"

  if [ "$DRY_RUN" -eq 1 ]; then
    log_info "[dry-run] 生成 Nginx 配置：\n${nginx_conf}"
    return 0
  fi

  local conf_target=""
  local enabled_link=""
  if [ -d /etc/nginx/sites-available ] && [ -d /etc/nginx/sites-enabled ]; then
    conf_target="/etc/nginx/sites-available/${SERVICE_NAME}.conf"
    enabled_link="/etc/nginx/sites-enabled/${SERVICE_NAME}.conf"
  elif [ -d /etc/nginx/conf.d ]; then
    conf_target="/etc/nginx/conf.d/${SERVICE_NAME}.conf"
  else
    log_warn "未找到标准 Nginx 配置目录，以下配置请手工导入你的面板/Nginx："
    printf '%s\n' "$nginx_conf"
    return 0
  fi

  printf '%s\n' "$nginx_conf" | run_root tee "$conf_target" >/dev/null
  if [ -n "$enabled_link" ]; then
    run_root ln -sfn "$conf_target" "$enabled_link"
  fi

  if ! run_root nginx -t >/dev/null 2>&1; then
    run_root rm -f "$conf_target"
    [ -n "$enabled_link" ] && run_root rm -f "$enabled_link"
    die "nginx -t 校验失败，已自动回滚刚写入的站点配置，请检查现有 Nginx 配置。"
  fi

  if [ "$HAS_SYSTEMD" -eq 1 ]; then
    run_root systemctl reload nginx
  else
    run_root nginx -s reload
  fi

  # RHEL / Rocky / Alma / CentOS 若开启 SELinux，放行 Nginx 访问本机上游端口避免 502
  if command_exists getenforce && [ "$(getenforce 2>/dev/null || true)" = "Enforcing" ] && command_exists setsebool; then
    log_info "检测到 SELinux 处于 Enforcing 模式，放行 httpd_can_network_connect..."
    run_root setsebool -P httpd_can_network_connect 1 || log_warn "setsebool 执行失败，若出现 502 请手动运行：sudo setsebool -P httpd_can_network_connect 1"
  fi

  log_ok "Nginx 配置已生效：${conf_target}"

  if command_exists certbot; then
    if prompt_confirm "检测到本机已安装 certbot，是否立即为 ${domain} 自动申请 HTTPS 证书？" "Y"; then
      run_root certbot --nginx -d "$domain" --non-interactive --agree-tos --register-unsafely-without-email --redirect \
        || log_warn "certbot 自动签发未成功，可稍后手动执行：sudo certbot --nginx -d ${domain}"
    fi
  else
    log_info "提示：如需通过 Nginx 启用 HTTPS，可安装 certbot 后执行：sudo certbot --nginx -d ${domain}"
  fi
}

configure_firewall_ports() {
  [ "$CFG_OPEN_FIREWALL" -eq 1 ] || return 0
  [ "$FIREWALL_TYPE" != "none" ] || return 0

  local ports=()
  if [ "$CFG_ACCESS_MODE" = "domain" ]; then
    ports=("80" "443")
  elif [ "$CFG_ACCESS_MODE" = "ip" ]; then
    ports=("$CFG_PUBLIC_PORT")
  else
    return 0
  fi

  log_step "配置本机防火墙（${FIREWALL_TYPE}）放行端口：${ports[*]}"
  local p
  for p in "${ports[@]}"; do
    if [ "$FIREWALL_TYPE" = "ufw" ]; then
      run_root ufw allow "${p}/tcp" >/dev/null
    elif [ "$FIREWALL_TYPE" = "firewalld" ]; then
      run_root firewall-cmd --permanent --add-port="${p}/tcp" >/dev/null
    fi
  done
  if [ "$FIREWALL_TYPE" = "firewalld" ]; then
    run_root firewall-cmd --reload >/dev/null
  fi
  log_ok "本机防火墙放行完成"
}

# ==============================================================================
# 配置生成、启动与健康检查
# ==============================================================================
write_runtime_configs() {
  log_step "写入运行时配置（.env 权限 0600，保留已有自定义项）"

  local env_updates=(
    "HOST=${CFG_HOST}"
    "PORT=${CFG_PUBLIC_PORT}"
    "PUBLIC_PORT=${CFG_PUBLIC_PORT}"
    "APP_BIND_PREFIX=${CFG_APP_BIND_PREFIX}"
    "DOMAIN=${CFG_DOMAIN}"
    "CORS_ALLOWED_ORIGINS=${CFG_CORS_ORIGINS}"
    "NPM_REGISTRY=${CFG_NPM_REGISTRY}"
    "PRIVACY_ENCRYPTION_SECRET=${CFG_PRIVACY_SECRET}"
    "ADMIN_PASSWORD=${CFG_ADMIN_PASSWORD}"
    "ADMIN_AUTH_DISABLE=${CFG_ADMIN_AUTH_DISABLE}"
  )

  if [ "$CFG_CONFIGURE_LLM" -eq 1 ]; then
    env_updates+=(
      "LLM_API_KEY=${CFG_LLM_API_KEY}"
      "LLM_BASE_URL=${CFG_LLM_BASE_URL}"
      "LLM_MODEL=${CFG_LLM_MODEL}"
      "LLM_PROVIDER_NAME=${CFG_LLM_PROVIDER_NAME}"
    )
  fi

  if [ "$DRY_RUN" -eq 1 ]; then
    log_info "[dry-run] 将更新 ${ENV_FILE}（模式=${CFG_DEPLOY_MODE} 访问=${CFG_ACCESS_MODE} 域名=${CFG_DOMAIN:-无} 端口=${CFG_PUBLIC_PORT} 反代=${CFG_PROXY_ENGINE}）"
    return 0
  fi

  write_env_kv_file "$ENV_FILE" "$ENV_EXAMPLE_FILE" "${env_updates[@]}"

  write_env_kv_file "$DEPLOY_META_FILE" "" \
    "DEPLOY_MODE=${CFG_DEPLOY_MODE}" \
    "NETWORK_REGION=${CFG_NETWORK_REGION}" \
    "ACCESS_MODE=${CFG_ACCESS_MODE}" \
    "DOMAIN=${CFG_DOMAIN}" \
    "PUBLIC_PORT=${CFG_PUBLIC_PORT}" \
    "PROXY_ENGINE=${CFG_PROXY_ENGINE}" \
    "UPDATED_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)"

  log_ok "配置文件写入完成（.env & .env.deploy，仅当前用户可读）"
}

deploy_with_docker() {
  # 若此前以原生模式运行，先停止原生服务避免端口冲突
  if [ "$DRY_RUN" -eq 0 ]; then
    stop_native_process
  fi
  ensure_docker_ready
  log_step "构建并启动 Docker Compose 服务"
  cd "$REPO_DIR"

  local compose_ok=1
  if [ "$CFG_PROXY_ENGINE" = "caddy-docker" ]; then
    run_compose --profile https up -d --build || compose_ok=0
  else
    # 若此前启用过内置 caddy，切回非 caddy-docker 模式时清理旧 caddy 释放 80/443
    if [ "$DRY_RUN" -eq 0 ] && run_docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qx "$CADDY_CONTAINER_NAME"; then
      log_info "停止并移除旧的内置 Caddy 容器以释放 80/443 端口..."
      run_compose --profile https stop caddy 2>/dev/null || true
      run_compose --profile https rm -f caddy 2>/dev/null || true
    fi
    run_compose up -d --build || compose_ok=0
  fi

  if [ "$compose_ok" -eq 0 ]; then
    log_err "Docker Compose 构建或启动失败。"
    log_info "排查建议："
    log_info "  1) 若因 Docker Hub 拉取基础镜像超时，可在 .env 中配置可用的 NODE_IMAGE / CADDY_IMAGE 镜像地址；"
    log_info "  2) 也可直接运行 ./deploy.sh install --mode native 改用「原生 Node.js 部署」（完全无需拉取 Docker 镜像）。"
    exit 1
  fi

  if [ "$CFG_PROXY_ENGINE" = "nginx-host" ] && [ -n "$CFG_DOMAIN" ]; then
    configure_host_nginx_site "$CFG_DOMAIN" "$CFG_PUBLIC_PORT"
  fi
}

stop_native_process() {
  if [ "$HAS_SYSTEMD" -eq 1 ] && systemctl list-unit-files 2>/dev/null | grep -q "^${SERVICE_NAME}\.service"; then
    run_root systemctl stop "$SERVICE_NAME" 2>/dev/null || true
  fi
  if [ -f "$NATIVE_PID_FILE" ]; then
    local pid
    pid="$(tr -d '[:space:]' <"$NATIVE_PID_FILE" 2>/dev/null || true)"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      sleep 1
      kill -9 "$pid" 2>/dev/null || true
    fi
    rm -f "$NATIVE_PID_FILE"
  fi
}

deploy_with_native() {
  # 若此前以 Docker 模式运行，先停止容器避免端口冲突（绝不删除数据卷）
  if [ "$DRY_RUN" -eq 0 ] && [ "$HAS_DOCKER" -eq 1 ] && [ "$DOCKER_RUNNING" -eq 1 ]; then
    if run_docker ps --format '{{.Names}}' 2>/dev/null | grep -qE "^(${APP_CONTAINER_NAME}|${CADDY_CONTAINER_NAME})$"; then
      log_info "检测到正在运行的 Docker 容器，先停止容器以释放端口（数据卷保留）..."
      (cd "$REPO_DIR" && (run_compose --profile https stop 2>/dev/null || run_compose stop 2>/dev/null || true))
    fi
  fi

  ensure_node_ready
  cd "$REPO_DIR"

  log_step "安装 Node.js 依赖并构建前后端生产产物"
  if [ -n "$CFG_NPM_REGISTRY" ]; then
    log_info "使用镜像源加速 npm：${CFG_NPM_REGISTRY}"
    run_cmd npm ci --registry="$CFG_NPM_REGISTRY"
  else
    run_cmd npm ci
  fi
  run_cmd npm run build
  log_info "执行产物冒烟自检（npm run smoke:dist）..."
  run_cmd npm run smoke:dist
  log_ok "前后端生产构建与冒烟自检通过"

  if [ "$HAS_SYSTEMD" -eq 1 ] && ([ "$IS_ROOT" -eq 1 ] || [ -n "$SUDO_CMD" ]); then
    local run_user
    run_user="$(id -un)"
    local node_bin
    node_bin="$(command -v node || echo /usr/local/bin/node)"
    log_step "配置并启动 systemd 守护服务（${SERVICE_NAME}）"
    local cap_lines=""
    if is_valid_port "$CFG_PUBLIC_PORT" && [ "$CFG_PUBLIC_PORT" -lt 1024 ]; then
      cap_lines=$'AmbientCapabilities=CAP_NET_BIND_SERVICE\nCapabilityBoundingSet=CAP_NET_BIND_SERVICE\n'
    fi
    local unit_content
    unit_content="$(cat <<EOF
[Unit]
Description=SUET Campus Counselor Assistant (campus-counselor-agent-h5)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${run_user}
WorkingDirectory=${REPO_DIR}
Environment=NODE_ENV=production
Environment=TZ=Asia/Shanghai
EnvironmentFile=${ENV_FILE}
ExecStart=${node_bin} ${REPO_DIR}/dist/server/server/index.js
Restart=always
RestartSec=3
StandardOutput=journal
StandardError=journal
NoNewPrivileges=true
${cap_lines}
[Install]
WantedBy=multi-user.target
EOF
)"
    if [ "$DRY_RUN" -eq 1 ]; then
      log_info "[dry-run] 写入 ${SYSTEMD_UNIT_PATH} 并启用 ${SERVICE_NAME}"
    else
      printf '%s\n' "$unit_content" | run_root tee "$SYSTEMD_UNIT_PATH" >/dev/null
      run_root chmod 644 "$SYSTEMD_UNIT_PATH"
      run_root systemctl daemon-reload
      run_root systemctl enable "$SERVICE_NAME" >/dev/null
      run_root systemctl restart "$SERVICE_NAME"
    fi
    log_ok "systemd 服务已启动并设为开机自启"
  else
    log_step "当前环境无 systemd（或无 root 权限），使用后台守护进程启动"
    stop_native_process
    if [ "$DRY_RUN" -eq 1 ]; then
      log_info "[dry-run] 后台启动 NODE_ENV=production node dist/server/server/index.js"
    else
      mkdir -p "$NATIVE_LOG_DIR"
      # 安全加载 .env 至子进程：使用 dotenv/node 原生启动（server/index.ts 已内置 dotenv/config）
      nohup env NODE_ENV=production TZ=Asia/Shanghai node "$REPO_DIR/dist/server/server/index.js" >>"$NATIVE_LOG_FILE" 2>&1 &
      printf '%s\n' "$!" >"$NATIVE_PID_FILE"
      log_ok "后台服务已启动（PID=$(cat "$NATIVE_PID_FILE")，日志: ${NATIVE_LOG_FILE}）"
    fi
  fi

  if [ "$CFG_PROXY_ENGINE" = "caddy-host" ] && [ -n "$CFG_DOMAIN" ]; then
    ensure_host_caddy_ready
    configure_host_caddy_site "$CFG_DOMAIN" "$CFG_PUBLIC_PORT"
  elif [ "$CFG_PROXY_ENGINE" = "nginx-host" ] && [ -n "$CFG_DOMAIN" ]; then
    configure_host_nginx_site "$CFG_DOMAIN" "$CFG_PUBLIC_PORT"
  fi
}

wait_for_health() {
  if [ "$DRY_RUN" -eq 1 ]; then
    log_ok "[dry-run] 跳过真实 HTTP 健康轮询"
    return 0
  fi

  local health_url="http://127.0.0.1:${CFG_PUBLIC_PORT}/api/health"
  log_step "等待服务就绪并校验健康接口（${health_url}）"
  local attempt=0 max_attempts=30 body=""
  while [ "$attempt" -lt "$max_attempts" ]; do
    body="$(curl -fsS --connect-timeout 2 --max-time 3 "$health_url" 2>/dev/null || true)"
    if printf '%s' "$body" | grep -q '"ok":true'; then
      local ver
      ver="$(printf '%s' "$body" | sed -nE 's/.*"version":"([^"]+)".*/\1/p')"
      log_ok "服务健康检查通过（版本: v${ver:-unknown}）"
      return 0
    fi
    attempt=$((attempt + 1))
    sleep 2
  done

  log_err "服务在 60 秒内未通过健康检查，以下为最近日志供排查："
  show_recent_logs_brief
  return 1
}

show_recent_logs_brief() {
  if [ "$CFG_DEPLOY_MODE" = "docker" ]; then
    run_compose logs --tail=40 app 2>/dev/null || true
  elif [ "$HAS_SYSTEMD" -eq 1 ] && systemctl list-unit-files 2>/dev/null | grep -q "^${SERVICE_NAME}\.service"; then
    run_root journalctl -u "$SERVICE_NAME" -n 40 --no-pager 2>/dev/null || true
  elif [ -f "$NATIVE_LOG_FILE" ]; then
    tail -n 40 "$NATIVE_LOG_FILE" 2>/dev/null || true
  fi
}

print_reverse_proxy_snippet() {
  local port="$1"
  cat <<EOF

${C_BOLD}反向代理参考配置（注意关闭 SSE 缓冲以保证流式思考与打字输出）：${C_RESET}

  # Nginx:
  location / {
      proxy_pass http://127.0.0.1:${port};
      proxy_http_version 1.1;
      proxy_set_header Host \$host;
      proxy_set_header X-Real-IP \$remote_addr;
      proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto \$scheme;
      proxy_buffering off;
      proxy_cache off;
      proxy_read_timeout 300s;
      add_header X-Accel-Buffering no;
  }

  # Caddy:
  your-domain.edu.cn {
      reverse_proxy 127.0.0.1:${port} {
          flush_interval -1
      }
  }
EOF
}

print_deployment_receipt() {
  detect_public_ip
  local base_url=""
  if [ "$CFG_ACCESS_MODE" = "domain" ] && [ -n "$CFG_DOMAIN" ]; then
    if [ "$CFG_PROXY_ENGINE" = "nginx-host" ]; then
      base_url="http://${CFG_DOMAIN}（配置 HTTPS 证书后为 https://${CFG_DOMAIN}）"
    else
      base_url="https://${CFG_DOMAIN}"
    fi
  elif [ "$CFG_ACCESS_MODE" = "ip" ]; then
    local host_ip="${PUBLIC_IP:-<服务器公网IP>}"
    if [ "$CFG_PUBLIC_PORT" = "80" ]; then
      base_url="http://${host_ip}"
    else
      base_url="http://${host_ip}:${CFG_PUBLIC_PORT}"
    fi
  else
    base_url="http://127.0.0.1:${CFG_PUBLIC_PORT}"
  fi

  printf '\n'
  hr
  printf '%s  SUET 学院新生事务智能助手 · 部署完成回执%s\n' "${C_BOLD}${C_GREEN}" "$C_RESET"
  hr
  printf '  部署模式 : %s\n' "$([ "$CFG_DEPLOY_MODE" = "docker" ] && echo "Docker Compose" || echo "原生 Node.js")"
  printf '  反向代理 : %s\n' "$CFG_PROXY_ENGINE"
  printf '  入口首页 : %s/#/\n' "$base_url"
  printf '  学生正式端: %s/#/student\n' "$base_url"
  printf '  导员调试端: %s/#/debug\n' "$base_url"
  printf '  管理后台 : %s/#/admin\n' "$base_url"

  if [ "$CFG_ADMIN_AUTH_DISABLE" = "true" ] || [ -z "$CFG_ADMIN_PASSWORD" ]; then
    printf '  后台口令 : %s免密（不建议直接暴露在公网）%s\n' "$C_YELLOW" "$C_RESET"
  elif [ "$CFG_ADMIN_PASSWORD_FRESH" -eq 1 ]; then
    printf '  后台口令 : %s%s%s（请妥善保存，亦存储在 .env 中）\n' "${C_BOLD}${C_YELLOW}" "$CFG_ADMIN_PASSWORD" "$C_RESET"
  else
    printf '  后台口令 : %s（沿用已有 .env 口令）\n' "$(mask_secret_display "$CFG_ADMIN_PASSWORD")"
  fi

  if [ "$CFG_ACCESS_MODE" = "domain" ]; then
    printf '\n  %s云服务器安全组提醒%s：请确认云厂商控制台已放行入站 TCP 80、443 端口，且域名 A 记录已指向 %s。\n' \
      "$C_BOLD" "$C_RESET" "${PUBLIC_IP:-本机公网 IP}"
  elif [ "$CFG_ACCESS_MODE" = "ip" ]; then
    printf '\n  %s云服务器安全组提醒%s：请确认云厂商控制台已放行入站 TCP %s 端口。\n' \
      "$C_BOLD" "$C_RESET" "$CFG_PUBLIC_PORT"
  else
    print_reverse_proxy_snippet "$CFG_PUBLIC_PORT"
  fi

  printf '\n  %s后续常用命令：%s\n' "$C_BOLD" "$C_RESET"
  printf '    ./deploy.sh update   # 一键拉取 GitHub 最新版并无损升级（保留数据与密钥）\n'
  printf '    ./deploy.sh status   # 查看服务状态与健康检查\n'
  printf '    ./deploy.sh logs     # 查看实时日志\n'
  printf '    ./deploy.sh          # 打开交互式运维菜单\n'
  hr
}

# ==============================================================================
# 交互式安装向导（5 轮精简问答）
# ==============================================================================
load_existing_defaults() {
  local prev_mode prev_region prev_access prev_domain prev_port prev_proxy
  prev_mode="$(env_get "$DEPLOY_META_FILE" DEPLOY_MODE)"
  prev_region="$(env_get "$DEPLOY_META_FILE" NETWORK_REGION)"
  prev_access="$(env_get "$DEPLOY_META_FILE" ACCESS_MODE)"
  prev_domain="$(env_get "$ENV_FILE" DOMAIN)"
  prev_port="$(env_get "$ENV_FILE" PUBLIC_PORT)"
  [ -z "$prev_port" ] && prev_port="$(env_get "$ENV_FILE" PORT)"
  prev_proxy="$(env_get "$DEPLOY_META_FILE" PROXY_ENGINE)"

  [ -n "$prev_mode" ] && CFG_DEPLOY_MODE="$prev_mode"
  [ -n "$prev_region" ] && CFG_NETWORK_REGION="$prev_region"
  [ -n "$prev_access" ] && CFG_ACCESS_MODE="$prev_access"
  [ -n "$prev_domain" ] && CFG_DOMAIN="$prev_domain"
  [ -n "$prev_port" ] && CFG_PUBLIC_PORT="$prev_port"
  [ -n "$prev_proxy" ] && CFG_PROXY_ENGINE="$prev_proxy"

  CFG_PRIVACY_SECRET="$(env_get "$ENV_FILE" PRIVACY_ENCRYPTION_SECRET)"
  CFG_ADMIN_PASSWORD="$(env_get "$ENV_FILE" ADMIN_PASSWORD)"
  CFG_LLM_API_KEY="$(env_get "$ENV_FILE" LLM_API_KEY)"
  CFG_LLM_BASE_URL="$(env_get "$ENV_FILE" LLM_BASE_URL)"
  CFG_LLM_MODEL="$(env_get "$ENV_FILE" LLM_MODEL)"
  CFG_LLM_PROVIDER_NAME="$(env_get "$ENV_FILE" LLM_PROVIDER_NAME)"
}

run_interactive_wizard() {
  load_existing_defaults

  printf '\n'
  hr
  printf '%s  SUET 学院新生事务智能助手 · Linux 一键部署向导%s\n' "${C_BOLD}${C_CYAN}" "$C_RESET"
  hr
  printf '  系统环境 : %s (%s) · 包管理: %s\n' "$DISTRO_NAME" "$CPU_ARCH" "$PKG_MANAGER"
  printf '  硬件资源 : 内存 %d MB · Swap %d MB · 可用磁盘 %d MB\n' "$TOTAL_RAM_MB" "$TOTAL_SWAP_MB" "$FREE_DISK_MB"
  printf '  当前组件 : Docker=%s · Node=%s · 防火墙=%s\n' \
    "$([ "$HAS_DOCKER" -eq 1 ] && echo "已安装($( [ "$DOCKER_RUNNING" -eq 1 ] && echo 运行中 || echo 未启动 ))" || echo "未安装(可自动安装)")" \
    "$([ "$HAS_NODE" -eq 1 ] && echo "${NODE_VERSION_RAW}" || echo "未安装(可自动安装)")" \
    "$FIREWALL_TYPE"
  hr

  if [ "$OS_KERNEL" != "Linux" ] && [ "$DRY_RUN" -eq 0 ]; then
    die "当前检测到 ${OS_KERNEL}，本脚本用于 Linux 服务器部署（本地测试可加 --dry-run）。"
  fi

  if [ "$FREE_DISK_MB" -gt 0 ] && [ "$FREE_DISK_MB" -lt 1500 ]; then
    log_warn "当前磁盘剩余空间仅 ${FREE_DISK_MB} MB，建议至少预留 2 GB 以上空间。"
  fi

  # 内存保护检查
  if [ "$OS_KERNEL" = "Linux" ] && [ "$TOTAL_RAM_MB" -gt 0 ] && [ "$TOTAL_RAM_MB" -lt 2048 ] && [ "$TOTAL_SWAP_MB" -lt 1024 ]; then
    log_warn "检测到内存小于 2GB（${TOTAL_RAM_MB} MB）且 Swap 不足（${TOTAL_SWAP_MB} MB），编译构建容易触发 OOM。"
    if prompt_confirm "是否自动创建 2GB 虚拟内存 (/swapfile) 保障稳定构建？" "Y"; then
      CFG_SETUP_SWAP=1
    fi
  fi

  # ---- 第 1 步：网络区域与镜像加速 ----
  log_step "[1/5] 服务器网络环境与软件源加速"
  if [ -n "$ARG_NETWORK_REGION" ]; then
    CFG_NETWORK_REGION="$ARG_NETWORK_REGION"
  elif [ "$NON_INTERACTIVE" -eq 0 ]; then
    printf '  1) 国内服务器（自动配置国内 Docker / Node.js / npm 加速源，推荐国内云主机）\n'
    printf '  2) 海外 / 国际直连（使用官方软件源）\n'
    local default_net="1"
    [ "$CFG_NETWORK_REGION" = "overseas" ] && [ -f "$DEPLOY_META_FILE" ] && default_net="2"
    local net_choice
    net_choice="$(prompt_input "请选择 [1-2]" "$default_net")"
    case "$net_choice" in
      2) CFG_NETWORK_REGION="overseas" ;;
      *) CFG_NETWORK_REGION="china" ;;
    esac
  fi
  if [ "$CFG_NETWORK_REGION" = "china" ]; then
    CFG_NPM_REGISTRY="$CHINA_NPM_REGISTRY"
    log_ok "已选择：国内镜像加速（npmmirror + 国内 Docker 镜像源）"
  else
    CFG_NPM_REGISTRY=""
    log_ok "已选择：海外官方直连源"
  fi

  # ---- 第 2 步：运行方式 ----
  log_step "[2/5] 选择部署方式"
  if [ -n "$ARG_DEPLOY_MODE" ]; then
    CFG_DEPLOY_MODE="$ARG_DEPLOY_MODE"
  elif [ "$NON_INTERACTIVE" -eq 0 ]; then
    printf '  1) Docker Compose 容器部署（推荐：环境隔离、内置 Caddy 自动 HTTPS、升级最省心；缺 Docker 自动安装）\n'
    printf '  2) 原生 Node.js + systemd 部署（适合无 Docker / 受限 LXC 容器 / 极低配置主机；缺 Node 22 自动安装）\n'
    local default_dm="1"
    [ "$CFG_DEPLOY_MODE" = "native" ] && default_dm="2"
    local dm_choice
    dm_choice="$(prompt_input "请选择 [1-2]" "$default_dm")"
    case "$dm_choice" in
      2) CFG_DEPLOY_MODE="native" ;;
      *) CFG_DEPLOY_MODE="docker" ;;
    esac
  fi
  log_ok "部署方式：$([ "$CFG_DEPLOY_MODE" = "docker" ] && echo "Docker Compose" || echo "原生 Node.js")"

  # ---- 第 3 步：域名绑定、HTTPS 与端口 ----
  log_step "[3/5] 域名绑定与公网访问方式"
  if [ -n "$ARG_ACCESS_MODE" ]; then
    CFG_ACCESS_MODE="$ARG_ACCESS_MODE"
  elif [ -n "$ARG_DOMAIN" ]; then
    CFG_ACCESS_MODE="domain"
  elif [ "$NON_INTERACTIVE" -eq 0 ]; then
    printf '  1) 绑定域名 + 自动 HTTPS（推荐正式上线，自动签发与续期免费 SSL 证书）\n'
    printf '  2) 公网 IP + 端口直接访问（适合暂无域名或快速测试）\n'
    printf '  3) 仅监听本机 127.0.0.1（用于宝塔 / 1Panel / 已有反向代理 / Cloudflare Tunnel）\n'
    local default_am="1"
    [ "$CFG_ACCESS_MODE" = "ip" ] && default_am="2"
    [ "$CFG_ACCESS_MODE" = "local" ] && default_am="3"
    local am_choice
    am_choice="$(prompt_input "请选择 [1-3]" "$default_am")"
    case "$am_choice" in
      1) CFG_ACCESS_MODE="domain" ;;
      3) CFG_ACCESS_MODE="local" ;;
      *) CFG_ACCESS_MODE="ip" ;;
    esac
  fi

  if [ "$CFG_ACCESS_MODE" = "domain" ]; then
    configure_domain_access_interactive
  elif [ "$CFG_ACCESS_MODE" = "ip" ]; then
    configure_ip_port_access_interactive
  else
    configure_local_only_access_interactive
  fi

  # ---- 第 4 步：安全密钥与后台口令 ----
  log_step "[4/5] 安全加密密钥与辅导员管理后台口令"
  if [ "${#CFG_PRIVACY_SECRET}" -ge 32 ] \
    && [ "$CFG_PRIVACY_SECRET" != "demo-campus-privacy-key-please-change-in-prod" ] \
    && [ "$CFG_PRIVACY_SECRET" != "replace-with-at-least-32-chars-random-secret" ]; then
    log_ok "保留已有隐私加密主密钥 PRIVACY_ENCRYPTION_SECRET（兼容现有加密保险箱）"
  else
    CFG_PRIVACY_SECRET="$(generate_hex_secret 32)"
    log_ok "已自动生成 256 位隐私加密主密钥 PRIVACY_ENCRYPTION_SECRET"
  fi

  CFG_ADMIN_AUTH_DISABLE="false"
  if [ "$ARG_DISABLE_ADMIN_AUTH" -eq 1 ]; then
    CFG_ADMIN_PASSWORD=""
    CFG_ADMIN_AUTH_DISABLE="true"
    log_warn "已按参数关闭后台口令认证（仅限纯内网使用）"
  elif [ -n "$ARG_ADMIN_PASSWORD" ]; then
    CFG_ADMIN_PASSWORD="$ARG_ADMIN_PASSWORD"
    CFG_ADMIN_PASSWORD_FRESH=1
    log_ok "已使用命令行传入的后台访问口令"
  elif [ "$NON_INTERACTIVE" -eq 1 ]; then
    if [ -z "$CFG_ADMIN_PASSWORD" ]; then
      CFG_ADMIN_PASSWORD="$(generate_strong_password)"
      CFG_ADMIN_PASSWORD_FRESH=1
    fi
    log_ok "非交互模式已确保配置高强度后台口令"
  else
    if [ -n "$CFG_ADMIN_PASSWORD" ]; then
      if prompt_confirm "检测到 .env 中已配置辅导员后台口令（$(mask_secret_display "$CFG_ADMIN_PASSWORD")），是否继续沿用？" "Y"; then
        CFG_ADMIN_PASSWORD_FRESH=0
      else
        CFG_ADMIN_PASSWORD=""
      fi
    fi

    if [ -z "$CFG_ADMIN_PASSWORD" ]; then
      printf '  1) 自动生成 18 位高强度随机口令（推荐）\n'
      printf '  2) 自定义输入后台口令\n'
      printf '  3) 关闭后台口令（仅限纯内网，不推荐公网）\n'
      local pw_choice
      pw_choice="$(prompt_input "请选择 [1-3]" "1")"
      case "$pw_choice" in
        2)
          while true; do
            local p1 p2
            p1="$(prompt_secret "请输入管理后台口令（建议 >= 8 位）")"
            if [ "${#p1}" -lt 6 ]; then
              log_warn "口令长度至少 6 位，请重新输入。"
              continue
            fi
            p2="$(prompt_secret "请再次确认口令")"
            if [ "$p1" != "$p2" ]; then
              log_warn "两次输入不一致，请重试。"
              continue
            fi
            CFG_ADMIN_PASSWORD="$p1"
            CFG_ADMIN_PASSWORD_FRESH=1
            break
          done
          ;;
        3)
          CFG_ADMIN_PASSWORD=""
          CFG_ADMIN_AUTH_DISABLE="true"
          log_warn "已关闭管理后台口令门禁"
          ;;
        *)
          CFG_ADMIN_PASSWORD="$(generate_strong_password)"
          CFG_ADMIN_PASSWORD_FRESH=1
          log_ok "已自动生成高强度后台口令（部署完成后将在回执中显示）"
          ;;
      esac
    fi
  fi

  # ---- 第 5 步：大模型 API 可选快速配置 ----
  log_step "[5/5] 在线大模型 API 配置（可选，启动后随时可在 #/admin 热配置）"
  if [ -n "$ARG_LLM_API_KEY" ]; then
    CFG_CONFIGURE_LLM=1
    apply_llm_preset "${ARG_LLM_PRESET:-deepseek}"
    CFG_LLM_API_KEY="$ARG_LLM_API_KEY"
    [ -n "$ARG_LLM_BASE_URL" ] && CFG_LLM_BASE_URL="$ARG_LLM_BASE_URL"
    [ -n "$ARG_LLM_MODEL" ] && CFG_LLM_MODEL="$ARG_LLM_MODEL"
    [ -n "$ARG_LLM_PROVIDER_NAME" ] && CFG_LLM_PROVIDER_NAME="$ARG_LLM_PROVIDER_NAME"
    log_ok "已配置大模型：${CFG_LLM_PROVIDER_NAME} (${CFG_LLM_MODEL})"
  elif [ "$NON_INTERACTIVE" -eq 0 ]; then
    local llm_hint="N"
    if [ -n "$CFG_LLM_API_KEY" ]; then
      log_info "当前 .env 已配置大模型密钥（${CFG_LLM_PROVIDER_NAME:-未命名} / $(mask_secret_display "$CFG_LLM_API_KEY")）。"
      if prompt_confirm "是否修改现有大模型 API 配置？" "N"; then
        configure_llm_interactive
      fi
    elif prompt_confirm "是否现在配置在线大模型 API Key？（选 N 先以离线现行条款模式启动，之后可在后台随时配）" "$llm_hint"; then
      configure_llm_interactive
    else
      log_ok "已跳过在线模型配置（可随时在 #/admin → 模型接入 中可视化热配置）"
    fi
  fi

  # 防火墙确认
  if [ "$FIREWALL_TYPE" != "none" ] && [ "$CFG_ACCESS_MODE" != "local" ]; then
    local fw_ports="$CFG_PUBLIC_PORT"
    [ "$CFG_ACCESS_MODE" = "domain" ] && fw_ports="80、443"
    if prompt_confirm "检测到本机防火墙 (${FIREWALL_TYPE}) 已开启，是否自动放行 TCP ${fw_ports} 端口？" "Y"; then
      CFG_OPEN_FIREWALL=1
    fi
  fi

  # ---- 部署确认单 ----
  printf '\n'
  hr
  printf '%s  部署方案核对%s\n' "$C_BOLD" "$C_RESET"
  hr
  printf '  网络源   : %s\n' "$([ "$CFG_NETWORK_REGION" = "china" ] && echo "国内镜像加速" || echo "海外官方源")"
  printf '  运行方式 : %s\n' "$([ "$CFG_DEPLOY_MODE" = "docker" ] && echo "Docker Compose" || echo "原生 Node.js + systemd")"
  printf '  访问方式 : %s\n' "$CFG_ACCESS_MODE"
  [ -n "$CFG_DOMAIN" ] && printf '  绑定域名 : %s（反代引擎: %s）\n' "$CFG_DOMAIN" "$CFG_PROXY_ENGINE"
  printf '  应用端口 : %s%s\n' "$CFG_APP_BIND_PREFIX" "$CFG_PUBLIC_PORT"
  printf '  后台保护 : %s\n' "$([ "$CFG_ADMIN_AUTH_DISABLE" = "true" ] && echo "关闭(免密)" || echo "开启口令门禁")"
  printf '  2GB Swap : %s\n' "$([ "$CFG_SETUP_SWAP" -eq 1 ] && echo "自动创建" || echo "无需改动")"
  printf '  防火墙   : %s\n' "$([ "$CFG_OPEN_FIREWALL" -eq 1 ] && echo "自动放行(${FIREWALL_TYPE})" || echo "不自动改动")"
  hr

  if ! prompt_confirm "确认立即执行部署？" "Y"; then
    log_info "已取消部署，未修改服务器配置。"
    exit 0
  fi

  # 执行部署流水线
  ensure_base_tools
  setup_swap_2gb
  write_runtime_configs

  if [ "$CFG_DEPLOY_MODE" = "docker" ]; then
    deploy_with_docker
  else
    deploy_with_native
  fi

  configure_firewall_ports
  wait_for_health
  print_deployment_receipt
}

configure_domain_access_interactive() {
  local domain_input=""
  if [ -n "$ARG_DOMAIN" ]; then
    domain_input="$(sanitize_domain "$ARG_DOMAIN")"
    is_valid_domain "$domain_input" || die "无效域名格式：${ARG_DOMAIN}"
  else
    while true; do
      domain_input="$(prompt_input "请输入要绑定的域名（如 assistant.example.edu.cn）" "$CFG_DOMAIN")"
      domain_input="$(sanitize_domain "$domain_input")"
      if is_valid_domain "$domain_input"; then
        break
      fi
      log_warn "域名格式无效，请输入完整域名（例如 assistant.example.edu.cn，无需带 http://）。"
    done
  fi
  CFG_DOMAIN="$domain_input"

  # DNS 解析预检
  detect_public_ip
  if [ "$DRY_RUN" -eq 0 ]; then
    while true; do
      local resolved_ips
      resolved_ips="$(resolve_domain_ips "$CFG_DOMAIN")"
      if [ -n "$PUBLIC_IP" ] && [ -n "$resolved_ips" ] && printf ' %s ' "$resolved_ips" | grep -q " ${PUBLIC_IP} "; then
        log_ok "DNS 预检通过：${CFG_DOMAIN} -> ${PUBLIC_IP}"
        break
      fi
      log_warn "DNS 预检提示：${CFG_DOMAIN} 当前解析=[${resolved_ips:-未解析}]，本机公网 IP=[${PUBLIC_IP:-未检测到}]"
      if [ "$NON_INTERACTIVE" -eq 1 ] || [ "$ASSUME_YES" -eq 1 ]; then
        log_info "继续部署（解析生效且开放 80/443 后自动申请证书）。"
        break
      fi
      printf '  1) 继续部署（稍后配好 DNS 解析，HTTPS 证书将自动重试签发）\n'
      printf '  2) 我刚改完 DNS，重新检测一次\n'
      printf '  3) 暂时改用「公网 IP + 端口」访问\n'
      local dns_choice
      dns_choice="$(prompt_input "请选择 [1-3]" "1")"
      case "$dns_choice" in
        2) continue ;;
        3)
          CFG_ACCESS_MODE="ip"
          CFG_DOMAIN=""
          configure_ip_port_access_interactive
          return 0
          ;;
        *) break ;;
      esac
    done
  fi

  # 检查 80 / 443 端口占用并选择反向代理方案
  CFG_PUBLIC_PORT="${ARG_PORT:-${CFG_PUBLIC_PORT:-3001}}"
  if ! is_valid_port "$CFG_PUBLIC_PORT" || [ "$CFG_PUBLIC_PORT" = "80" ] || [ "$CFG_PUBLIC_PORT" = "443" ]; then
    # 域名 HTTPS 模式下 80/443 由 Caddy/Nginx 占用，内部应用端口自动回避为 3001
    CFG_PUBLIC_PORT="3001"
  fi
  CFG_HOST="127.0.0.1"
  CFG_APP_BIND_PREFIX="127.0.0.1:"
  CFG_CORS_ORIGINS="https://${CFG_DOMAIN}"

  if [ -n "$ARG_PROXY_ENGINE" ]; then
    CFG_PROXY_ENGINE="$ARG_PROXY_ENGINE"
    return 0
  fi

  local owner80 owner443 conflict80=0 conflict443=0 has_nginx_conflict=0
  owner80="$(port_owner_info 80)"
  owner443="$(port_owner_info 443)"
  if [ -n "$owner80" ] && ! is_port_owned_by_self 80 "$owner80"; then
    conflict80=1
    printf '%s' "$owner80" | grep -qi nginx && has_nginx_conflict=1
  fi
  if [ -n "$owner443" ] && ! is_port_owned_by_self 443 "$owner443"; then
    conflict443=1
    printf '%s' "$owner443" | grep -qi nginx && has_nginx_conflict=1
  fi

  if [ "$conflict80" -eq 1 ] || [ "$conflict443" -eq 1 ]; then
    log_warn "检测到 80/443 端口已被其他服务占用："
    [ "$conflict80" -eq 1 ] && printf '    80  -> %s\n' "$owner80"
    [ "$conflict443" -eq 1 ] && printf '    443 -> %s\n' "$owner443"
    if [ "$has_nginx_conflict" -eq 1 ] && [ "$HAS_NGINX" -eq 1 ]; then
      if prompt_confirm "检测到本机已有 Nginx 占用 80/443，是否自动为 ${CFG_DOMAIN} 生成并重载 Nginx 反向代理站点配置？" "Y"; then
        CFG_PROXY_ENGINE="nginx-host"
        CFG_CORS_ORIGINS="https://${CFG_DOMAIN},http://${CFG_DOMAIN}"
        return 0
      fi
    fi
    if [ "$NON_INTERACTIVE" -eq 0 ]; then
      printf '  1) 仅将应用监听在 127.0.0.1:%s，由你手工在现有面板/反代中转发\n' "$CFG_PUBLIC_PORT"
      printf '  2) 改用「公网 IP + 端口」访问（避开 80/443 冲突）\n'
      local conflict_choice
      conflict_choice="$(prompt_input "请选择 [1-2]" "1")"
      if [ "$conflict_choice" = "2" ]; then
        CFG_ACCESS_MODE="ip"
        CFG_DOMAIN=""
        configure_ip_port_access_interactive
        return 0
      fi
    fi
    CFG_PROXY_ENGINE="none"
    return 0
  fi

  if [ "$CFG_DEPLOY_MODE" = "docker" ]; then
    CFG_PROXY_ENGINE="caddy-docker"
    log_ok "将启用内置 Caddy 容器自动签发 ${CFG_DOMAIN} 的 HTTPS 证书（应用端口仅监听本机 127.0.0.1:${CFG_PUBLIC_PORT}）"
  else
    if [ "$NON_INTERACTIVE" -eq 1 ]; then
      CFG_PROXY_ENGINE="caddy-host"
    else
      printf '  选择宿主机反向代理方式：\n'
      printf '  1) 自动安装/配置 Caddy（推荐：自动申请与续期 HTTPS 证书，零手工配置）\n'
      if [ "$HAS_NGINX" -eq 1 ]; then
        printf '  2) 使用本机已有 Nginx 自动写入站点配置\n'
        printf '  3) 不配置代理，仅打印反代参考配置\n'
        local px_choice
        px_choice="$(prompt_input "请选择 [1-3]" "1")"
        case "$px_choice" in
          2) CFG_PROXY_ENGINE="nginx-host"; CFG_CORS_ORIGINS="https://${CFG_DOMAIN},http://${CFG_DOMAIN}" ;;
          3) CFG_PROXY_ENGINE="none" ;;
          *) CFG_PROXY_ENGINE="caddy-host" ;;
        esac
      else
        printf '  2) 不配置代理，仅打印反代参考配置\n'
        local px_choice
        px_choice="$(prompt_input "请选择 [1-2]" "1")"
        case "$px_choice" in
          2) CFG_PROXY_ENGINE="none" ;;
          *) CFG_PROXY_ENGINE="caddy-host" ;;
        esac
      fi
    fi
  fi
}

configure_ip_port_access_interactive() {
  CFG_DOMAIN=""
  CFG_PROXY_ENGINE="none"
  CFG_APP_BIND_PREFIX=""
  CFG_HOST="0.0.0.0"
  CFG_CORS_ORIGINS=""

  local port_input="${ARG_PORT:-}"
  if [ -n "$port_input" ]; then
    is_valid_port "$port_input" || die "无效端口号：${port_input}"
    CFG_PUBLIC_PORT="$port_input"
    log_ok "公网访问端口已设为：${CFG_PUBLIC_PORT}"
    return 0
  fi

  while true; do
    port_input="$(prompt_input "请输入对外开放访问端口（例如 3001 或 80）" "${CFG_PUBLIC_PORT:-3001}")"
    if ! is_valid_port "$port_input"; then
      log_warn "端口必须为 1–65535 之间的数字。"
      continue
    fi
    if [ "$CFG_DEPLOY_MODE" = "native" ] && [ "$port_input" -lt 1024 ] && [ "$IS_ROOT" -eq 0 ] && [ "$HAS_SYSTEMD" -eq 0 ]; then
      log_warn "当前非 root 且无 systemd，直接监听 ${port_input}（<1024）端口会因权限不足失败，建议使用 3001 或更高端口。"
      if [ "$NON_INTERACTIVE" -eq 0 ] && ! prompt_confirm "仍要使用端口 ${port_input}？" "N"; then
        continue
      fi
    fi
    local owner
    owner="$(port_owner_info "$port_input")"
    if [ -n "$owner" ] && ! is_port_owned_by_self "$port_input" "$owner"; then
      log_warn "端口 ${port_input} 已被其他进程占用：${owner}"
      if [ "$NON_INTERACTIVE" -eq 1 ]; then
        die "端口 ${port_input} 已被占用，请通过 --port 指定空闲端口。"
      fi
      if ! prompt_confirm "是否仍强行使用端口 ${port_input}？（通常建议选 N 换一个空闲端口）" "N"; then
        continue
      fi
    fi
    CFG_PUBLIC_PORT="$port_input"
    break
  done
  log_ok "公网访问端口已设为：${CFG_PUBLIC_PORT}"
}

configure_local_only_access_interactive() {
  CFG_DOMAIN=""
  CFG_PROXY_ENGINE="none"
  CFG_APP_BIND_PREFIX="127.0.0.1:"
  CFG_HOST="127.0.0.1"
  CFG_CORS_ORIGINS=""

  local port_input="${ARG_PORT:-}"
  if [ -n "$port_input" ]; then
    is_valid_port "$port_input" || die "无效端口号：${port_input}"
    CFG_PUBLIC_PORT="$port_input"
    log_ok "仅监听本机回环：127.0.0.1:${CFG_PUBLIC_PORT}"
    return 0
  fi

  while true; do
    port_input="$(prompt_input "请输入本机回环监听端口（127.0.0.1:<端口>）" "${CFG_PUBLIC_PORT:-3001}")"
    if is_valid_port "$port_input"; then
      CFG_PUBLIC_PORT="$port_input"
      break
    fi
    log_warn "端口必须为 1–65535 之间的数字。"
  done
  log_ok "仅监听本机回环：127.0.0.1:${CFG_PUBLIC_PORT}"
}

apply_llm_preset() {
  local preset="$1"
  case "$preset" in
    1|deepseek)
      CFG_LLM_PROVIDER_NAME="DeepSeek"
      CFG_LLM_BASE_URL="https://api.deepseek.com/v1"
      CFG_LLM_MODEL="deepseek-reasoner"
      ;;
    2|dashscope|qwen)
      CFG_LLM_PROVIDER_NAME="阿里云百炼 · 通义千问"
      CFG_LLM_BASE_URL="https://dashscope.aliyuncs.com/compatible-mode/v1"
      CFG_LLM_MODEL="qwen-plus"
      ;;
    3|volcengine|doubao)
      CFG_LLM_PROVIDER_NAME="火山方舟 · 豆包"
      CFG_LLM_BASE_URL="https://ark.cn-beijing.volces.com/api/v3"
      CFG_LLM_MODEL="doubao-1-5-pro-32k"
      ;;
    4|siliconflow)
      CFG_LLM_PROVIDER_NAME="硅基流动 SiliconFlow"
      CFG_LLM_BASE_URL="https://api.siliconflow.cn/v1"
      CFG_LLM_MODEL="deepseek-ai/DeepSeek-R1"
      ;;
    5|openai)
      CFG_LLM_PROVIDER_NAME="OpenAI"
      CFG_LLM_BASE_URL="https://api.openai.com/v1"
      CFG_LLM_MODEL="gpt-4o-mini"
      ;;
    6|gemini)
      CFG_LLM_PROVIDER_NAME="Google Gemini"
      CFG_LLM_BASE_URL="https://generativelanguage.googleapis.com/v1beta/openai"
      CFG_LLM_MODEL="gemini-2.5-flash"
      ;;
    7|openrouter)
      CFG_LLM_PROVIDER_NAME="OpenRouter"
      CFG_LLM_BASE_URL="https://openrouter.ai/api/v1"
      CFG_LLM_MODEL="deepseek/deepseek-r1"
      ;;
    *)
      CFG_LLM_PROVIDER_NAME="${CFG_LLM_PROVIDER_NAME:-自定义 OpenAI 兼容接口}"
      CFG_LLM_BASE_URL="${CFG_LLM_BASE_URL:-https://api.deepseek.com/v1}"
      CFG_LLM_MODEL="${CFG_LLM_MODEL:-deepseek-chat}"
      ;;
  esac
}

configure_llm_interactive() {
  printf '  选择大模型服务商：\n'
  printf '    1) DeepSeek 官方（deepseek-reasoner）\n'
  printf '    2) 阿里云百炼 · 通义千问（qwen-plus）\n'
  printf '    3) 火山方舟 · 豆包（doubao-1-5-pro-32k）\n'
  printf '    4) 硅基流动 SiliconFlow（DeepSeek-R1）\n'
  printf '    5) OpenAI（gpt-4o-mini）\n'
  printf '    6) Google Gemini（gemini-2.5-flash）\n'
  printf '    7) OpenRouter（deepseek/deepseek-r1）\n'
  printf '    8) 自定义 OpenAI 兼容端点\n'

  local choice
  choice="$(prompt_input "请选择 [1-8]" "1")"
  apply_llm_preset "$choice"

  if [ "$choice" = "8" ]; then
    while true; do
      local url
      url="$(prompt_input "API Base URL（含 /v1）" "$CFG_LLM_BASE_URL")"
      if is_valid_http_url "$url"; then
        CFG_LLM_BASE_URL="$url"
        break
      fi
      log_warn "请输入合法的 http:// 或 https:// 地址。"
    done
    CFG_LLM_MODEL="$(prompt_input "默认模型 ID" "$CFG_LLM_MODEL")"
    CFG_LLM_PROVIDER_NAME="$(prompt_input "服务商显示名称" "$CFG_LLM_PROVIDER_NAME")"
  else
    CFG_LLM_MODEL="$(prompt_input "默认模型 ID（回车保持推荐）" "$CFG_LLM_MODEL")"
  fi

  local key_in
  key_in="$(prompt_secret "请输入 API Key（留空则保持离线模式）")"
  if [ -n "$key_in" ]; then
    CFG_LLM_API_KEY="$key_in"
    CFG_CONFIGURE_LLM=1
    log_ok "已记录大模型配置：${CFG_LLM_PROVIDER_NAME} / ${CFG_LLM_MODEL}"
  else
    log_info "未输入 API Key，将保持离线模式，后续可在 #/admin 随时配置。"
  fi
}

# ==============================================================================
# Day-2 运维子命令（update / status / logs / restart / stop / doctor）
# ==============================================================================
is_already_deployed() {
  [ -f "$DEPLOY_META_FILE" ] && return 0
  if [ "$HAS_DOCKER" -eq 1 ] && [ "$DOCKER_RUNNING" -eq 1 ]; then
    run_docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qx "$APP_CONTAINER_NAME" && return 0
  fi
  if [ "$HAS_SYSTEMD" -eq 1 ] && systemctl list-unit-files 2>/dev/null | grep -q "^${SERVICE_NAME}\.service"; then
    return 0
  fi
  [ -f "$NATIVE_PID_FILE" ] && return 0
  return 1
}

cmd_update() {
  load_existing_defaults
  cd "$REPO_DIR"
  log_step "开始从 GitHub 拉取最新版本并无损更新（保留 data/runtime 与 data/vault）"

  if ! command_exists git; then
    die "未找到 git 命令，无法自动更新。"
  fi

  if [ -n "$(git status --porcelain --untracked-files=no 2>/dev/null || true)" ]; then
    log_warn "检测到仓库内存在未提交的本地代码改动，建议先清理或提交后再更新。"
    if ! prompt_confirm "是否仍尝试执行 git pull 更新？" "N"; then
      exit 1
    fi
  fi

  local cur_branch
  cur_branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo main)"
  run_cmd git pull --ff-only origin "$cur_branch"

  if [ "$CFG_DEPLOY_MODE" = "docker" ]; then
    deploy_with_docker
  else
    deploy_with_native
  fi

  wait_for_health
  log_ok "无损升级完成！"
  print_deployment_receipt
}

cmd_status() {
  load_existing_defaults
  detect_public_ip

  printf '\n'
  hr
  printf '%s  SUET 学院新生事务智能助手 · 运行状态%s\n' "${C_BOLD}${C_CYAN}" "$C_RESET"
  hr
  printf '  部署模式 : %s\n' "$CFG_DEPLOY_MODE"
  printf '  访问模式 : %s（端口: %s%s，域名: %s）\n' \
    "$CFG_ACCESS_MODE" "$CFG_APP_BIND_PREFIX" "$CFG_PUBLIC_PORT" "${CFG_DOMAIN:-未绑定}"
  printf '  反向代理 : %s\n' "$CFG_PROXY_ENGINE"

  if [ "$CFG_DEPLOY_MODE" = "docker" ] && [ "$HAS_DOCKER" -eq 1 ]; then
    printf '\n  [Docker 容器]\n'
    run_compose ps 2>/dev/null || true
  elif [ "$HAS_SYSTEMD" -eq 1 ] && systemctl list-unit-files 2>/dev/null | grep -q "^${SERVICE_NAME}\.service"; then
    printf '\n  [systemd 服务]\n'
    systemctl --no-pager -l status "$SERVICE_NAME" 2>/dev/null | head -n 12 || true
  elif [ -f "$NATIVE_PID_FILE" ]; then
    local pid
    pid="$(tr -d '[:space:]' <"$NATIVE_PID_FILE")"
    if kill -0 "$pid" 2>/dev/null; then
      log_ok "后台进程运行中（PID=${pid}）"
    else
      log_warn "后台进程已退出（过期 PID=${pid}）"
    fi
  else
    log_warn "尚未检测到已运行的服务实例"
  fi

  local health_url="http://127.0.0.1:${CFG_PUBLIC_PORT}/api/health"
  local body=""
  if command_exists curl; then
    body="$(curl -fsS --connect-timeout 2 --max-time 3 "$health_url" 2>/dev/null || true)"
  fi
  printf '\n  [健康接口] %s\n' "$health_url"
  if printf '%s' "$body" | grep -q '"ok":true'; then
    log_ok "在线健康：${body}"
  else
    log_warn "当前无法访问健康接口（服务可能未启动或监听端口不同）"
  fi
  hr
}

cmd_logs() {
  load_existing_defaults
  cd "$REPO_DIR"
  if [ "$CFG_DEPLOY_MODE" = "docker" ]; then
    run_compose logs -f --tail=100
  elif [ "$HAS_SYSTEMD" -eq 1 ] && systemctl list-unit-files 2>/dev/null | grep -q "^${SERVICE_NAME}\.service"; then
    run_root journalctl -u "$SERVICE_NAME" -f -n 100
  elif [ -f "$NATIVE_LOG_FILE" ]; then
    tail -f -n 100 "$NATIVE_LOG_FILE"
  else
    die "未找到可用的服务日志源。"
  fi
}

cmd_restart() {
  load_existing_defaults
  cd "$REPO_DIR"
  log_step "重启服务（${CFG_DEPLOY_MODE}）"
  if [ "$CFG_DEPLOY_MODE" = "docker" ]; then
    if [ "$CFG_PROXY_ENGINE" = "caddy-docker" ]; then
      run_compose --profile https restart
    else
      run_compose restart
    fi
  elif [ "$HAS_SYSTEMD" -eq 1 ] && systemctl list-unit-files 2>/dev/null | grep -q "^${SERVICE_NAME}\.service"; then
    run_root systemctl restart "$SERVICE_NAME"
  else
    deploy_with_native
    return 0
  fi
  wait_for_health
}

cmd_stop() {
  load_existing_defaults
  cd "$REPO_DIR"
  log_step "停止服务（保留所有运行期业务数据与加密保险箱，不删数据卷）"
  if [ "$CFG_DEPLOY_MODE" = "docker" ]; then
    run_compose --profile https stop 2>/dev/null || run_compose stop
  else
    stop_native_process
  fi
  log_ok "服务已停止（数据已完整保留）"
}

cmd_doctor() {
  detect_public_ip
  printf '\n'
  hr
  printf '%s  SUET 服务器部署环境体检报告 (doctor)%s\n' "${C_BOLD}${C_CYAN}" "$C_RESET"
  hr
  printf '  内核 / 系统 : %s / %s\n' "$OS_KERNEL" "$DISTRO_NAME"
  printf '  CPU 架构    : %s (node-arch: %s)\n' "$CPU_ARCH" "${NODE_ARCH:-unsupported}"
  printf '  包管理器    : %s\n' "$PKG_MANAGER"
  printf '  权限        : %s\n' "$([ "$IS_ROOT" -eq 1 ] && echo "root" || ([ -n "$SUDO_CMD" ] && echo "非 root (支持 sudo)" || echo "非 root (无 sudo)"))"
  printf '  初始化系统  : %s\n' "$([ "$HAS_SYSTEMD" -eq 1 ] && echo "systemd" || echo "非 systemd")"
  printf '  内存 / Swap : %d MB / %d MB\n' "$TOTAL_RAM_MB" "$TOTAL_SWAP_MB"
  printf '  可用磁盘    : %d MB（路径: %s）\n' "$FREE_DISK_MB" "$REPO_DIR"
  printf '  公网 IPv4   : %s\n' "${PUBLIC_IP:-未检测到}"
  printf '  基础工具    : git=%s curl=%s openssl=%s tar=%s\n' \
    "$(command_exists git && echo OK || echo 缺失)" \
    "$(command_exists curl && echo OK || echo 缺失)" \
    "$(command_exists openssl && echo OK || echo 缺失)" \
    "$(command_exists tar && echo OK || echo 缺失)"
  printf '  Docker      : %s (运行=%s, compose=%s)\n' \
    "$([ "$HAS_DOCKER" -eq 1 ] && echo 已安装 || echo 缺失)" \
    "$([ "$DOCKER_RUNNING" -eq 1 ] && echo 是 || echo 否)" \
    "$DOCKER_COMPOSE_STYLE"
  printf '  Node.js     : %s\n' "$([ "$HAS_NODE" -eq 1 ] && echo "${NODE_VERSION_RAW} (major=${NODE_MAJOR})" || echo 缺失)"
  printf '  反向代理    : caddy=%s nginx=%s\n' \
    "$([ "$HAS_CADDY" -eq 1 ] && echo 已安装 || echo 未安装)" \
    "$([ "$HAS_NGINX" -eq 1 ] && echo 已安装 || echo 未安装)"
  printf '  防火墙      : %s\n' "$FIREWALL_TYPE"
  printf '  关键端口    : 80=[%s]  443=[%s]  3001=[%s]\n' \
    "$(port_status_label 80)" \
    "$(port_status_label 443)" \
    "$(port_status_label 3001)"
  printf '  仓库状态    : package.json=%s  .env=%s  .env.deploy=%s\n' \
    "$([ -f "$REPO_DIR/package.json" ] && echo OK || echo 缺失)" \
    "$([ -f "$ENV_FILE" ] && echo 已存在 || echo 未生成)" \
    "$([ -f "$DEPLOY_META_FILE" ] && echo 已部署 || echo 未部署)"
  hr
}

run_existing_deployment_menu() {
  load_existing_defaults
  printf '\n'
  hr
  printf '%s  检测到当前服务器已部署 SUET 校园事务智能助手%s\n' "${C_BOLD}${C_CYAN}" "$C_RESET"
  printf '  当前方式: %s · 访问: %s · 域名: %s · 端口: %s\n' \
    "$CFG_DEPLOY_MODE" "$CFG_ACCESS_MODE" "${CFG_DOMAIN:-无}" "$CFG_PUBLIC_PORT"
  hr
  printf '  1) 拉取 GitHub 最新代码并无损更新（推荐，保留数据与密钥）\n'
  printf '  2) 重新运行部署向导（修改域名 / 端口 / 口令 / 大模型 / 运行方式）\n'
  printf '  3) 查看运行状态与健康检查\n'
  printf '  4) 查看实时日志\n'
  printf '  5) 重启服务\n'
  printf '  6) 停止服务\n'
  printf '  7) 环境体检 (doctor)\n'
  printf '  0) 退出\n'
  local menu_choice
  menu_choice="$(prompt_input "请选择操作 [0-7]" "1")"
  case "$menu_choice" in
    1) cmd_update ;;
    2) run_interactive_wizard ;;
    3) cmd_status ;;
    4) cmd_logs ;;
    5) cmd_restart ;;
    6) cmd_stop ;;
    7) cmd_doctor ;;
    0) exit 0 ;;
    *) log_warn "无效选项：${menu_choice}"; exit 1 ;;
  esac
}

# ==============================================================================
# 帮助文档与参数解析
# ==============================================================================
print_usage() {
  cat <<'EOF'
SUET 学院新生事务智能助手 — Linux 一键部署与运维脚本

用法:
  ./deploy.sh [命令] [选项]
  sh deploy.sh [命令] [选项]

命令:
  (无参数)        首次运行进入 5 步交互式部署向导；已部署时进入运维管理菜单
  install|setup   直接运行交互式部署向导（补齐缺失依赖、配置域名/HTTPS/口令并启动）
  update          拉取 GitHub 最新代码并无损重建重启（保留运行期数据与保险箱密钥）
  status          查看服务状态、容器/systemd 信息与 /api/health
  logs            持续查看服务实时日志
  restart         重启服务并校验健康接口
  stop            停止服务（不删除数据卷与隐私保险箱）
  doctor          仅执行只读环境体检（系统、内存、Docker、Node、端口、防火墙）

常用选项（可用于自动化部署或 CI 校验）:
  --mode <docker|native>        指定运行方式（Docker Compose 或原生 Node.js）
  --region <china|overseas>     指定网络源（国内镜像加速或海外直连）
  --access <domain|ip|local>    指定访问方式（域名自动 HTTPS / IP+端口 / 仅本机回环）
  --domain <hostname>           绑定的域名（隐含 --access domain）
  --port <1-65535>              指定应用/对外端口（默认 3001）
  --proxy <engine>              指定反代引擎（caddy-docker|caddy-host|nginx-host|none）
  --admin-password <password>   显式指定管理后台口令
  --disable-admin-auth          关闭管理后台口令（仅限纯内网）
  --llm-preset <preset>         预设大模型厂商（deepseek|dashscope|volcengine|siliconflow|openai|gemini|openrouter|custom）
  --llm-api-key <key>           配置在线大模型 API Key
  --llm-base-url <url>          自定义模型 API Base URL
  --llm-model <model>           指定默认模型 ID
  --non-interactive             非交互模式（配合参数使用，所有确认项取默认值）
  --dry-run                     演练模式（完整校验参数与流程，不修改系统文件或启动服务）
  -y, --yes                     跳过二次确认提示
  -h, --help                    显示本帮助信息

示例:
  ./deploy.sh
  ./deploy.sh install --mode docker --region china --domain ai.example.edu.cn --yes
  ./deploy.sh install --mode native --access ip --port 8080 --non-interactive --dry-run
  ./deploy.sh update
EOF
}

parse_args() {
  while [ "$#" -gt 0 ]; do
    case "$1" in
      install|setup|update|status|logs|restart|stop|doctor)
        [ -z "$ACTION" ] || die "重复指定命令：$1"
        ACTION="$1"
        shift
        ;;
      --mode)
        [ "$#" -ge 2 ] || die "--mode 需要参数（docker 或 native）"
        case "$2" in
          docker|native) ARG_DEPLOY_MODE="$2" ;;
          *) die "--mode 仅支持 docker 或 native" ;;
        esac
        shift 2
        ;;
      --region)
        [ "$#" -ge 2 ] || die "--region 需要参数（china 或 overseas）"
        case "$2" in
          china|overseas) ARG_NETWORK_REGION="$2" ;;
          *) die "--region 仅支持 china 或 overseas" ;;
        esac
        shift 2
        ;;
      --access)
        [ "$#" -ge 2 ] || die "--access 需要参数（domain、ip 或 local）"
        case "$2" in
          domain|ip|local) ARG_ACCESS_MODE="$2" ;;
          *) die "--access 仅支持 domain、ip 或 local" ;;
        esac
        shift 2
        ;;
      --domain)
        [ "$#" -ge 2 ] || die "--domain 需要域名参数"
        ARG_DOMAIN="$2"
        shift 2
        ;;
      --port)
        [ "$#" -ge 2 ] || die "--port 需要端口参数"
        ARG_PORT="$2"
        shift 2
        ;;
      --proxy)
        [ "$#" -ge 2 ] || die "--proxy 需要参数"
        case "$2" in
          caddy-docker|caddy-host|nginx-host|none) ARG_PROXY_ENGINE="$2" ;;
          *) die "--proxy 仅支持 caddy-docker / caddy-host / nginx-host / none" ;;
        esac
        shift 2
        ;;
      --admin-password)
        [ "$#" -ge 2 ] || die "--admin-password 需要口令参数"
        ARG_ADMIN_PASSWORD="$2"
        shift 2
        ;;
      --disable-admin-auth)
        ARG_DISABLE_ADMIN_AUTH=1
        shift
        ;;
      --llm-preset)
        [ "$#" -ge 2 ] || die "--llm-preset 需要参数"
        ARG_LLM_PRESET="$2"
        shift 2
        ;;
      --llm-api-key)
        [ "$#" -ge 2 ] || die "--llm-api-key 需要参数"
        ARG_LLM_API_KEY="$2"
        shift 2
        ;;
      --llm-base-url)
        [ "$#" -ge 2 ] || die "--llm-base-url 需要参数"
        ARG_LLM_BASE_URL="$2"
        shift 2
        ;;
      --llm-model)
        [ "$#" -ge 2 ] || die "--llm-model 需要参数"
        ARG_LLM_MODEL="$2"
        shift 2
        ;;
      --non-interactive)
        NON_INTERACTIVE=1
        ASSUME_YES=1
        shift
        ;;
      --dry-run)
        DRY_RUN=1
        shift
        ;;
      -y|--yes)
        ASSUME_YES=1
        shift
        ;;
      -h|--help)
        print_usage
        exit 0
        ;;
      *)
        die "未知参数：$1（使用 ./deploy.sh --help 查看帮助）"
        ;;
    esac
  done
}

# ==============================================================================
# 主入口
# ==============================================================================
main() {
  parse_args "$@"

  if [ ! -f "$REPO_DIR/package.json" ] || { [ ! -f "$REPO_DIR/server/index.ts" ] && [ ! -f "$REPO_DIR/dist/server/server/index.js" ]; }; then
    die "请在 SUET 项目仓库根目录内执行本脚本（未检测到 package.json 与服务端入口）。"
  fi

  detect_system_env

  case "$ACTION" in
    doctor)
      cmd_doctor
      ;;
    install|setup)
      run_interactive_wizard
      ;;
    update)
      cmd_update
      ;;
    status)
      cmd_status
      ;;
    logs)
      cmd_logs
      ;;
    restart)
      cmd_restart
      ;;
    stop)
      cmd_stop
      ;;
    "")
      if [ "$NON_INTERACTIVE" -eq 1 ]; then
        run_interactive_wizard
      elif is_already_deployed; then
        run_existing_deployment_menu
      else
        run_interactive_wizard
      fi
      ;;
  esac
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
