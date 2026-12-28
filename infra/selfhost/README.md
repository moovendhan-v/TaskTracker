# Self-host TaskFlow with Docker

Run TaskFlow on your own server from **prebuilt images** — no source code, no build step. The
images are published to GHCR and contain only compiled output.

## What you need

- A Linux host with **Docker** and the **Docker Compose plugin**.
- These three files (this folder): `docker-compose.yml`, `.env.example`, `postgres/01-app-role.sh`.
- For production: a domain and a TLS reverse proxy (sign-in uses `Secure` cookies, so HTTPS is required).

## Quick start

```bash
# 1. Get the files (this folder), then:
cp .env.example .env

# 2. Generate strong secrets and paste them into .env:
for s in BETTER_AUTH_SECRET POSTGRES_PASSWORD APP_DB_OWNER_PASSWORD APP_DB_PASSWORD REDIS_PASSWORD MINIO_ROOT_PASSWORD; do
  echo "$s=$(openssl rand -base64 36 | tr -dc 'A-Za-z0-9' | head -c 40)"
done

# 3. Pull and start:
docker compose pull
docker compose up -d
```

Then open `http://<host>:8080` and run the **first-run setup wizard** at `/setup` to create the
admin account.

## Pinning a version

`.env` defaults to `TASKFLOW_VERSION=latest`. For reproducible deploys, pin a published release
(e.g. `TASKFLOW_VERSION=v1.0.0`) and bump it when you want to upgrade:

```bash
# edit TASKFLOW_VERSION in .env, then:
docker compose pull && docker compose up -d
```

## HTTPS (production)

Put a reverse proxy in front and terminate TLS there. Minimal [Caddy](https://caddyserver.com)
example (`Caddyfile`):

```
tasks.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

Set `WEB_BIND_ADDRESS=127.0.0.1` in `.env` when the proxy runs on the same host, and point
`PUBLIC_URL` at `https://tasks.example.com`.

## Email

Out of the box, password-reset mail goes to the bundled **Mailpit** inbox
(`http://localhost:8025`). For real email, set `SMTP_URL` (and `MAIL_FROM`) in `.env` to your
provider; you can then remove the `mailpit` service.

## Your data

Everything stateful lives in Docker named volumes (`pgdata`, `miniodata`). Back them up, and they
survive `docker compose down` (use `down -v` only if you really want to erase everything).

## Upgrades

```bash
docker compose pull      # fetch new images (database migrations run automatically on start)
docker compose up -d
```

## More API processes

The API runs as one Node process by default, which uses one CPU core. On a host with more cores, set
`API_WORKERS` in `.env` to run several, sharing the port: a number, or `auto` for one per core (at
most 8). The stack's Redis keeps their cache and rate limits shared.

Each process opens up to `DATABASE_POOL_MAX` + 5 database connections, so keep `API_WORKERS` ×
(`DATABASE_POOL_MAX` + 5) below Postgres' `max_connections` (100 by default). More processes help
while the API is the busy part. Once Postgres is using the cores it has, add cores there instead. In
the load test, a second process on two dedicated cores gave about 20% more writes per second (see
[the performance baseline](../../docs/architecture/PERFORMANCE_BASELINE.md#more-api-processes-december-2026)).

With `METRICS_PORT` set, the first process serves every process's metrics, summed.

## Drawings in docs

Slides, databases, APIs and `md2arch` diagrams in docs are drawn by [Md2Magic](https://github.com/moovendhan-v/Md2Magic),
which is open source, in frames of its public sites. The text is handed over inside the reader's browser
and stored on no server. The Md2Magic tab also gets the number, title, status and due date of tasks that the
page names, if this reader may see them. To use your own copies, set their five addresses in `MD2MAGIC_SITES` (see
`.env.example`). Leave it empty to load nothing from there: these blocks then show as code, and
`arch` diagrams and the slides editor, which come with TaskFlow, still work.

## Notes

- The web image bakes Cloudflare Turnstile **test** keys by default (the CAPTCHA always passes).
  Using your own keys requires a custom build; contact us if you need that.
- Optional upload virus scanning: `docker compose --profile clamav up -d` with `FILE_SCANNER=clamav`.
