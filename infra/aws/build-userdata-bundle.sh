#!/usr/bin/env bash
# Regenerates the base64 appliance bundle embedded in the CloudFormation UserData and writes it back
# into both the canonical template (infra/aws/cloudformation.yaml) and the copy the landing site
# ships for download (apps/landing/public/cloudformation.yaml).
#
# The EC2 instance has no custom AMI: it boots a stock Amazon Linux 2023 image and unpacks this
# bundle (the compose file, the install/boot scripts and the systemd units) from UserData. So any
# change to one of the bundled files only reaches a launched stack once this script has re-embedded
# it. Run this after editing first-boot.sh, ec2-install.sh, the Caddyfile, taskflow.service, the
# self-host compose file or its postgres init.
#
# The tar is built deterministically (fixed owner, mode source, sort order and mtime) so the blob
# changes only when the inputs do, keeping template diffs honest.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
stg="$(mktemp -d)"
trap 'rm -rf "$stg"' EXIT

mkdir -p "$stg/infra/aws" "$stg/infra/docker/postgres"
cp -p "$root/infra/aws/Caddyfile"                  "$stg/infra/aws/Caddyfile"
cp -p "$root/infra/aws/ec2-install.sh"             "$stg/infra/aws/ec2-install.sh"
cp -p "$root/infra/aws/first-boot.sh"              "$stg/infra/aws/first-boot.sh"
cp -p "$root/infra/aws/taskflow.service"           "$stg/infra/aws/taskflow.service"
cp -p "$root/infra/selfhost/docker-compose.yml"    "$stg/infra/docker/docker-compose.yml"
cp -p "$root/infra/selfhost/postgres/01-app-role.sh" "$stg/infra/docker/postgres/01-app-role.sh"

blob="$(tar --numeric-owner --owner=0 --group=0 --sort=name --mtime='2020-01-01' \
  -C "$stg" -czf - infra | base64 -w0)"

python3 - "$root" "$blob" <<'PY'
import pathlib, re, sys

root, blob = sys.argv[1], sys.argv[2]
canonical = pathlib.Path(root) / "infra/aws/cloudformation.yaml"
text = canonical.read_text()

# Replace the single base64 line between the TFB64 heredoc markers, preserving its 10-space indent.
pattern = re.compile(r"(<<'TFB64'\n)          [^\n]*(\n          TFB64)")
new = pattern.sub(lambda m: m.group(1) + "          " + blob + m.group(2), text, count=1)
if new == text or blob not in new:
    sys.exit("failed to re-embed the bundle: TFB64 markers not found or unchanged")

canonical.write_text(new)
(pathlib.Path(root) / "apps/landing/public/cloudformation.yaml").write_text(new)
print(f"embedded {len(blob)} base64 bytes into both templates")
PY

echo "done"
