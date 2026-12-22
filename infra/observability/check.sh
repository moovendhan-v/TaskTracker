#!/bin/sh
# Validates the monitoring configuration with the pinned images' own tools. Needs Docker; sends
# nothing anywhere (the Slack and email checks use placeholder values that are never contacted).
#   sh infra/observability/check.sh      (or: pnpm monitoring:check)
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
prometheus=prom/prometheus:v3.17.0
alertmanager=prom/alertmanager:v0.35.1

echo '== Prometheus config, rules and alert tests'
docker run --rm -v "$here/prometheus:/cfg:ro" --entrypoint sh "$prometheus" -c '
  set -e
  mkdir -p /tmp/t
  THRESHOLDS_ONLY=1 THRESHOLDS_FILE=/tmp/t/thresholds.yml sh /cfg/start.sh
  cp /cfg/rules/alerts.yml /cfg/tests/alerts.test.yml /tmp/t/
  promtool check config --syntax-only /cfg/prometheus.yml
  promtool check rules /tmp/t/thresholds.yml /tmp/t/alerts.yml
  cd /tmp/t && promtool test rules alerts.test.yml'

echo '== A non-numeric threshold is refused'
if docker run --rm -v "$here/prometheus:/cfg:ro" -e ALERT_API_LATENCY_P95_SECONDS=1s --entrypoint sh "$prometheus" \
  -c 'THRESHOLDS_ONLY=1 THRESHOLDS_FILE=/tmp/t.yml sh /cfg/start.sh' 2>/dev/null; then
  echo 'start.sh accepted ALERT_API_LATENCY_P95_SECONDS=1s' >&2
  exit 1
fi

for receiver in none slack email; do
  echo "== Alertmanager config, receiver $receiver"
  docker run --rm --tmpfs /run/alertmanager -v "$here/alertmanager:/cfg:ro" \
    -e ALERT_RECEIVER="$receiver" \
    -e SLACK_WEBHOOK_URL=https://hooks.example.invalid/services/T000/B000/XXXX \
    -e ALERT_EMAIL_TO=ops@example.invalid -e ALERT_EMAIL_FROM=alerts@example.invalid \
    -e ALERT_SMTP_SMARTHOST=smtp.example.invalid:587 \
    --entrypoint sh "$alertmanager" -c '
      set -e
      CONFIG_ONLY=1 sh /cfg/start.sh > /tmp/alertmanager.yml
      amtool check-config /tmp/alertmanager.yml'
done
