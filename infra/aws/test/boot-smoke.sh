#!/usr/bin/env bash
#
# Local boot smoke-test for the AWS CloudFormation appliance.
#
# Runs the REAL first-boot.sh shipped inside the template's UserData against a temp sandbox, with the
# handful of system commands it calls (curl, docker, aws, systemctl, mountpoint, caddy, sleep)
# replaced by stubs. No AWS, no EC2, no Docker daemon, no root — just bash + coreutils. It exercises
# the boot's readiness signalling so the two failure modes that have cost us real instances can't
# come back silently:
#
#   * instance.env must stay sourceable. The WaitHandle URL is a presigned S3 URL full of '&' and
#     '='; if the template ever writes it unquoted, `source instance.env` runs the query string as
#     shell and the script dies before it can signal -> the stack hangs to the 15-minute timeout
#     with "Received 0 conditions".
#   * a denied image pull must fail fast with a clear FAILURE reason, not hang.
#
# It also guards that the embedded bundle is in sync with its source files, and that the two template
# copies (canonical + landing-site download) are identical.
#
# Usage:  bash infra/aws/test/boot-smoke.sh
# Exit:   0 if every case passes, 1 otherwise.
set -euo pipefail

# Bash 5.2 enables patsub_replacement by default, which makes '&' in a ${var//pat/repl} replacement
# expand to the matched text. The presigned WaitHandle URL is full of '&', so turn it off and keep
# replacements literal.
shopt -u patsub_replacement 2>/dev/null || true

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
template="$root/infra/aws/cloudformation.yaml"
landing_copy="$root/apps/landing/public/cloudformation.yaml"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

pass=0 fail=0
ok()   { printf '  \033[32mPASS\033[0m %s\n' "$1"; pass=$((pass+1)); }
bad()  { printf '  \033[31mFAIL\033[0m %s\n' "$1"; fail=$((fail+1)); }
check(){ # check "<label>" <condition-rc>  (0 = pass)
  if [ "$2" = 0 ]; then ok "$1"; else bad "$1"; fi
}

# A realistic presigned WaitCondition URL: the query string is what breaks an unquoted source.
WAIT_URL='https://cloudformation-waitcondition-us-east-1.s3.amazonaws.com/arn%3Aaws%3Acloudformation%3Aus-east-1%3A111122223333%3Astack/taskflow-smoke/abcd1234?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAEXAMPLE%2F20261214%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20261214T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=deadbeefcafebabe0123456789abcdef'

# ── extract the base64 appliance bundle embedded between the TFB64 markers ──────────────────────
extract_bundle() { # -> stdout: the gzip tarball bytes
  awk "/<<'TFB64'/{g=1; next} /^[[:space:]]*TFB64[[:space:]]*\$/{g=0} g{gsub(/^[[:space:]]+/,\"\"); print}" \
    "$template" | base64 -d
}

# ── render instance.env exactly as the CloudFormation UserData heredoc would ────────────────────
# Pull the heredoc body straight out of the template and substitute the CloudFormation variables
# with bash literal replacement (sed/awk would mangle the '&' and '/' in the presigned URL).
render_instance_env() { # $1 = DomainName value (may be empty)
  local domain="$1" block
  block="$(awk '
    /cat > \/etc\/taskflow\/instance\.env <<EOF/ {g=1; next}
    g && /^[[:space:]]*EOF[[:space:]]*$/ {g=0}
    g {sub(/^          /,""); print}
  ' "$template")"
  block="${block//'${AWS::StackName}'/taskflow-smoke}"
  block="${block//'${AWS::Region}'/us-east-1}"
  block="${block//'${DomainName}'/$domain}"
  block="${block//'${BootWaitHandle}'/$WAIT_URL}"
  block="${block//'${TaskflowVersion}'/latest}"
  block="${block//'${TaskflowImageRepo}'/ghcr.io/moovendhan-v}"
  printf '%s\n' "$block"
}

# ── build the command stubs ─────────────────────────────────────────────────────────────────────
stubs="$work/stubs"
mkdir -p "$stubs"

cat > "$stubs/curl" <<'STUB'
#!/usr/bin/env bash
# IMDS token / metadata
for a in "$@"; do case "$a" in *169.254.169.254/latest/api/token*) echo "FAKE-IMDS-TOKEN"; exit 0;; esac; done
for a in "$@"; do case "$a" in *169.254.169.254*) echo "ec2-203-0-113-10.compute-1.amazonaws.com"; exit 0;; esac; done
# readiness probe on loopback
for a in "$@"; do case "$a" in *127.0.0.1*) [ "${SMOKE_APP_READY:-yes}" = yes ] && exit 0 || exit 7;; esac; done
# WaitCondition signal: the PUT carries --data-binary <json>
payload=""; take=0
for a in "$@"; do
  [ "$take" = 1 ] && { payload="$a"; take=0; }
  [ "$a" = "--data-binary" ] && take=1
