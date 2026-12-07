---
name: taskflow-engineering
description: How code is written, changed and reviewed in the TaskFlow monorepo (NestJS + GraphQL code-first + TypeORM + Postgres RLS API, React + TanStack Query web app, shared-types and generated GraphQL SDK packages). Use for any code change in this repo - creating a new feature module, adding a GraphQL query or mutation, entity, migration, validation rule, decorator, pipe, guard, React page, hook or component - and for reviewing a PR or diff, refactoring, or deciding where code belongs. Enforces the reuse-first (DRY) search before writing anything new, the four-layer SOLID module layout, the validation pipeline, the security rules in AGENTS.md, and the repo's checks before a PR.
---

# TaskFlow engineering

This skill is the working procedure for the TaskFlow monorepo. The facts it relies on live in the repo, and this skill points to them instead of copying them:

- `docs/architecture/FOLDER_STRUCTURE.md`: where every file goes, module templates, SOLID table, import boundaries, naming. **The source of truth for layout.** If a change doesn't fit it, update that doc in the same PR.
- `AGENTS.md`: the 19 security rules, the OWASP rules and the AI-agent (MCP) rules. Always on.
- `docs/agents/MCP_UTCP.md`: how GraphQL operations become AI-agent tools.

## Pick the task, then read its reference

| Task | Read |
|------|------|
| Any change: before writing a new function, type, decorator, component or helper | [references/reuse-first.md](references/reuse-first.md) (always) |
| New feature module, or a new entity inside a module | [references/new-module.md](references/new-module.md) |
| Backend detail: resolvers, decorators, validation, pipes, guards, errors, transactions, cache, events, audit, migrations, RLS | [references/backend-patterns.md](references/backend-patterns.md) |
| Frontend detail: SDK operations, `*.api.ts`, hooks, query keys, realtime, forms, components | [references/frontend-patterns.md](references/frontend-patterns.md) |
| Reviewing a PR, branch or diff | [references/pr-review.md](references/pr-review.md) |
| Refactoring or removing duplication | [references/refactor.md](references/refactor.md) |
| Anything touching auth, data access, input, uploads, secrets, AI | [references/secure-coding.md](references/secure-coding.md) |
| Commands, CI gates, commits, PRs, and which other skills to use when | [references/workflow.md](references/workflow.md) |

## Rules that apply to every change

1. **Reuse first (DRY).** Before you create anything, search for it. Use what exists, extend it if it almost fits, and only then write new code. Put shared code in its shared home (`core/`, `packages/shared-types`, web `components/` or `lib/`), never a second copy. Procedure in `reuse-first.md`.
2. **Follow the layout.** API modules have four layers, `presentation → application → domain ← infrastructure`; web modules use `api → hooks → pages → components`. ESLint enforces the import boundaries. Don't silence it; move the code.
3. **One contract, three places.** A request or response shape is defined once in `packages/shared-types/src/contracts/`. The GraphQL types `implements` it, the SDK is generated from the schema, and the web uses the SDK types. Never hand-write a type the SDK generates.
4. **The server decides.** Permissions, ownership, ids, roles and limits come from the session and the database, never from the request. Every query filters by `workspaceId`, and RLS is the second line of defence.
5. **Validate on the server, show the same rules in the browser.** class-validator on the `@InputType`, plus `@FormSchema` so the web form uses the same rules. Limits come from shared-types constants.
6. **Errors are domain errors.** Services and policies throw `DomainError`, never Nest HTTP exceptions. The global filter maps them to GraphQL codes.
7. **Small, single-purpose files.** One reason to change per file, aim for under ~200 lines, and name files by role (`.service.ts`, `.policy.ts`, `.mapper.ts`, `typeorm-*.repository.ts`, `.page.tsx`, `use-*.ts`).
8. **Tests next to the code.** Policies get pure unit specs, services get specs with the in-memory fake from `testing/`, and access or RLS behaviour gets an API e2e spec.
9. **Regenerate and commit generated output.** After changing a resolver or an operation, run `pnpm sdk:generate` and commit `schema.graphql` and `generated/graphql.ts`. CI fails when they're stale.
10. **Run the checks before you say it's done:** `pnpm lint && pnpm typecheck && pnpm test`, plus the e2e suite for access, RLS or flow changes. Report failures as they are.

## Output expectations

- When you **create** code, say which existing pieces you reused and why anything new was needed.
- When you **review**, use the report format in `pr-review.md`: findings first, each with a file, a line and a concrete fix.
- When something doesn't fit these rules, say so and propose the smallest change to the rule or the doc. Don't quietly break it.
