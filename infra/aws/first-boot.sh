#!/usr/bin/env bash
#
# TaskFlow appliance boot script. Runs on every boot via taskflow.service, and is idempotent.
#
#   1. Mounts the dedicated, encrypted data volume at Docker's volume root so all stateful data
#      (database, uploads) lives on a disk that survives instance replacement — never on the OS disk.
#   2. Ensures the per-instance secrets exist in SSM Parameter Store (generated once, on first boot).
#   3. Pulls them into an .env rendered on tmpfs (/run) — RAM, never the disk — so nothing secret is
#      written to the instance volume. SSM (KMS-encrypted) is the only place the secrets persist.
#   4. Renders the rest of the runtime config and starts the Docker stack.
#   5. Fronts the stack with Caddy for automatic HTTPS when a domain is configured.
#   6. Waits for the app to answer, then signals the CloudFormation readiness handle (success or
#      failure) so the stack only reports success once TaskFlow is actually up.
#
# It reads its instance-specific inputs from /etc/taskflow/instance.env, written by cloud-init from
# the CloudFormation stack: STACK_NAME, AWS_REGION, optionally TASKFLOW_DOMAIN, and WAIT_HANDLE_URL.
set -euo pipefail

# Base-path prefix, for testing only. Empty in production and on the instance, so every path below
# is its real absolute path; the boot smoke-test (infra/aws/test/boot-smoke.sh) points it at a temp
# directory so this script can run unprivileged, with the system commands it calls stubbed.
PREFIX="${TASKFLOW_ROOT_PREFIX:-}"

APP_DIR="${PREFIX}/opt/taskflow"
RUN_DIR="${PREFIX}/run/taskflow"
ENV_FILE="$RUN_DIR/.env"
INSTANCE_ENV="${PREFIX}/etc/taskflow/instance.env"
COMPOSE_FILE="$APP_DIR/infra/docker/docker-compose.yml"
DATA_MOUNT="${PREFIX}/var/lib/docker/volumes"
DATA_LABEL="taskflow-data"
WEB_PORT="8080"

log() { echo "[taskflow first-boot] $*"; }

# shellcheck source=/dev/null
[ -f "$INSTANCE_ENV" ] && source "$INSTANCE_ENV"
: "${STACK_NAME:?STACK_NAME must be set in $INSTANCE_ENV}"
: "${AWS_REGION:?AWS_REGION must be set in $INSTANCE_ENV}"
SSM_PREFIX="/taskflow/${STACK_NAME}"

# ── CloudFormation readiness signalling ────────────────────────────────────
# Signal SUCCESS once, at the end; signal FAILURE on any error exit (via the trap) so a broken
# boot rolls the stack back instead of looking healthy. No-op when not launched from CloudFormation.
SIGNALLED=0
signal() {
  local status="$1" reason="$2"
  [ "$SIGNALLED" = 1 ] && return 0
  SIGNALLED=1
  [ -z "${WAIT_HANDLE_URL:-}" ] && return 0
  curl -sS -X PUT -H 'Content-Type:' \
    --data-binary "{\"Status\":\"${status}\",\"Reason\":\"${reason}\",\"UniqueId\":\"taskflow-first-boot\",\"Data\":\"${status}\"}" \
    "$WAIT_HANDLE_URL" >/dev/null 2>&1 || true
}
trap 'rc=$?; if [ $rc -ne 0 ]; then signal FAILURE "first-boot failed (exit ${rc})"; fi' EXIT