done
if [ -n "$payload" ]; then
  status="$(printf '%s' "$payload" | sed -n 's/.*"Status":"\([^"]*\)".*/\1/p')"
  reason="$(printf '%s' "$payload" | sed -n 's/.*"Reason":"\([^"]*\)".*/\1/p')"
  printf 'SIGNAL\tstatus=%s\treason=%s\n' "$status" "$reason" >> "$SMOKE_RECORD"
  exit 0
fi
exit 0
STUB

cat > "$stubs/docker" <<'STUB'
#!/usr/bin/env bash
mode=""
for a in "$@"; do case "$a" in pull) mode=pull;; up) mode=up;; esac; done
case "$mode" in
  pull)
    case "${SMOKE_PULL:-ok}" in
      ok)     exit 0;;
      denied) echo "Error response from daemon: Head \"https://ghcr.io/v2/moovendhan-v/taskflow-api/manifests/latest\": denied: requested access to the resource is denied" >&2; exit 1;;
      neterr) echo "Error response from daemon: dial tcp: lookup ghcr.io: temporary failure in name resolution" >&2; exit 1;;
    esac;;
  up)
    case "${SMOKE_UP:-ok}" in ok) exit 0;; *) echo "one or more services failed to start" >&2; exit 1;; esac;;
  *) exit 0;;
esac
STUB

cat > "$stubs/aws" <<'STUB'
#!/usr/bin/env bash
# read_secret uses --query; print a value. ensure_secret's existence check has none; report "exists".
for a in "$@"; do [ "$a" = "--query" ] && { echo "TESTSECRET_0123456789abcdef0123456789abcdef0123"; exit 0; }; done
exit 0
STUB

for noop in systemctl mountpoint caddy sleep; do
  # mountpoint exit 0 => "already mounted" => skip the EBS/mkfs/mount dance entirely.
  printf '#!/usr/bin/env bash\nexit 0\n' > "$stubs/$noop"
