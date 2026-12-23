#!/bin/sh
set -eu

VAULT_DIR="${CAMPUS_VAULT_DIR:-/app/data/vault}"
RUNTIME_DIR="${CAMPUS_RUNTIME_DIR:-/app/data/runtime}"

mkdir -p "$VAULT_DIR" "$RUNTIME_DIR"
chmod 700 "$VAULT_DIR" 2>/dev/null || true

# 1. Ensure high-entropy production PRIVACY_ENCRYPTION_SECRET (persisted in Layer 2 vault volume)
SECRET_FILE="$VAULT_DIR/.docker-privacy-secret"
if [ -z "${PRIVACY_ENCRYPTION_SECRET:-}" ] || [ "${#PRIVACY_ENCRYPTION_SECRET}" -lt 32 ]; then
  if [ -f "$SECRET_FILE" ]; then
    PRIVACY_ENCRYPTION_SECRET="$(tr -d '\r\n' < "$SECRET_FILE")"
  else
    PRIVACY_ENCRYPTION_SECRET="$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))")"
    umask 077
    printf '%s\n' "$PRIVACY_ENCRYPTION_SECRET" > "$SECRET_FILE"
    chmod 600 "$SECRET_FILE" 2>/dev/null || true
    echo "[Deploy] Generated 256-bit PRIVACY_ENCRYPTION_SECRET in $SECRET_FILE"
  fi
  export PRIVACY_ENCRYPTION_SECRET
fi

# 2. Ensure public-facing ADMIN_PASSWORD unless explicitly disabled (ADMIN_AUTH_DISABLE=true)
ADMIN_PASS_FILE="$VAULT_DIR/.docker-admin-password"
if [ "${ADMIN_AUTH_DISABLE:-false}" != "true" ] && [ -z "${ADMIN_PASSWORD:-}" ]; then
  if [ -f "$ADMIN_PASS_FILE" ]; then
    ADMIN_PASSWORD="$(tr -d '\r\n' < "$ADMIN_PASS_FILE")"
  else
    ADMIN_PASSWORD="$(node -e "process.stdout.write(require('node:crypto').randomBytes(12).toString('base64url'))")"
    umask 077
    printf '%s\n' "$ADMIN_PASSWORD" > "$ADMIN_PASS_FILE"
    chmod 600 "$ADMIN_PASS_FILE" 2>/dev/null || true
    echo "================================================================"
    echo "[Deploy] Initial Counselor Admin Password (saved in vault):"
    echo "  ADMIN_PASSWORD=$ADMIN_PASSWORD"
    echo "  You can override it anytime via .env -> ADMIN_PASSWORD=..."
    echo "================================================================"
  fi
  export ADMIN_PASSWORD
fi

exec node dist/server/server/index.js