# ── Data volume: mount the dedicated EBS volume at Docker's volume root ─────
# All stateful named volumes (pgdata, miniodata) then persist on a disk that is kept when the
# instance is replaced. Container images stay on the OS disk (baked into the AMI).
mount_data_volume() {
  if mountpoint -q "$DATA_MOUNT"; then
    log "data volume already mounted at $DATA_MOUNT"
    return 0
  fi

  local root_part root_disk dev=""
  root_part="$(findmnt -no SOURCE /)"
  root_disk="/dev/$(lsblk -no PKNAME "$root_part" | head -1)"

  # The volume attaches shortly after launch; wait for a non-root disk to appear (up to ~2 min).
  for _ in $(seq 1 24); do
    dev="$(lsblk -dpno NAME,TYPE | awk '$2=="disk"{print $1}' | grep -v "^${root_disk}$" | head -1 || true)"
    [ -n "$dev" ] && break
    sleep 5
  done
  if [ -z "$dev" ]; then
    log "ERROR: no data volume found (expected a second EBS disk)"
    return 1
  fi
  log "data volume device: $dev"

  # Format only a blank disk; an existing filesystem (reattached volume) is left untouched.
  if ! blkid "$dev" >/dev/null 2>&1; then
    log "formatting $dev ext4 (label $DATA_LABEL)"
    mkfs.ext4 -L "$DATA_LABEL" "$dev"
  fi

  mkdir -p "$DATA_MOUNT"
  # Stop Docker so nothing holds the volume dir, mount over it, then restart. On later boots fstab
  # (nofail) mounts it before Docker starts, so this block is skipped.
  systemctl stop docker docker.socket >/dev/null 2>&1 || true
  mount -L "$DATA_LABEL" "$DATA_MOUNT"
  if ! grep -q "LABEL=${DATA_LABEL}" /etc/fstab; then
    echo "LABEL=${DATA_LABEL} ${DATA_MOUNT} ext4 defaults,nofail 0 2" >>/etc/fstab
  fi
  systemctl start docker
  log "mounted data volume at $DATA_MOUNT"
}

mount_data_volume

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
# A user-supplied domain can get a real Let's Encrypt certificate; the default
# *.compute.amazonaws.com hostname cannot (Let's Encrypt refuses it by policy), so in that case
# Caddy falls back to its internal self-signed CA so HTTPS still works out of the box.
if [ -z "${TASKFLOW_DOMAIN:-}" ]; then
  imds_token="$(curl -sS -X PUT 'http://169.254.169.254/latest/api/token' -H 'X-aws-ec2-metadata-token-ttl-seconds: 300')"
  TASKFLOW_DOMAIN="$(curl -sS -H "X-aws-ec2-metadata-token: $imds_token" 'http://169.254.169.254/latest/meta-data/public-hostname')"
  TASKFLOW_TLS_DIRECTIVE="tls internal"
else
  TASKFLOW_TLS_DIRECTIVE=""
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
  echo "WEB_HOST_PORT=${WEB_PORT}"
  echo "SIGN_UP_MODE=invite"
  echo "FILE_SCANNER=none"
  echo "POSTGRES_PASSWORD=$(read_secret POSTGRES_PASSWORD)"
  echo "APP_DB_OWNER_PASSWORD=$(read_secret APP_DB_OWNER_PASSWORD)"
  echo "APP_DB_PASSWORD=$(read_secret APP_DB_PASSWORD)"
  echo "BETTER_AUTH_SECRET=$(read_secret BETTER_AUTH_SECRET)"
  echo "REDIS_PASSWORD=$(read_secret REDIS_PASSWORD)"
  echo "MINIO_ROOT_PASSWORD=$(read_secret MINIO_ROOT_PASSWORD)"
  # Image source, when set in instance.env (the pull-at-boot deployment pins these; the baked AMI
  # leaves them unset and the compose file's defaults apply).
  [ -n "${TASKFLOW_IMAGE_REPO:-}" ] && echo "TASKFLOW_IMAGE_REPO=${TASKFLOW_IMAGE_REPO}"
  [ -n "${TASKFLOW_VERSION:-}" ] && echo "TASKFLOW_VERSION=${TASKFLOW_VERSION}"
  # Outgoing mail, when configured on the stack (SmtpUrl/MailFrom parameters). Left blank, these
  # lines are omitted and the compose file's defaults apply, which point SMTP at the bundled Mailpit
  # inbox so mail is caught locally rather than delivered. Written to the --env-file verbatim (no
  # quoting): docker reads the whole line after '=' as the value, so a MailFrom with spaces is fine.
  [ -n "${TASKFLOW_SMTP_URL:-}" ] && echo "SMTP_URL=${TASKFLOW_SMTP_URL}"
  [ -n "${TASKFLOW_MAIL_FROM:-}" ] && echo "MAIL_FROM=${TASKFLOW_MAIL_FROM}"
} >"$ENV_FILE"
chmod 600 "$ENV_FILE"

