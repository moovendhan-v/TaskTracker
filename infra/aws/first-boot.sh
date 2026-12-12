#!/usr/bin/env bash
#
# TaskFlow appliance boot script. Runs on every boot via taskflow.service, and is idempotent.
#
#   1. Ensures the per-instance secrets exist in SSM Parameter Store (generated once, on first boot).
#   2. Pulls them into an .env rendered on tmpfs (/run) — RAM, never the disk — so nothing secret is
#      written to the instance volume. SSM (KMS-encrypted) is the only place the secrets persist.
#   3. Renders the rest of the runtime config and starts the Docker stack.
#   4. Fronts the stack with Caddy for automatic HTTPS when a domain is configured.
#
# It reads its instance-specific inputs from /etc/taskflow/instance.env, written by cloud-init from
# the CloudFormation stack: STACK_NAME, AWS_REGION, and optionally TASKFLOW_DOMAIN.
set -euo pipefail

APP_DIR="/opt/taskflow"
RUN_DIR="/run/taskflow"
ENV_FILE="$RUN_DIR/.env"
INSTANCE_ENV="/etc/taskflow/instance.env"
COMPOSE_FILE="$APP_DIR/infra/docker/docker-compose.yml"

log() { echo "[taskflow first-boot] $*"; }

# shellcheck source=/dev/null
[ -f "$INSTANCE_ENV" ] && source "$INSTANCE_ENV"
: "${STACK_NAME:?STACK_NAME must be set in $INSTANCE_ENV}"
: "${AWS_REGION:?AWS_REGION must be set in $INSTANCE_ENV}"
SSM_PREFIX="/taskflow/${STACK_NAME}"

install -d -m 700 "$RUN_DIR"

# A URL-safe random string of the given length (default 32); no shell-special characters.
gen() { openssl rand -base64 64 | tr -dc 'A-Za-z0-9' | head -c "${1:-32}"; }

ssm_name() { echo "$SSM_PREFIX/$1"; }

# Create the secret in SSM on first boot; leave it untouched on later boots so it stays stable
# (the database was initialised with these values and must keep matching them).
ensure_secret() {
  local name="$1" length="${2:-32}"
  if aws ssm get-parameter --region "$AWS_REGION" --name "$(ssm_name "$name")" --with-decryption >/dev/null 2>&1; then
    return 0
  fi
  log "generating $name"
  aws ssm put-parameter --region "$AWS_REGION" --name "$(ssm_name "$name")" \
    --type SecureString --value "$(gen "$length")" --no-overwrite >/dev/null
}

read_secret() {
  aws ssm get-parameter --region "$AWS_REGION" --name "$(ssm_name "$1")" --with-decryption \
    --query 'Parameter.Value' --output text
}

# Better Auth requires at least 32 characters; the database and cache passwords are 28.
ensure_secret BETTER_AUTH_SECRET 48
for s in POSTGRES_PASSWORD APP_DB_OWNER_PASSWORD APP_DB_PASSWORD REDIS_PASSWORD MINIO_ROOT_PASSWORD; do
  ensure_secret "$s" 28
done

# Public address: the configured domain, or the instance's own public DNS name (IMDSv2).
if [ -z "${TASKFLOW_DOMAIN:-}" ]; then
  imds_token="$(curl -sS -X PUT 'http://169.254.169.254/latest/api/token' -H 'X-aws-ec2-metadata-token-ttl-seconds: 300')"
  TASKFLOW_DOMAIN="$(curl -sS -H "X-aws-ec2-metadata-token: $imds_token" 'http://169.254.169.254/latest/meta-data/public-hostname')"
fi
PUBLIC_URL="https://${TASKFLOW_DOMAIN}"
log "public URL: $PUBLIC_URL"

# Render the runtime env on tmpfs. The web container stays on loopback; Caddy is the only public
# listener and terminates TLS, so the app itself is never exposed directly.
umask 077
{
  echo "# Rendered on tmpfs at boot by first-boot.sh — never written to disk, do not edit."
  echo "PUBLIC_URL=${PUBLIC_URL}"
  echo "WEB_BIND_ADDRESS=127.0.0.1"
  echo "WEB_HOST_PORT=8080"
  echo "SIGN_UP_MODE=invite"
  echo "FILE_SCANNER=none"
  echo "POSTGRES_PASSWORD=$(read_secret POSTGRES_PASSWORD)"
  echo "APP_DB_OWNER_PASSWORD=$(read_secret APP_DB_OWNER_PASSWORD)"
  echo "APP_DB_PASSWORD=$(read_secret APP_DB_PASSWORD)"
  echo "BETTER_AUTH_SECRET=$(read_secret BETTER_AUTH_SECRET)"
  echo "REDIS_PASSWORD=$(read_secret REDIS_PASSWORD)"
  echo "MINIO_ROOT_PASSWORD=$(read_secret MINIO_ROOT_PASSWORD)"
} >"$ENV_FILE"
chmod 600 "$ENV_FILE"

log "starting the stack"
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d --remove-orphans

# Automatic HTTPS. Caddy obtains and renews a certificate for the domain and reverse-proxies to the
# web container on loopback. A Let's Encrypt certificate needs a real domain pointed at this
# instance; the default *.compute.amazonaws.com name cannot get one, so sign-in (Secure cookies)
# then needs a domain or an HTTPS load balancer in front — see infra/aws/README.md.
if [ -n "${TASKFLOW_DOMAIN:-}" ] && command -v caddy >/dev/null 2>&1; then
  export TASKFLOW_DOMAIN
  caddy_dir="$APP_DIR/infra/aws"
  log "reloading Caddy for $TASKFLOW_DOMAIN"
  caddy validate --config "$caddy_dir/Caddyfile" && systemctl reload caddy 2>/dev/null || systemctl restart caddy || true
fi

log "done"
