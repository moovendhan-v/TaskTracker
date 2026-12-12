# Launching TaskFlow on the AWS Marketplace

A step-by-step guide to publishing the TaskFlow appliance as an **AMI + CloudFormation**
product on the AWS Marketplace, with a **3-month free trial** followed by paid use.

It builds on the appliance in this directory (`cloudformation.yaml`, `first-boot.sh`,
`taskflow.service`, `Caddyfile`) and the AMI checklist in [`README.md`](./README.md).

> Timeline reality: the slow parts are **seller registration + tax/banking verification**
> (often 1–2 weeks) and **AWS listing review** (days to weeks, with back-and-forth). Start
> registration immediately and do the AMI work in parallel. Budget **3–4+ weeks** end to end.

---

## Fast path: launch as a **free** product (recommended to start)

Listing at **$0** skips the slowest, most bureaucratic steps. This is the path to take first; you
can convert to paid later.

**What you skip when it's free:**
- ❌ Tax forms (W-9 / W-8BEN) — none required (no payouts).
- ❌ Bank account registration — not required.
- ❌ Pricing setup and the free-trial model entirely.
- ❌ The strict incorporated-entity gate is generally relaxed for free products.

**What you still do (same as paid):**
- ✅ Seller registration + accept seller terms (the lightweight version — no tax/bank).
- ✅ Build the AMI to policy — section 2 below.
- ✅ Share the AMI and pass the security scan — section 3. (This is the one genuinely technical
  step that never goes away, and it keeps scanning continuously after launch.)
- ✅ Create the listing with CloudFormation delivery and usage instructions — section 4.
- ✅ AWS review before go-live — section 6.

So for a free launch, follow **sections 1–4 and 6, and skip section 5 (pricing)**. Realistic time:
days, dominated by getting the AMI scan clean — not the weeks that tax/banking adds.

> Two things to know: free means **$0 software fee for those subscribers for good** (you can't
> quietly start charging them later — buyers still pay their own AWS infra), and **monetizing
> later** means doing the paid tax/banking/entity registration at that point anyway. A common play:
> launch free to get real users, then do the paid registration in parallel and add the paid offer
> when ready.

---

## 0. Decide the pricing model first (only if/when you go paid)

You want **$0.99/month** and a **3-month free trial**. Those two don't fit the same AMI pricing
model, so pick a lane up front:

| Model | Recurring $0.99/mo? | 3-month free trial? | Notes |
| --- | --- | --- | --- |
| **Monthly** (metered) | ✅ yes | ❌ **no** — free trials can't be combined with Monthly | Simplest recurring bill, but rules out the duration trial you want. |
| **Hourly** (optional free trial) | ❌ no (billed per instance-hour) | ⚠️ hours-based only | Trial is a fixed number of **free hours** set via Seller Ops, not months. |
| **Contract** (term 1–144 months) | ✅ via a 1-month auto-renewing contract | ✅ yes | Supports a duration free trial; buyer subscribes to a term that renews. **Recommended for your plan.** |

**Recommendation for a 3-month trial + ~$0.99/mo: use Contract pricing** with a short (1-month)
auto-renewing term at $0.99, and attach the free trial. If you later decide the trial isn't
essential, Monthly metered is the simplest way to bill a flat $0.99/mo.

Either way, make clear in the listing that the buyer **also pays their own AWS costs** (EC2, EBS,
data transfer) — a $0.99 price is the software fee only.

---

## 1. Seller prerequisites (gate everything else)

- [ ] **Seller registration** in the AWS Marketplace Management Portal (reached via AWS Partner
      Central). Use a **dedicated AWS account**, and sign in with an IAM role — not root.
- [ ] **Accept** the AWS Marketplace Seller Terms.
- [ ] **Company eligibility** — paid listings generally require an **incorporated entity** in a
      supported country. Confirm your country is supported before building anything.
- [ ] **Bank account** added in the Bank Account Registration Portal.
- [ ] **Tax form** completed: W-9 (US entities) or W-8BEN / W-8BEN-E (non-US). Payouts are blocked
      until tax review clears.

---

## 2. Build the production AMI

Build in your seller account with the stack baked in. Map each item to the appliance here.

- [ ] App checked out at `/opt/taskflow`; Docker + compose plugin and Caddy installed.
- [ ] Prebuilt images present (`taskflow-api:local`, `taskflow-web:local`) so nothing builds at boot.
- [ ] `taskflow.service` installed and **enabled**; `first-boot.sh` executable.
- [ ] `awscli`, `e2fsprogs` (for `mkfs.ext4`) and the SSM agent present (SSM agent ships with
      Amazon Linux).
