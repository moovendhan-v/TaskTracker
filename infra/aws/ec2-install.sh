#!/usr/bin/env bash
#
# Prepares a stock Amazon Linux 2023 instance to run the TaskFlow appliance in the "pull at boot"
# model: it installs Docker + the compose plugin, the AWS CLI and Caddy, then enables the services
# that first-boot.sh drives. first-boot.sh then pulls the prebuilt images from GHCR and starts the
# stack — so there is no custom AMI to build or maintain.
#
# Run as root by cloud-init (the CloudFormation UserData), after it has extracted the app bundle to
# /opt/taskflow and written /etc/taskflow/instance.env. Idempotent enough to re-run.
set -euxo pipefail

APP_DIR="/opt/taskflow"
CADDY_VERSION="2.8.4"
COMPOSE_VERSION="v2.32.4"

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
install -d /usr/libexec/docker/cli-plugins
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
ln -sf "$APP_DIR/infra/aws/Caddyfile" /etc/caddy/Caddyfile
[ -f /etc/taskflow/caddy.env ] || : >/etc/taskflow/caddy.env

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

# ── Appliance service ──────────────────────────────────────────────────────
chmod 0755 "$APP_DIR/infra/aws/first-boot.sh"
install -m 0644 "$APP_DIR/infra/aws/taskflow.service" /etc/systemd/system/taskflow.service
systemctl daemon-reload
systemctl enable caddy                 # started/reloaded by first-boot.sh once a domain is set
systemctl enable --now taskflow.service # renders secrets, pulls images and starts the stack

echo "ec2-install.sh: done"