done
chmod +x "$stubs"/*

# ── run first-boot.sh from the shipped bundle against a fresh sandbox ────────────────────────────
LAST_RC=0 LAST_REC="" LAST_OUT=""
run_boot() { # env in: SMOKE_PULL, SMOKE_UP, SMOKE_APP_READY, DOMAIN
  local sb; sb="$work/sb.$RANDOM"
  mkdir -p "$sb/opt/taskflow" "$sb/etc/taskflow" "$sb/run"
  extract_bundle | tar -xzf - -C "$sb/opt/taskflow"
  render_instance_env "${DOMAIN:-}" > "$sb/etc/taskflow/instance.env"
  local rec="$sb/record"; : > "$rec"
  env -i \
    PATH="$stubs:/usr/bin:/bin" \
    HOME="$sb" \
    TASKFLOW_ROOT_PREFIX="$sb" \
    SMOKE_RECORD="$rec" \
    SMOKE_PULL="${SMOKE_PULL:-ok}" \
    SMOKE_UP="${SMOKE_UP:-ok}" \
    SMOKE_APP_READY="${SMOKE_APP_READY:-yes}" \
    bash "$sb/opt/taskflow/infra/aws/first-boot.sh" > "$sb/out" 2>&1
  LAST_RC=$?
  LAST_REC="$(cat "$rec")"
  LAST_OUT="$sb/out"
}

echo "== boot smoke-test =="

# Assertions below deliberately evaluate failing conditions; don't let errexit abort the run.
set +e

# ── Case 0: the embedded bundle is in sync with its sources, and both templates match ───────────
echo "[0] bundle integrity"
bdir="$work/bundle"; mkdir -p "$bdir"
extract_bundle | tar -xzf - -C "$bdir"
sync_ok=0
compare() { cmp -s "$1" "$2" || { echo "      drift: $3"; sync_ok=1; }; }
compare "$bdir/infra/aws/Caddyfile"                "$root/infra/aws/Caddyfile"                "Caddyfile"
compare "$bdir/infra/aws/ec2-install.sh"           "$root/infra/aws/ec2-install.sh"           "ec2-install.sh"
compare "$bdir/infra/aws/first-boot.sh"            "$root/infra/aws/first-boot.sh"            "first-boot.sh"
compare "$bdir/infra/aws/taskflow.service"         "$root/infra/aws/taskflow.service"         "taskflow.service"
compare "$bdir/infra/docker/docker-compose.yml"    "$root/infra/selfhost/docker-compose.yml"  "docker-compose.yml"
compare "$bdir/infra/docker/postgres/01-app-role.sh" "$root/infra/selfhost/postgres/01-app-role.sh" "01-app-role.sh"
check "embedded bundle matches source files (else run build-userdata-bundle.sh)" "$sync_ok"
cmp -s "$template" "$landing_copy"; check "canonical and landing-site templates are identical" "$?"

# ── Case 1: instance.env renders sourceable (the quoting regression that caused the 0-signal hang)
echo "[1] instance.env quoting"
render_instance_env "" > "$work/env.quoted"
( set -euo pipefail; source "$work/env.quoted"; [ "${WAIT_HANDLE_URL:-}" = "$WAIT_URL" ] ) 2>/dev/null
check "template-rendered instance.env sources cleanly and WAIT_HANDLE_URL survives intact" "$?"
# negative control (proves the test has teeth): strip the single quotes. The unquoted '&' in the
# query string ends/ backgrounds the shell word, so WAIT_HANDLE_URL comes out empty or truncated
# (never the real URL) -> the boot would signal a broken URL and the stack sees 0 conditions.
sed "s/='/=/; s/'\$//" "$work/env.quoted" > "$work/env.unquoted"
unq_wh="$( set +u +e; source "$work/env.unquoted" 2>/dev/null; printf '%s' "${WAIT_HANDLE_URL-}" )"
[ "$unq_wh" != "$WAIT_URL" ]
check "unquoted instance.env corrupts WAIT_HANDLE_URL (test has teeth)" "$?"

# ── Case 2: happy path -> SUCCESS ───────────────────────────────────────────────────────────────
echo "[2] happy path"
SMOKE_PULL=ok SMOKE_UP=ok SMOKE_APP_READY=yes DOMAIN="" run_boot
{ [ "$LAST_RC" = 0 ] && printf '%s' "$LAST_REC" | grep -q "status=SUCCESS"; }; check "boots and signals SUCCESS (rc=0)" "$?"

# ── Case 3: denied image pull -> fail fast with a clear FAILURE reason ──────────────────────────
echo "[3] denied image pull"
SMOKE_PULL=denied SMOKE_UP=ok SMOKE_APP_READY=yes DOMAIN="" run_boot
{ [ "$LAST_RC" = 1 ] && printf '%s' "$LAST_REC" | grep -q "status=FAILURE"; }; check "fails fast (rc=1) and signals FAILURE" "$?"
printf '%s' "$LAST_REC" | grep -qi "access denied"; check "FAILURE reason explains the images must be public" "$?"

# ── Case 4: app never answers -> FAILURE via the error trap ─────────────────────────────────────
echo "[4] app never becomes ready"
SMOKE_PULL=ok SMOKE_UP=ok SMOKE_APP_READY=no DOMAIN="" run_boot
{ [ "$LAST_RC" = 1 ] && printf '%s' "$LAST_REC" | grep -q "status=FAILURE"; }; check "fails (rc=1) and signals FAILURE on readiness timeout" "$?"

# ── Case 5: transient (non-denial) pull error must NOT fail fast ────────────────────────────────
echo "[5] transient pull error falls through to up"
SMOKE_PULL=neterr SMOKE_UP=ok SMOKE_APP_READY=yes DOMAIN="" run_boot
{ [ "$LAST_RC" = 0 ] && printf '%s' "$LAST_REC" | grep -q "status=SUCCESS"; }; check "continues past a transient pull error and signals SUCCESS" "$?"

# ── Case 6: taskflow.service must not hard-require docker (first-boot stops docker to mount) ─────
# A stubbed harness can't reproduce a systemd dependency cascade, so this is a static guard: if
# first-boot stops docker, the unit that runs it must use Wants=, not Requires=docker.service,
# otherwise systemd SIGTERMs the unit mid-boot and it never signals.
echo "[6] systemd dependency safety"
fb="$bdir/infra/aws/first-boot.sh"; unit="$bdir/infra/aws/taskflow.service"
if grep -q 'systemctl stop docker' "$fb"; then
  ! grep -Eq '^Requires=docker' "$unit"; check "taskflow.service uses Wants=, not Requires=docker.service" "$?"
  grep -Eq '^(Wants|After)=.*docker\.service' "$unit"; check "taskflow.service still orders after / pulls in docker.service" "$?"
else
  ok "first-boot no longer stops docker; dependency guard N/A"
fi

# ── Case 7: caddy validate must receive TASKFLOW_DOMAIN ─────────────────────────────────────────
# The Caddyfile site address is {$TASKFLOW_DOMAIN}; if that env var is absent when `caddy validate`
# runs, the line collapses to a bare `{` (a global-options block) and validate fails with
# "unrecognized global option", so caddy is never started and HTTPS stays down.
echo "[7] caddy validate gets the domain"
# The domain is set in the environment of the validate call, on the line that continues (trailing
# backslash) into the `caddy validate` invocation.
grep -Eq 'TASKFLOW_DOMAIN="\$TASKFLOW_DOMAIN" .*\\$' "$fb"; check "first-boot passes TASKFLOW_DOMAIN into 'caddy validate'" "$?"
grep -Eq 'caddy validate --config' "$fb"; check "first-boot runs 'caddy validate' before (re)starting caddy" "$?"

# ── Case 8: self-signed TLS fallback when no domain is configured ───────────────────────────────
# Let's Encrypt refuses to issue for the default *.compute.amazonaws.com hostname ("forbidden by
# policy"), so with no user domain Caddy must fall back to its internal self-signed CA — otherwise
# 443 serves no certificate and the app is unreachable in a browser. first-boot sets
# TASKFLOW_TLS_DIRECTIVE="tls internal" only on the no-domain (IMDS public-hostname) path, writes it
# into caddy.env, and passes it into `caddy validate`; the Caddyfile must reference it.
echo "[8] self-signed TLS fallback with no domain"
# The fallback directive is set exactly on the branch that derives the domain from IMDS.
grep -Eq 'TASKFLOW_TLS_DIRECTIVE="tls internal"' "$fb"; check "first-boot sets 'tls internal' when no domain is configured" "$?"
# caddy.env carries the directive so the runtime caddy.service picks it up.
grep -Eq "printf 'TASKFLOW_TLS_DIRECTIVE=" "$fb"; check "first-boot writes TASKFLOW_TLS_DIRECTIVE into caddy.env" "$?"
# validate runs with the directive in its environment, mirroring runtime (set on the line that
# continues, with a trailing backslash, into the `caddy validate` invocation).
grep -Eq 'TASKFLOW_TLS_DIRECTIVE="\$\{TASKFLOW_TLS_DIRECTIVE:-\}" *\\$' "$fb"; check "first-boot passes TASKFLOW_TLS_DIRECTIVE into 'caddy validate'" "$?"
# The Caddyfile actually consumes the directive placeholder.
grep -Eq '\{\$TASKFLOW_TLS_DIRECTIVE\}' "$bdir/infra/aws/Caddyfile"; check "Caddyfile references {\$TASKFLOW_TLS_DIRECTIVE}" "$?"

# ── Case 9: optional SMTP config flows from stack params into the runtime env ────────────────────
# The SmtpUrl/MailFrom CloudFormation parameters arrive as TASKFLOW_SMTP_URL/TASKFLOW_MAIL_FROM in
# instance.env; first-boot writes SMTP_URL/MAIL_FROM into the compose --env-file only when set, so a
# blank parameter leaves the compose default (the bundled Mailpit inbox) in place.
echo "[9] optional SMTP config passthrough"
# The template threads both params into instance.env.
grep -Eq "TASKFLOW_SMTP_URL='\\\$\{SmtpUrl\}'" "$template"; check "template writes TASKFLOW_SMTP_URL into instance.env" "$?"
grep -Eq "TASKFLOW_MAIL_FROM='\\\$\{MailFrom\}'" "$template"; check "template writes TASKFLOW_MAIL_FROM into instance.env" "$?"
# first-boot renders SMTP_URL/MAIL_FROM only when the corresponding value is non-empty.
grep -Eq '\[ -n "\$\{TASKFLOW_SMTP_URL:-\}" \] && echo "SMTP_URL=' "$fb"; check "first-boot writes SMTP_URL only when configured" "$?"
grep -Eq '\[ -n "\$\{TASKFLOW_MAIL_FROM:-\}" \] && echo "MAIL_FROM=' "$fb"; check "first-boot writes MAIL_FROM only when configured" "$?"

echo "== $pass passed, $fail failed =="
[ "$fail" = 0 ] && exit 0 || exit 1