- [ ] **No hardcoded secrets** anywhere in the image — satisfied by design: `first-boot.sh`
      generates per-instance secrets into SSM on first boot.
- [ ] **`/var/lib/docker/volumes` is empty** in the image — `first-boot.sh` mounts the data volume
      over it; anything baked there would be shadowed.
- [ ] **Root login disabled**; SSH password auth off (key-based only); latest OS security patches.
- [ ] No leftover credentials, keys, or `~/.bash_history`; cloud-init cleaned.
- [ ] IMDSv2 required — the template sets `HttpTokens: required`.
- [ ] **Keep `sshd` installed and running** (see the scanning note below), even though the shipped
      CloudFormation stack keeps port 22 closed by default.

---

## 3. Share the AMI and pass the security scan

- [ ] Give AWS Marketplace access to the AMI (grant launch permission / share it per the
      "Giving AWS Marketplace access to your AMI" docs) so it can be copied into the Marketplace.
- [ ] Run the **self-service AMI scan** (Assets menu → scan, or the add-version flow on an existing
      product). It checks for CVEs, malware, exposed secrets, and best-practice violations.
- [ ] Fix findings and re-scan until clean.

> **Scanning vs. our SSM-only posture.** The scanner launches your AMI **directly** (not through
> this CloudFormation template) and connects over **SSH** from AWS's scanner subnets. So the AMI
> must have `sshd` present and running for the scan. This is separate from the shipped product:
> our template's security group still keeps **port 22 closed by default**, and admins use SSM
> Session Manager. Don't remove `sshd` from the image to "harden" it, or the scan can't run.
>
> Scanning is also **continuous** after launch — a new CVE in a base image can flag a live
> listing, so plan to rebuild and re-publish patched AMI versions periodically.

---

## 4. Create the listing (AMI with CloudFormation delivery)

- [ ] Product type: **Amazon Machine Image (AMI)**, delivery option **CloudFormation template** —
      upload `infra/aws/cloudformation.yaml`. Buyers get a guided "Launch with CloudFormation"
      flow instead of a bare AMI.
- [ ] Put the scanned AMI id for each published region into the template's `RegionMap`
      (replace every `ami-REPLACE_ME`).
- [ ] Set the **regions** to publish and the **instance types** offered (match the template's
      `InstanceType` AllowedValues).
- [ ] Write **usage instructions** covering:
  - open the stack's `URL` output and run the **first-run setup wizard** (`/setup`);
  - get the one-time **setup token** over SSM Session Manager (the stack's `SessionManager` and
    `FirstRunSetup` outputs give the exact commands);
  - a real **domain + HTTPS** is required for sign-in (Secure cookies) — see the README;
  - the appliance stores all data on a **retained, encrypted, backed-up** data volume.

---

## 5. Set pricing and the free trial

- [ ] Choose **Contract pricing** (recommended for the 3-month trial): a 1-month auto-renewing term
      at **$0.99**, with a **3-month free trial** attached. Buyers add a payment method, aren't
      charged during the trial, and see the post-trial price before subscribing.
- [ ] (Alternative, no trial) **Monthly** metered at $0.99/mo — simplest recurring bill, but **no
      free trial** is possible on this model.
- [ ] State clearly that **AWS infrastructure costs are separate** from the software fee.

---

## 6. Submit, review, and go live

- [ ] Submit the listing for AWS review. Expect iteration on listing content and any scan findings.
- [ ] Once approved, publish. Verify by subscribing from a **separate buyer account** and launching
      the CloudFormation stack end to end (trial starts, wizard runs, HTTPS works).

---

## What this template already gives buyers (sells the maturity of the listing)

From `cloudformation.yaml` / `first-boot.sh` (see PR #132):

- **Data survives the instance** — all stateful data on a separate, encrypted EBS volume
  (`DeletionPolicy: Snapshot`); replacing the instance keeps the data.
- **Automated backups** of that volume via AWS Backup (retention configurable; off with `0`).
- **Readiness gate** — the stack reports success only once the app answers (failed boots roll back).
- **Self-healing** — CloudWatch auto-recovery on system status-check failure.
- **Admin without an open port** — SSM Session Manager; SSH off by default.
- **Bring-your-own network and keys** — `VpcId`/`SubnetId` parameters, optional customer-managed
  KMS key for both volumes.

## On-prem / non-AWS

The same Docker stack runs anywhere. Off AWS, set `SECRETS_DRIVER=file`
(see `apps/api/src/config/secrets/`) and mount Docker secrets or systemd-encrypted credentials at
the `*_FILE` paths instead of pulling from SSM.

---

*Marketplace rules and portals change — confirm specifics against the current AWS Marketplace
Seller Guide before registering or submitting.*
