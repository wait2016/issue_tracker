#!/usr/bin/env bash
set -euo pipefail

SERVER_DIR="${1:-$(pwd)/server}"
APP_NAME="${APP_NAME:-ngpm-api}"
IMAGE_NAME="${IMAGE_NAME:-ngpm-api:latest}"
HOST_PORT="${HOST_PORT:-6002}"
CONTAINER_PORT="${CONTAINER_PORT:-3000}"
MYSQL_CONTAINER_NAME="${MYSQL_CONTAINER_NAME:-ngpm-mysql}"

if ! command -v docker >/dev/null 2>&1; then
  echo "[ERROR] docker 未安装，无法部署" >&2
  exit 1
fi

if [[ ! -f "$SERVER_DIR/Dockerfile" ]]; then
  echo "[ERROR] 未找到 Dockerfile: $SERVER_DIR/Dockerfile" >&2
  exit 1
fi

# 自动探测数据库配置（可被外部环境变量覆盖）
if [[ -z "${DB_HOST:-}" ]] && docker inspect "$MYSQL_CONTAINER_NAME" >/dev/null 2>&1; then
  DB_HOST="$(docker inspect -f '{{range.NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$MYSQL_CONTAINER_NAME")"
fi

if [[ -z "${DB_PASSWORD:-}" ]] && docker inspect "$MYSQL_CONTAINER_NAME" >/dev/null 2>&1; then
  DB_PASSWORD="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$MYSQL_CONTAINER_NAME" | awk -F= '/^MYSQL_ROOT_PASSWORD=/{print $2; exit}')"
fi

DB_PORT="${DB_PORT:-3306}"
DB_USER="${DB_USER:-root}"
DB_NAME="${DB_NAME:-issue_tracker}"
FRONTEND_ORIGIN="${FRONTEND_ORIGIN:-*}"
JWT_SECRET="${JWT_SECRET:-dev-secret}"
AUTO_REMINDER_INTERVAL_MS="${AUTO_REMINDER_INTERVAL_MS:-60000}"
AUTO_ESCALATE_AFTER_REMINDERS="${AUTO_ESCALATE_AFTER_REMINDERS:-3}"
SMTP_HOST="${SMTP_HOST:-}"
SMTP_PORT="${SMTP_PORT:-465}"
SMTP_SECURE="${SMTP_SECURE:-true}"
SMTP_USER="${SMTP_USER:-}"
SMTP_PASS="${SMTP_PASS:-}"
FROM_EMAIL="${FROM_EMAIL:-}"

if [[ -z "${DB_HOST:-}" || -z "${DB_PASSWORD:-}" ]]; then
  echo "[ERROR] DB_HOST / DB_PASSWORD 不能为空（可通过 GitHub Secrets 提供）" >&2
  exit 1
fi

echo "[INFO] 开始构建镜像: $IMAGE_NAME"
docker build -t "$IMAGE_NAME" "$SERVER_DIR"

echo "[INFO] 重建容器: $APP_NAME"
docker rm -f "$APP_NAME" >/dev/null 2>&1 || true

docker run -d \
  --name "$APP_NAME" \
  --restart unless-stopped \
  -p "$HOST_PORT:$CONTAINER_PORT" \
  -e DB_HOST="$DB_HOST" \
  -e DB_PORT="$DB_PORT" \
  -e DB_USER="$DB_USER" \
  -e DB_PASSWORD="$DB_PASSWORD" \
  -e DB_NAME="$DB_NAME" \
  -e FRONTEND_ORIGIN="$FRONTEND_ORIGIN" \
  -e JWT_SECRET="$JWT_SECRET" \
  -e AUTO_REMINDER_INTERVAL_MS="$AUTO_REMINDER_INTERVAL_MS" \
  -e AUTO_ESCALATE_AFTER_REMINDERS="$AUTO_ESCALATE_AFTER_REMINDERS" \
  -e SMTP_HOST="$SMTP_HOST" \
  -e SMTP_PORT="$SMTP_PORT" \
  -e SMTP_SECURE="$SMTP_SECURE" \
  -e SMTP_USER="$SMTP_USER" \
  -e SMTP_PASS="$SMTP_PASS" \
  -e FROM_EMAIL="$FROM_EMAIL" \
  "$IMAGE_NAME" >/dev/null

sleep 3

echo "[INFO] 健康检查: http://127.0.0.1:${HOST_PORT}/api/health"
curl -fsS "http://127.0.0.1:${HOST_PORT}/api/health" >/dev/null

echo "[OK] 部署成功：$APP_NAME 已运行在端口 $HOST_PORT"