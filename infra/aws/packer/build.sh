#!/usr/bin/env bash
#
# Build the TaskFlow appliance AMI from the current repo checkout.
#
#   AWS_REGION=us-east-1 infra/aws/packer/build.sh
#
# Snapshots the committed tree with `git archive` (no node_modules, no .git), then runs Packer.
# Needs: packer, the AWS CLI configured with credentials that can create EC2 build resources, and
# outbound internet. Pass extra Packer args after the script name, e.g.:
#
#   infra/aws/packer/build.sh -var instance_type=m5.large
#
set -euo pipefail

REPO_ROOT="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
PACKER_DIR="$REPO_ROOT/infra/aws/packer"
REGION="${AWS_REGION:-us-east-1}"

REF="$(git -C "$REPO_ROOT" rev-parse --short HEAD)"
TARBALL="$(mktemp -d)/taskflow-src-${REF}.tar.gz"
echo "==> snapshotting ${REF} -> ${TARBALL}"
git -C "$REPO_ROOT" archive --format=tar.gz -o "$TARBALL" HEAD

echo "==> packer init"
packer init "$PACKER_DIR"

echo "==> packer build (region ${REGION})"
packer build \
  -var "src_tarball=${TARBALL}" \
  -var "region=${REGION}" \
  "$@" \
  "$PACKER_DIR"

rm -f "$TARBALL"
echo "==> done. Share the new AMI with AWS Marketplace, run the scan, then set it in the RegionMap"
echo "    in infra/aws/cloudformation.yaml. See infra/aws/MARKETPLACE_LAUNCH.md."
