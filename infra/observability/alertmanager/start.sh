#!/bin/sh
# Writes Alertmanager's configuration for ALERT_RECEIVER, then starts it.
#   none  (default) alerts are kept and shown in Grafana and Alertmanager, nothing is sent
#   slack           posts to the incoming webhook in SLACK_WEBHOOK_URL
#   email           sends through ALERT_SMTP_SMARTHOST to ALERT_EMAIL_TO
# Secrets are written to files on a tmpfs (never into the config or onto disk).
set -eu
umask 077
run=/run/alertmanager
config="$run/alertmanager.yml"

fail() { echo "$1" >&2; exit 1; }
# Values are interpolated into YAML, so each must match a narrow pattern.
check() { printf '%s' "$2" | grep -Eq "$3" || fail "$1 is missing or not valid"; }

receiver_block=""
case "${ALERT_RECEIVER:-none}" in
  none) ;;
  slack)
    check SLACK_WEBHOOK_URL "${SLACK_WEBHOOK_URL:-}" '^https://[A-Za-z0-9.-]+(:[0-9]+)?/[A-Za-z0-9/_.~%-]+$'
    check SLACK_CHANNEL "${SLACK_CHANNEL:-#alerts}" '^#?[a-z0-9_-]{1,80}$'
    printf '%s' "$SLACK_WEBHOOK_URL" > "$run/slack_webhook_url"
    receiver_block="
    slack_configs:
      - api_url_file: $run/slack_webhook_url
        channel: '${SLACK_CHANNEL:-#alerts}'
        send_resolved: true
        title: '[{{ .Status | toUpper }}] {{ .CommonLabels.alertname }}'
        text: '{{ range .Alerts }}- {{ .Annotations.summary }} {{ end }}'"
    ;;
  email)
    address='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
    check ALERT_EMAIL_TO "${ALERT_EMAIL_TO:-}" "$address"
    check ALERT_EMAIL_FROM "${ALERT_EMAIL_FROM:-}" "$address"
    check ALERT_SMTP_SMARTHOST "${ALERT_SMTP_SMARTHOST:-}" '^[A-Za-z0-9.-]+:[0-9]{1,5}$'
    check ALERT_SMTP_REQUIRE_TLS "${ALERT_SMTP_REQUIRE_TLS:-true}" '^(true|false)$'
    auth=""
    if [ -n "${ALERT_SMTP_USERNAME:-}" ]; then
      check ALERT_SMTP_USERNAME "$ALERT_SMTP_USERNAME" '^[A-Za-z0-9._%+@-]{1,128}$'
      printf '%s' "${ALERT_SMTP_PASSWORD:-}" > "$run/smtp_password"
      auth="
        auth_username: '$ALERT_SMTP_USERNAME'
        auth_password_file: $run/smtp_password"
    fi
    receiver_block="
    email_configs:
      - to: '$ALERT_EMAIL_TO'
        from: '$ALERT_EMAIL_FROM'
        smarthost: '$ALERT_SMTP_SMARTHOST'
        require_tls: ${ALERT_SMTP_REQUIRE_TLS:-true}
        send_resolved: true$auth"
    ;;
  *) fail "ALERT_RECEIVER must be none, slack or email" ;;
esac

cat > "$config" <<EOF
route:
  receiver: default
  group_by: [alertname, job]
  group_wait: 30s
  group_interval: 5m
  repeat_interval: 4h
  routes:
    # Informational alerts are shown in Grafana but never sent.
    - matchers: ['severity="info"']
      receiver: none
inhibit_rules:
  # When the API is down, its latency and error alerts add nothing.
  - source_matchers: ['alertname="TaskflowApiDown"']
    target_matchers: ['alertname=~"TaskflowApi.+"']
receivers:
  - name: none
  - name: default$receiver_block
EOF

[ "${CONFIG_ONLY:-}" = 1 ] && { cat "$config"; exit 0; }
exec /bin/alertmanager --config.file="$config" --storage.path=/alertmanager \
  --data.retention=120h --cluster.listen-address=
