# TaskFlow on AWS (Marketplace appliance)

This directory holds everything needed to ship TaskFlow as a self-hosted appliance on the AWS
Marketplace, delivered as a **CloudFormation stack** (an AMI plus this template), and to run the
same image on-prem.

| File | What it is |
| --- | --- |
| `cloudformation.yaml` | The launch template: one EC2 instance, a scoped IAM role, a security group, an Elastic IP. |
| `first-boot.sh` | Runs on every boot: generates/pulls per-instance secrets and starts the stack. |
| `taskflow.service` | systemd unit that runs `first-boot.sh` once per boot. |
| `Caddyfile` | Automatic HTTPS (Let's Encrypt) in front of the app when a domain is set. |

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
- The database lives on an **encrypted EBS volume**, so data at rest is covered too.

The honest limit (same as every self-hosted product): a user with live **root** on the instance
can still reach the running process and the instance role. That's their own box; the goal here is
to defeat read-only/offline access and to never ship a shared secret, both of which this does.

On-prem, set `SECRETS_DRIVER=file` (see `apps/api/src/config/secrets/`) and mount Docker secrets or
systemd-encrypted credentials at the `*_FILE` paths instead of using SSM.

## First-run setup

There is no baked-in admin. The first visitor to the running instance gets the **setup wizard**
(`/setup`), which creates the platform admin. To stop a stranger who finds the URL first from
claiming the instance, the wizard needs a one-time **setup token** that the app prints only to its
log. Read it over SSH or SSM Session Manager:

```bash
sudo docker compose -f /opt/taskflow/infra/docker/docker-compose.yml --env-file /run/taskflow/.env logs api 2>&1 | grep "SETUP TOKEN"
```

The CloudFormation stack's **Outputs** tab shows this command and the URL.

## Launching (for testing before publishing)

1. Build the AMI (see the checklist below) and put its id into the `RegionMap` in
   `cloudformation.yaml` for your region.
2. Create the stack:
   ```bash
   aws cloudformation create-stack \
     --stack-name taskflow \
     --template-body file://cloudformation.yaml \
     --capabilities CAPABILITY_IAM \
     --parameters \
       ParameterKey=KeyName,ParameterValue=my-key \
       ParameterKey=SshAllowedCidr,ParameterValue=203.0.113.4/32 \
       ParameterKey=DomainName,ParameterValue=tasks.example.com
   ```
3. Point the domain's A record at the stack's `PublicIP` output.
4. Open the `URL` output and run the setup wizard.

### HTTPS and the domain

Sign-in uses `Secure` cookies, so the app needs HTTPS. With a `DomainName` set and pointed at the
instance, Caddy issues a certificate automatically. Without a domain, the default
`*.compute.amazonaws.com` name **cannot** get a Let's Encrypt certificate, so add a domain (or put
an HTTPS load balancer / CloudFront in front) before real sign-in works.

## AMI build checklist (AWS Marketplace requirements)

Build the AMI in your own account with the stack baked in, then meet the Marketplace AMI policies:

- [ ] App checked out at `/opt/taskflow`; Docker + compose plugin and Caddy installed.
- [ ] Prebuilt images present (`taskflow-api:local`, `taskflow-web:local`) so nothing builds at boot.
- [ ] `taskflow.service` installed and enabled; `first-boot.sh` executable.
- [ ] **No default or hardcoded passwords** anywhere in the image (secrets are generated at boot).
- [ ] **SSH key-based login only** — password authentication disabled in `sshd_config`.
- [ ] No leftover credentials, keys, or `~/.bash_history`; cloud-init cleaned.
- [ ] Latest OS security patches applied.
- [ ] IMDSv2 required (the template sets `HttpTokens: required`).

Then: share the AMI with the Marketplace account for the **self-service security scan**, create the
listing (regions, instance types, usage instructions), set pricing, and submit for review.

### Pricing note

A low monthly price (e.g. ~$0.99/mo) is supported for AMI/CloudFormation products, billed by
subscription rather than per hour. AWS takes a percentage, and seller registration (tax + banking)
is required regardless of price.
