#!/usr/bin/env bash
# Build and run the production stack (optimized images, nginx) in Docker, in the background.
#
#   ./scripts/prod.sh up [PUBLIC_URL] [PORT]   build and start; optionally set the public address and web port
#   ./scripts/prod.sh admin EMAIL ["Name"]     create the platform admin with a generated password (printed once)
#   ./scripts/prod.sh status                   containers and their health
#   ./scripts/prod.sh logs                     follow the API and web logs
#   ./scripts/prod.sh down                     stop the stack (keeps the database)
#
# Example behind a host that forwards a port as HTTPS:
#   ./scripts/prod.sh up https://3000-yourbox.example.tech 3000
#
# Needs Docker with Compose v2. Secrets live in .env (created with random values if missing).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT/.env"
COMPOSE=(docker compose -f "$ROOT/infra/docker/docker-compose.yml" --env-file "$ENV_FILE")

env_value() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- || true; }

env_set() {
  local tmp
  tmp="$(mktemp)"
  grep -vE "^$1=" "$ENV_FILE" >"$tmp" || true
  printf '%s=%s\n' "$1" "$2" >>"$tmp"
  mv "$tmp" "$ENV_FILE"; chmod 600 "$ENV_FILE"
}

random_password() {
  if command -v openssl >/dev/null 2>&1; then openssl rand -base64 24 | tr -d '/+=' | head -c 20
  else LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 20; fi
}

configure_address() {
  local url="$1" port="${2:-}"
  if [[ ! "$url" =~ ^https?://[^/]+/?$ ]]; then
    echo "PUBLIC_URL must look like https://host or https://host:port (got: $url)" >&2; exit 2
  fi
  env_set PUBLIC_URL "${url%/}"
  [[ -n "$port" ]] && env_set WEB_HOST_PORT "$port"
  if [[ "$url" =~ ^https?://(localhost|127\.0\.0\.1)(:|/|$) ]]; then
    env_set WEB_BIND_ADDRESS 127.0.0.1
  else
    # Reached through a proxy or port forwarder, so the port can't stay on loopback.
    env_set WEB_BIND_ADDRESS 0.0.0.0
    [[ "$url" == https://* ]] || echo "Warning: production cookies are Secure, so sign-in only works over https." >&2
  fi
}

wait_until_healthy() {
  local port="$1" tries=0
  printf 'Waiting for the app on port %s' "$port"
  until curl -fsS -o /dev/null "http://127.0.0.1:$port/api/health" 2>/dev/null; do
    tries=$((tries + 1))
    if ((tries > 90)); then
      echo; echo "Not healthy after 3 minutes. Check: ./scripts/prod.sh logs" >&2; exit 1
    fi
    printf '.'; sleep 2
  done
  echo " ok"
}

test_settings_notice() {
  local notes=()
  [[ -z "$(env_value TURNSTILE_SECRET_KEY)" ]] && notes+=("CAPTCHA uses Cloudflare's test keys (always pass): set TURNSTILE_SECRET_KEY and VITE_TURNSTILE_SITE_KEY")
  [[ -z "$(env_value SMTP_URL)" ]] && notes+=("emails go to the local Mailpit inbox: set SMTP_URL and MAIL_FROM")
  if ((${#notes[@]})); then
    echo "Test settings still on (fine for testing, not for real users):"
    printf '  - %s\n' "${notes[@]}"
  fi
}

cmd="${1:-up}"
case "$cmd" in
  up)
    [[ -f "$ENV_FILE" ]] || "$ROOT/scripts/dev.sh" env
    [[ -n "${2:-}" ]] && configure_address "$2" "${3:-}"
    port="$(env_value WEB_HOST_PORT)"; port="${port:-8080}"
    "${COMPOSE[@]}" up -d --build --remove-orphans
    wait_until_healthy "$port"
    echo "TaskFlow is running: $(env_value PUBLIC_URL) (port $port on $(env_value WEB_BIND_ADDRESS || true))"
    test_settings_notice
    echo "Create the admin with: ./scripts/prod.sh admin admin@example.com" ;;
  admin)
    email="${2:-}"
    [[ -n "$email" ]] || { echo "Usage: ./scripts/prod.sh admin EMAIL [\"Name\"]" >&2; exit 2; }
    password="$(random_password)"
    ADMIN_PASSWORD="$password" "${COMPOSE[@]}" exec -T -e ADMIN_PASSWORD api \
      node dist/cli/bootstrap-platform-admin.js "$email" "${3:-Platform admin}"
    echo
    echo "Sign in at $(env_value PUBLIC_URL) as $email with password: $password"
    echo "(shown once; if the account already existed, its password was not changed)" ;;
  status)
    "${COMPOSE[@]}" ps ;;
  logs)
    "${COMPOSE[@]}" logs -f --tail 50 api web ;;
  down)
    "${COMPOSE[@]}" down ;;
  *)
    sed -n '2,14p' "$0"; exit 1 ;;
esac
