# TaskFlow on AWS (Marketplace appliance)

This directory holds everything needed to ship TaskFlow as a self-hosted appliance on the AWS
Marketplace, delivered as a **CloudFormation stack** (an AMI plus this template), and to run the
same image on-prem.

| File | What it is |
| --- | --- |
| `cloudformation.yaml` | The launch template: one EC2 instance in your VPC/subnet, a scoped IAM role, a security group, an Elastic IP, a separate retained data volume, scheduled backups, an auto-recovery alarm, and a readiness gate. |
| `first-boot.sh` | Runs on every boot: mounts the data volume, generates/pulls per-instance secrets, starts the stack, and signals CloudFormation when the app is up. |
| `ec2-install.sh` | One-time package install (Docker, compose, Caddy, AWS CLI) run from UserData on a stock AMI, before `first-boot.sh`. |
| `taskflow.service` | systemd unit that runs `first-boot.sh` once per boot. |
| `Caddyfile` | Automatic HTTPS (Let's Encrypt) in front of the app when a domain is set. |
| `build-userdata-bundle.sh` | Regenerates the base64 appliance bundle embedded in the template's UserData and writes it into both `cloudformation.yaml` and the landing-site copy. **Run it after editing any bundled file** (the scripts above, the Caddyfile, `taskflow.service`, or the self-host compose/postgres files). |
| `test/boot-smoke.sh` | Local boot smoke-test — runs the real `first-boot.sh` from the embedded bundle with system commands stubbed (no AWS, EC2, Docker daemon or root). Also fails if the bundle has drifted from its sources. Runs in CI. |
| `packer/` | Packer build that bakes the appliance AMI (Amazon Linux 2023) the template launches — see [`packer/README.md`](./packer/README.md). |

### Developing the boot flow

The scripts and compose file are shipped inside the CloudFormation UserData as a deterministic
gzip+base64 bundle, so a change to one of them only reaches a launched stack once the bundle is
re-embedded. After editing a bundled file:

```bash
bash infra/aws/build-userdata-bundle.sh   # regenerate + re-embed the bundle
bash infra/aws/test/boot-smoke.sh         # verify the boot still signals correctly
```

The smoke-test asserts the two outcomes that have cost real instances: `instance.env` must stay
sourceable (an unquoted presigned WaitHandle URL truncates it and the stack times out with
"Received 0 conditions"), and a denied image pull must fail fast with a clear reason instead of
hanging.

To publish this as a paid Marketplace product (seller registration, AMI scan, listing, pricing and
a free trial), follow [`MARKETPLACE_LAUNCH.md`](./MARKETPLACE_LAUNCH.md).

## Production hardening

This is a single-instance appliance (no multi-AZ / HA; an optional managed database comes later),
hardened so a paying customer's data and uptime are safe:

- **Data survives the instance.** All stateful data (PostgreSQL, uploads) lives on a **separate,
  encrypted EBS volume** mounted at Docker's volume root, not on the OS disk. Its `DeletionPolicy`
  is `Snapshot`, so replacing the instance keeps the data and deleting the stack leaves a restorable
  snapshot behind. Container images stay baked on the OS disk.
- **Automated backups.** AWS Backup snapshots the data volume on a schedule (`BackupScheduleCron`,
  daily by default) and keeps them for `BackupRetentionDays` (7 by default; set `0` to turn off).
- **Readiness gate.** The stack only reports `CREATE_COMPLETE` once `first-boot.sh` has brought the
  stack up and the app answers — a failed boot rolls the stack back instead of looking healthy
  (via a `WaitCondition`, timeout 15 min).
- **Self-healing.** A CloudWatch alarm auto-recovers the instance in place on a system
  status-check failure (same instance id, volumes reattach).
- **Admin access without an open port.** The instance joins SSM, so you get a shell over **Session
  Manager** — no SSH port, no key pair. SSH (port 22) is **off by default**; enable it only if you
  need it (`EnableSsh=yes`, then narrow `SshAllowedCidr`).
- **Bring-your-own network and keys.** You pick the `VpcId` and `SubnetId`; optionally set
  `KmsKeyId` to encrypt both volumes with a customer-managed KMS key instead of the default.

## How secrets are handled

An appliance must not ship with shared secrets, and a read-only attacker (a stolen EBS snapshot,
another account on the box, the AMI image itself) must find nothing usable at rest.

- On **first boot**, `first-boot.sh` generates a unique database password, `BETTER_AUTH_SECRET`,
  Redis and storage passwords, and stores them in **SSM Parameter Store as `SecureString`**
  (KMS-encrypted with the free, AWS-managed `aws/ssm` key). The instance's IAM role can read and
  write **only** `/taskflow/<stack-name>/*` — nothing else in the account.
- On **every boot**, the secrets are pulled from SSM and rendered into an `.env` under `/run`
  (**tmpfs — RAM, not disk**). The stack reads that file. The instance's disk never holds a
  plaintext secret; SSM is the only place they persist, so they survive reboots even though tmpfs
  is wiped.
- The database and uploads live on a **separate, encrypted EBS data volume** (see Production
  hardening above), so data at rest is covered and survives instance replacement.

The honest limit (same as every self-hosted product): a user with live **root** on the instance
can still reach the running process and the instance role. That's their own box; the goal here is
to defeat read-only/offline access and to never ship a shared secret, both of which this does.

On-prem, set `SECRETS_DRIVER=file` (see `apps/api/src/config/secrets/`) and mount Docker secrets or
systemd-encrypted credentials at the `*_FILE` paths instead of using SSM.

## First-run setup

There is no baked-in admin. The first visitor to the running instance gets the **setup wizard**
(`/setup`), which creates the platform admin. To stop a stranger who finds the URL first from
claiming the instance, the wizard needs a one-time **setup token** that the app prints only to its
log. Read it over SSM Session Manager (no SSH needed):

```bash
aws ssm start-session --region <region> --target <instance-id>
# then, on the instance:
sudo docker compose -f /opt/taskflow/infra/docker/docker-compose.yml --env-file /run/taskflow/.env logs api 2>&1 | grep "SETUP TOKEN"
```

The CloudFormation stack's **Outputs** tab shows the Session Manager command, this log command, and
the URL.

## Launching

The template boots a stock **Amazon Linux 2023** AMI (resolved automatically per region via SSM —
no AMI id to fill in) and **pulls the prebuilt images from the public registry at first boot**. So
there is nothing to build; you only need the images published and public.

1. Publish the images and make them public: push a `v*` tag (or run the **Release images** workflow)
   to build and push `taskflow-api` / `taskflow-web` to GHCR, then set both packages to **public**
   (GHCR → package → Package settings → Change visibility). Leave `TaskflowVersion` as `latest`, or
   pin it to a tag (e.g. `v0.1.0`). To pull from somewhere other than the default public GHCR
   namespace, set `TaskflowImageRepo`.
2. Create the stack (pick a VPC and a **public** subnet; SSH stays off — you administer over
   Session Manager):
   ```bash
   aws cloudformation create-stack \
     --stack-name taskflow \
     --template-body file://cloudformation.yaml \
     --capabilities CAPABILITY_IAM \
     --parameters \
       ParameterKey=VpcId,ParameterValue=vpc-0abc123 \
       ParameterKey=SubnetId,ParameterValue=subnet-0def456 \
       ParameterKey=DomainName,ParameterValue=tasks.example.com
   ```
   To enable classic SSH instead, add
   `ParameterKey=EnableSsh,ParameterValue=yes ParameterKey=KeyName,ParameterValue=my-key ParameterKey=SshAllowedCidr,ParameterValue=203.0.113.4/32`.
3. Point the domain's A record at the stack's `PublicIP` output.
4. Open the `URL` output and run the setup wizard. (The stack reports `CREATE_COMPLETE` only once
   the app is actually answering.)

### HTTPS and the domain

Sign-in uses `Secure` cookies, so the app needs HTTPS. With a `DomainName` set and pointed at the
instance, Caddy issues a certificate automatically. Without a domain, the default
`*.compute.amazonaws.com` name **cannot** get a Let's Encrypt certificate, so add a domain (or put
an HTTPS load balancer / CloudFront in front) before real sign-in works.

