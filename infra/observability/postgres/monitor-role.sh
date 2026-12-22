#!/bin/sh
# Creates or updates the role the PostgreSQL exporter signs in with. Runs on every start of the
# monitoring profile, as the cluster superuser, and changes nothing once the role is in place.
#
# The role is a member of pg_monitor (statistics views and settings, no table data), cannot
# create anything, has a connection limit and short timeouts. It never sees rows of app tables.
set -eu
if [ "${#MONITOR_DB_PASSWORD}" -lt 16 ]; then
  echo 'Set MONITOR_DB_PASSWORD (16+ characters) in .env to use the monitoring profiles' >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 -q \
  -v monitor="$MONITOR_DB_USER" -v monitor_password="$MONITOR_DB_PASSWORD" -v db_name="$PGDATABASE" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN', :'monitor')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'monitor') \gexec
ALTER ROLE :"monitor" WITH LOGIN PASSWORD :'monitor_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 3;
ALTER ROLE :"monitor" SET statement_timeout = '10s';
ALTER ROLE :"monitor" SET lock_timeout = '1s';
ALTER ROLE :"monitor" SET idle_in_transaction_session_timeout = '30s';
GRANT pg_monitor TO :"monitor";
GRANT CONNECT ON DATABASE :"db_name" TO :"monitor";

-- Normalized statement statistics (query ids, calls, timings). Needs shared_preload_libraries.
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
SQL
echo "Monitoring role $MONITOR_DB_USER is ready"
