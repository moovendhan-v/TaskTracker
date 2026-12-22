#!/bin/sh
# Writes the alert thresholds from the environment as recording rules and the API's metrics token
# to a tmpfs file, then starts Prometheus.
# Alert rules compare against these series (taskflow:threshold:*), so a threshold changes with an
# .env value and a restart, and dashboards can draw the same line.
set -eu

out="${THRESHOLDS_FILE:-/prometheus/thresholds.yml}"
rules=""

# threshold NAME ENV_VALUE DEFAULT: a plain non-negative number, or startup fails.
threshold() {
  value="${2:-$3}"
  case "$value" in
    '' | *[!0-9.]* | *.*.* | .*) echo "Alert threshold for $1 must be a number, got '$value'" >&2; exit 1 ;;
  esac
  rules="$rules
      - record: taskflow:threshold:$1
        expr: vector($value)"
}

threshold api_latency_p95_seconds "${ALERT_API_LATENCY_P95_SECONDS:-}" 1
threshold api_error_ratio "${ALERT_API_ERROR_RATIO:-}" 0.05
threshold min_requests_per_second "${ALERT_MIN_REQUESTS_PER_SECOND:-}" 0.2
threshold db_pool_saturation_ratio "${ALERT_DB_POOL_SATURATION_RATIO:-}" 0.9
threshold db_connections_ratio "${ALERT_DB_CONNECTIONS_RATIO:-}" 0.8
threshold db_query_p95_seconds "${ALERT_DB_QUERY_P95_SECONDS:-}" 0.5
threshold min_queries_per_second "${ALERT_MIN_QUERIES_PER_SECOND:-}" 1
threshold redis_memory_ratio "${ALERT_REDIS_MEMORY_RATIO:-}" 0.9
threshold cache_errors_per_second "${ALERT_CACHE_ERRORS_PER_SECOND:-}" 0.1
threshold cpu_ratio "${ALERT_CPU_RATIO:-}" 0.9
threshold memory_available_ratio "${ALERT_MEMORY_AVAILABLE_RATIO:-}" 0.1
threshold api_memory_bytes "${ALERT_API_MEMORY_BYTES:-}" 1500000000
threshold disk_free_ratio "${ALERT_DISK_FREE_RATIO:-}" 0.1
threshold job_backlog_age_seconds "${ALERT_JOB_BACKLOG_AGE_SECONDS:-}" 900
threshold job_stalled_seconds "${ALERT_JOB_STALLED_SECONDS:-}" 1800

umask 022
printf 'groups:\n  - name: taskflow-thresholds\n    rules:%s\n' "$rules" > "$out.tmp"
mv "$out.tmp" "$out"

[ "${THRESHOLDS_ONLY:-}" = 1 ] && exit 0

if [ "${#METRICS_TOKEN}" -lt 32 ]; then
  echo 'Set METRICS_TOKEN (32+ characters) in .env: the API serves metrics only with it' >&2
  exit 1
fi
umask 077
printf '%s' "$METRICS_TOKEN" > /run/prometheus/metrics_token
unset METRICS_TOKEN
exec /bin/prometheus "$@"