## AMI build checklist (optional — baked-AMI / AWS Marketplace route)

You do **not** need this for the launch above, which pulls images at boot. It applies only if you
instead bake a self-contained AMI (e.g. for an AWS Marketplace AMI listing, which requires the app
to be in the image). Build the AMI in your own account with the stack baked in (see `packer/`), then
meet the Marketplace AMI policies:

- [ ] App checked out at `/opt/taskflow`; Docker + compose plugin and Caddy installed.
- [ ] Prebuilt images present (`taskflow-api:local`, `taskflow-web:local`) so nothing builds at boot.
- [ ] `taskflow.service` installed and enabled; `first-boot.sh` executable.
- [ ] `awscli`, `e2fsprogs` (mkfs.ext4) and the SSM agent present (SSM agent ships with Amazon Linux).
- [ ] **No default or hardcoded passwords** anywhere in the image (secrets are generated at boot).
- [ ] **No pre-existing data under `/var/lib/docker/volumes`** — `first-boot.sh` mounts the data
      volume there; anything baked in would be shadowed.
- [ ] Password SSH login disabled in `sshd_config` (SSH is off by default and key-based when on).
- [ ] No leftover credentials, keys, or `~/.bash_history`; cloud-init cleaned.
- [ ] Latest OS security patches applied.
- [ ] IMDSv2 required (the template sets `HttpTokens: required`).

Then: share the AMI with the Marketplace account for the **self-service security scan**, create the
listing (regions, instance types, usage instructions), set pricing, and submit for review.

### Pricing note

A low monthly price (e.g. ~$0.99/mo) is supported for AMI/CloudFormation products, billed by
subscription rather than per hour. AWS takes a percentage, and seller registration (tax + banking)
is required regardless of price.
