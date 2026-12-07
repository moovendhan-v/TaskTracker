# Secure coding in this repo

`AGENTS.md` holds the full rules (19 security rules, the OWASP rules and the AI-agent rules) and they are always on. This file maps them to the concrete code you write here. If a change would break a rule, stop and say so.

| Concern | Do this here | Never |
|---------|--------------|-------|
| Auth on every operation | Global `SessionGuard` plus `@RequirePermissions(...)` or `@RequirePlatformAdmin()` on every query and mutation. `@Public()` only with a comment saying why it is public. | Rely on hiding UI. Skip a decorator because "the page is admin-only". |
| Tenant isolation | Repositories filter `workspaceId`. New tenant tables get FORCE RLS, `tenant_isolation`, and `space_visible` when they have `space_id`. | `USING (true)`. A query by `id` alone. A table without RLS. |
| IDOR | Load with `findInWorkspace(workspaceId, id)` and `found()`. Check space-level rights with `SpaceGuard`. Ownership with a policy (`comment-ownership.policy.ts`). | Trust an id, `ownerId`, `role` or price from the request. |
| Input validation | class-validator on every `@InputType` field, limits from shared-types, `@UuidArg` for ids, `forbidNonWhitelisted` (global). | Accept `JSONObject` input without a parser and bounds. `Object.assign(entity, input)`. |
| Injection | Query builder parameters or `$1` placeholders, `escapeLike`, `ANY($1::uuid[])`. Sort and filter fields from `core/query` allowlists. | String-built SQL, `ORDER BY ${field}`, shell commands built from input, `eval`, `new Function`. |
| Output and XSS | Mappers with explicit fields. Render user text as text. Markdown through the sanitizer and preview component. | `dangerouslySetInnerHTML` with user content. Returning ORM entities directly. |
| Errors | `DomainError` and the global filter, so clients get generic codes and details go to logs. Not-found equals not-allowed. | Stack traces or SQL errors in responses. Different messages for "no such user" and "wrong password". |
| Rate limiting | Global user/IP throttler, plus `@Throttle(PER_MINUTE(n))` on AI, email, upload, auth-adjacent and expensive operations. | An unthrottled loop that sends email or calls a model. |
| Privileged actions | `@Audited('<entity>.<action>', ...)` (append-only, who, what, target, when, IP). | Admin changes with no audit entry. |
| Secrets | Env vars validated by `config/env.schema.ts`, names (not values) in `.env.example`. Secrets you must read back go through `SecretBox`. Tokens are shown once and stored hashed. | Committing, logging, returning or printing a secret. |
| Uploads | `core/storage` port: magic-byte check, size limit, renamed, private bucket, short-lived signed URLs after an ownership check. Block HTML and SVG. | Trusting the extension or `Content-Type`. Public buckets. |
| Webhooks | Raw body, HMAC verified in constant time, timestamp checked, deduped by delivery id (see `github-webhook.policy.ts`). | Parsing JSON before verifying the signature. |
| Outbound requests (SSRF) | Allowlisted hosts and schemes; block private, loopback and metadata IPs after DNS resolution; timeouts; no blind redirects. | `fetch(userSuppliedUrl)`. |
| Third-party and AI output | Treat as untrusted input: validate, bound, time out. Never send model output straight to HTML, SQL, shell or file paths. Per-user token and cost limits. | Putting secrets in prompts. |
| AI-agent tools (MCP) | Check each new operation against `docs/agents/MCP_UTCP.md`. Use `@AgentTool(false)` to hide it, `@AgentTool(true)` only for safe membership-only mutations. | Offering delete, admin or security operations to agents. |
| Business logic | Money, credits, counters and balances in one transaction with a row lock. Multi-step flows check their state on the server. | Read-modify-write without a lock. Trusting the client's step. |
| Dependencies | Check for an existing package or helper first. Pin versions and commit the lockfile. `pnpm audit --audit-level high` must pass. | Adding a package for something a few lines or an existing helper does. |
| CORS, headers, cookies | Central config in `bootstrap/security.bootstrap.ts` and `apps/web/nginx.conf`. | Per-route CORS, `*` with credentials, echoing the request Origin. |

## Before merging

- Changes touching auth, data access, payments or uploads: run `/security-review` (AGENTS.md rule 17).
- Whole-app audit: the `saas-security-audit` skill (`.claude/skills/saas-security-audit/SKILL.md`), reporting `NN/19 FIXED`.
- gstack `/cso` for a broader security pass when available.
