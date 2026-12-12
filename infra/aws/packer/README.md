# Building the TaskFlow appliance AMI

Packer build that bakes the whole stack onto Amazon Linux 2023, producing the AMI the
CloudFormation template (`../cloudformation.yaml`) launches. This is step 2 of
[`../MARKETPLACE_LAUNCH.md`](../MARKETPLACE_LAUNCH.md).

| File | What it is |
| --- | --- |
| `taskflow.pkr.hcl` | Packer template: Amazon Linux 2023 base, IMDSv2, encrypted gp3 root. |
| `provision.sh` | Runs on the build instance: installs Docker + compose, Caddy, the AWS CLI; lays down the app; builds the app images and pulls the third-party ones; enables `taskflow.service`; does the Marketplace hygiene cleanup. |
| `build.sh` | Wrapper: snapshots the repo with `git archive` and runs Packer. |

## Prerequisites

- [Packer](https://developer.hashicorp.com/packer/install) installed.
- AWS CLI configured with credentials in your **seller account** that can create EC2 build
  resources (instance, security group, key pair, AMI).
- Outbound internet from the build instance (default VPC/subnet is fine).

## Build

```bash
AWS_REGION=us-east-1 infra/aws/packer/build.sh
```

Pass extra Packer vars after the command, e.g. a bigger build instance:

```bash
infra/aws/packer/build.sh -var instance_type=m5.large
```

The build takes a while — it compiles the `api` and `web` images from source and pulls the
database, cache and object-storage images so **first boot does no building and no pulling**.

## After the build

1. Note the new AMI id from Packer's output.
2. Share it with AWS Marketplace and run the **self-service security scan**; fix findings and
   re-scan until clean.
3. Put the scanned AMI id into the `RegionMap` in `../cloudformation.yaml` for each region you
   publish.

## What's baked (and what isn't)

- **Baked:** the app at `/opt/taskflow`, all container images, Docker + compose, Caddy, the AWS
  CLI, and `taskflow.service` (enabled, not started).
- **Not baked (by design):** any secret — `first-boot.sh` generates per-instance secrets into SSM
  on first boot and renders them to tmpfs; and any stateful data — it lives on the separate data
  volume the CloudFormation template attaches, mounted over `/var/lib/docker/volumes` at boot.
- **SSH:** `sshd` is left installed and enabled (the AMI scanner connects over SSH), with password
  auth and root login disabled. The shipped CloudFormation stack still keeps port 22 closed by
  default and expects admins to use SSM Session Manager.

## Notes

- Pins: Caddy and the compose plugin are pinned in `provision.sh`; bump them there.
- The provisioner never runs `docker compose up`, so no named volumes are created in the image —
  important, because the data volume is mounted over `/var/lib/docker/volumes` at runtime.
