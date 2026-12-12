#!/usr/bin/env bash
#
# Provisions the TaskFlow appliance AMI on an Amazon Linux 2023 build instance. Run as root by
# Packer. Bakes everything the appliance needs so first boot does no building and no pulling:
# Docker + compose, Caddy, the AWS CLI, the app at /opt/taskflow, the prebuilt app images and the
# third-party images, and the enabled (not started) taskflow.service. Finishes with the Marketplace
# hygiene cleanup (no secrets, no stray keys, no history, SSH hardened).
set -euxo pipefail

APP_DIR="/opt/taskflow"
CADDY_VERSION="2.8.4"

# ── Base packages ──────────────────────────────────────────────────────────
dnf -y update
dnf -y install docker e2fsprogs tar unzip shadow-utils libcap

# ── AWS CLI v2 (first-boot.sh uses `aws ssm`) ──────────────────────────────
if ! command -v aws >/dev/null 2>&1; then
  tmp="$(mktemp -d)"
  curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o "$tmp/awscliv2.zip"
  unzip -q "$tmp/awscliv2.zip" -d "$tmp"
  "$tmp/aws/install"
  rm -rf "$tmp"
fi

# ── Docker + compose plugin ────────────────────────────────────────────────
systemctl enable docker
systemctl start docker
# The compose v2 plugin (al2023's docker package does not bundle it).
install -d /usr/libexec/docker/cli-plugins
COMPOSE_VERSION="v2.32.4"
curl -fsSL "https://github.com/docker/compose/releases/download/${COMPOSE_VERSION}/docker-compose-linux-x86_64" \
  -o /usr/libexec/docker/cli-plugins/docker-compose
chmod +x /usr/libexec/docker/cli-plugins/docker-compose
docker compose version

# ── Caddy (automatic HTTPS) ────────────────────────────────────────────────
tmp="$(mktemp -d)"
curl -fsSL "https://github.com/caddyserver/caddy/releases/download/v${CADDY_VERSION}/caddy_${CADDY_VERSION}_linux_amd64.tar.gz" \
  -o "$tmp/caddy.tar.gz"
tar -xzf "$tmp/caddy.tar.gz" -C "$tmp" caddy
install -m 0755 "$tmp/caddy" /usr/bin/caddy
rm -rf "$tmp"
setcap 'cap_net_bind_service=+ep' /usr/bin/caddy || true
groupadd --system caddy || true
useradd --system --gid caddy --home-dir /var/lib/caddy --shell /usr/sbin/nologin \
  --comment "Caddy web server" caddy || true
install -d -o caddy -g caddy /var/lib/caddy /etc/caddy
install -d -m 0755 /etc/taskflow

# Caddy reads the config shipped with the app; first-boot.sh writes the domain into caddy.env.
ln -sf "$APP_DIR/infra/aws/Caddyfile" /etc/caddy/Caddyfile
: >/etc/taskflow/caddy.env

cat >/etc/systemd/system/caddy.service <<'UNIT'
[Unit]
Description=Caddy (TaskFlow appliance TLS front door)
After=network-online.target
Wants=network-online.target

[Service]
User=caddy
Group=caddy
EnvironmentFile=-/etc/taskflow/caddy.env
ExecStart=/usr/bin/caddy run --environ --config /etc/caddy/Caddyfile --adapter caddyfile
ExecReload=/usr/bin/caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile --force
TimeoutStopSec=5s
LimitNOFILE=1048576
Restart=on-failure
AmbientCapabilities=CAP_NET_BIND_SERVICE

[Install]
WantedBy=multi-user.target
UNIT
systemctl enable caddy   # started/reloaded by first-boot.sh once a domain is configured

# ── App ────────────────────────────────────────────────────────────────────
install -d "$APP_DIR"
tar -xzf /tmp/taskflow-src.tar.gz -C "$APP_DIR"
rm -f /tmp/taskflow-src.tar.gz

COMPOSE_FILE="$APP_DIR/infra/docker/docker-compose.yml"

# Build the app images and pull the third-party ones, so first boot starts offline-fast. The
# compose file has required ${VAR:?} secrets; they are only needed at runtime, but compose still
# interpolates them while parsing, so hand it throwaway placeholders just for build/pull.
BUILD_ENV="$(mktemp)"
cat >"$BUILD_ENV" <<'ENV'
POSTGRES_PASSWORD=build-placeholder
APP_DB_OWNER_PASSWORD=build-placeholder
APP_DB_PASSWORD=build-placeholder
BETTER_AUTH_SECRET=build-placeholder-build-placeholder-32
REDIS_PASSWORD=build-placeholder
MINIO_ROOT_PASSWORD=build-placeholder
ENV

docker compose -f "$COMPOSE_FILE" --env-file "$BUILD_ENV" build api web
docker compose -f "$COMPOSE_FILE" --env-file "$BUILD_ENV" pull --ignore-buildable
rm -f "$BUILD_ENV"

# NOTE: never `docker compose up` here — that would create named volumes under
# /var/lib/docker/volumes, which first-boot.sh mounts the data disk over at runtime.

# ── systemd unit for the appliance ─────────────────────────────────────────
chmod 0755 "$APP_DIR/infra/aws/first-boot.sh"
install -m 0644 "$APP_DIR/infra/aws/taskflow.service" /etc/systemd/system/taskflow.service
systemctl daemon-reload
systemctl enable taskflow.service   # runs at first boot, after cloud-init writes instance.env

# ── Marketplace hygiene ────────────────────────────────────────────────────
# SSH: key-based only, no root login. (sshd must stay installed/enabled for the AMI scanner.)
sed -i -E 's/^#?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i -E 's/^#?PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config
systemctl enable sshd

dnf clean all
# Remove anything secret or machine-specific baked during the build.
rm -rf /var/lib/cloud/instances/* /var/lib/cloud/data/* || true
rm -f /etc/ssh/ssh_host_* || true           # regenerated on first boot
rm -f /home/ec2-user/.ssh/authorized_keys || true
rm -f /root/.ssh/authorized_keys || true
find /root /home -maxdepth 2 -name '.bash_history' -delete || true
: >/var/log/messages 2>/dev/null || true
: >/var/log/secure 2>/dev/null || true

echo "provision.sh: done"