# Pull the images this compose file references. `--ignore-buildable` skips images with a `build:`
# section (the baked AMI already built the app images), so on that path this only refreshes the
# third-party images; on a pull-at-boot instance it fetches the prebuilt app images from the
# registry. A denial here almost always means the images are still private — fail fast with a clear
# reason (surfaced in the stack's Events) rather than letting it reappear later as an opaque error.
log "pulling images from ${TASKFLOW_IMAGE_REPO:-ghcr.io/moovendhan-v}"
pull_log="$(mktemp)"
if ! docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" pull --ignore-buildable >"$pull_log" 2>&1; then
  cat "$pull_log" >&2
  if grep -Eqi 'denied|unauthorized|forbidden|manifest unknown|not found|requested access to the resource is denied' "$pull_log"; then
    reason="Cannot pull the TaskFlow images from ${TASKFLOW_IMAGE_REPO:-ghcr.io/moovendhan-v} (access denied). Publish taskflow-api and taskflow-web and set both GHCR packages to public, then recreate the stack."
    log "ERROR: $reason"
    rm -f "$pull_log"
    signal FAILURE "$reason"
    exit 1
  fi
  # Other errors (a transient network hiccup, or the baked-AMI path where the images already exist
  # locally): don't fail here — `docker compose up` below is the real gate.
  log "WARN: image pull reported errors; continuing (the start step will catch a real problem)"
fi
rm -f "$pull_log"

log "starting the stack"
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d --remove-orphans

# HTTPS. Caddy obtains a certificate for the domain and reverse-proxies to the web container on
# loopback. With a user-supplied domain pointed at this instance, Caddy gets a real Let's Encrypt
# certificate; without one, TASKFLOW_TLS_DIRECTIVE is "tls internal" so Caddy uses its own
# self-signed CA (the default *.compute.amazonaws.com name cannot get a Let's Encrypt cert). Either
# way HTTPS comes up, so Secure cookies (sign-in) work — see infra/aws/README.md.
if [ -n "${TASKFLOW_DOMAIN:-}" ] && command -v caddy >/dev/null 2>&1; then
  caddy_dir="$APP_DIR/infra/aws"
  log "configuring Caddy for $TASKFLOW_DOMAIN (${TASKFLOW_TLS_DIRECTIVE:-lets-encrypt})"
  # The baked caddy.service reads these from this env file (EnvironmentFile), so a restart picks
  # them up. Written here, not on the instance disk image.
  install -d -m 755 "${PREFIX}/etc/taskflow"
  {
    printf 'TASKFLOW_DOMAIN=%s\n' "$TASKFLOW_DOMAIN"
    printf 'TASKFLOW_TLS_DIRECTIVE=%s\n' "${TASKFLOW_TLS_DIRECTIVE:-}"
  } >"${PREFIX}/etc/taskflow/caddy.env"
  # Pass both into validate's environment. The Caddyfile site address is {$TASKFLOW_DOMAIN}, and if
  # it is empty the line collapses to a bare `{` that Caddy reads as a global-options block, failing
  # with "unrecognized global option"; {$TASKFLOW_TLS_DIRECTIVE} expands to the TLS directive (or a
  # blank line when empty). Without this the check fails, caddy is never (re)started, and HTTPS stays
  # down. The caddy.service reads the same values from /etc/taskflow/caddy.env at runtime.
  if TASKFLOW_DOMAIN="$TASKFLOW_DOMAIN" TASKFLOW_TLS_DIRECTIVE="${TASKFLOW_TLS_DIRECTIVE:-}" \
       caddy validate --config "$caddy_dir/Caddyfile" --adapter caddyfile; then
    systemctl restart caddy || true
  fi
fi

# Wait for the app to answer on loopback before reporting the stack ready (up to ~4 min).
log "waiting for the app to come up"
ready=0
for _ in $(seq 1 48); do
  if curl -fsS -o /dev/null "http://127.0.0.1:${WEB_PORT}/"; then
    ready=1
    break
  fi
  sleep 5
done
if [ "$ready" != 1 ]; then
  log "ERROR: the app did not answer in time"
  exit 1
fi

signal SUCCESS "TaskFlow is up at ${PUBLIC_URL}"
log "done"
