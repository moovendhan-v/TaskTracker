# Workflow, commands and the skills used to build this repo

## The build loop

1. **Understand and plan.** Read the relevant module and FOLDER_STRUCTURE.md. For a non-trivial feature, plan before code (gstack `/office-hours` to sharpen the idea, then `/autoplan`, `/plan-eng-review` or `/plan-design-review`). Feature plans live in `docs/plan/` (one file per feature, e.g. `D1_CHAT.md`).
2. **Reuse search** (`reuse-first.md`).
3. **Build in this order:** shared-types → domain → infrastructure + migration → application → presentation → SDK → web (`new-module.md`).
4. **Test** as you go: specs next to the code, e2e for access, RLS and flows.
5. **Self-review** with `pr-review.md`, plus `/code-review`, `/simplify` for clean-ups, and `/security-review` when auth, data, payments or uploads changed.
6. **QA the running app:** `./scripts/dev.sh` (dev stack in Docker), then gstack `/qa <local URL>` or `/browse` for our own app. `/design-review` for visual polish.
7. **Ship:** commit, push, open the PR (gstack `/ship`, or by hand), and watch CI.

Debugging: gstack `/investigate` (root cause before a fix). If a gstack skill says its binaries aren't built, ask the user to run `cd ~/.claude/skills/gstack && ./setup`.

## Commands

| What | Command |
|------|---------|
| Install (CI-identical) | `pnpm install --frozen-lockfile` |
| Lint (incl. import boundaries) | `pnpm lint` |
| Typecheck all packages | `pnpm typecheck` |
| Unit tests | `pnpm test` (one package: `pnpm --filter @taskflow/api test`) |
| Build | `pnpm build` |
| Regenerate the GraphQL schema and SDK | `pnpm sdk:generate`, then commit `packages/sdk/schema.graphql` and `src/generated/graphql.ts` |
| API e2e (needs the test DB) | `./scripts/create-e2e-database.sh`, then `pnpm --filter @taskflow/api test:e2e` |
| Browser e2e | `pnpm --filter @taskflow/web test:e2e` |
| Run migrations | `pnpm --filter @taskflow/api migration:run` |
| Dev stack (Docker) | `./scripts/dev.sh` / `./scripts/dev.sh down` |
| Full local stack | `pnpm infra:up` / `pnpm infra:down` |

## CI gates (`.github/workflows/ci.yml`): all must pass

- `pnpm install --frozen-lockfile` and `pnpm audit --audit-level high`.
- Generated SDK is up to date (regenerate and diff).
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
- API e2e and browser e2e against a real Postgres with the production role setup.
- Terraform format and validate; Docker Compose config valid.

Never skip, disable or loosen a test to get green. Fix the cause, or report it.

## Commits and PRs

- Conventional prefixes, as in the history: `feat(<area>): …`, `fix: …`, `docs: …`, `refactor: …`, `test: …`, `chore: …`. Write what changed and why in plain words.
- One concern per PR. Refactors separate from features.
- PR description: what and why, what was reused, screenshots for UI (`docs/screenshots/`), checks run, and migration or rollout notes.
- Commit `pnpm-lock.yaml` with dependency changes. Never commit `.env` files or secrets.

## Skills and tools used to build this repo

| Skill or tool | Use it for |
|---------------|------------|
| `taskflow-engineering` (this skill) | Writing, changing, reviewing and refactoring code here |
| `saas-security-audit` (`.claude/skills/saas-security-audit`) | Whole-app security audit: the 19 checks plus OWASP (`NN/19 FIXED`) |
| `/security-review` | Security review of a branch's changes; required for auth, data, payment and upload changes |
| `/code-review` | Correctness review of a diff or PR (`--fix` to apply) |
| `/simplify` | Clean-ups, reuse and simplification on changed code |
| gstack: `/office-hours`, `/autoplan`, `/plan-eng-review`, `/plan-design-review` | Planning before building |
| gstack: `/review`, `/qa`, `/browse`, `/design-review`, `/ship`, `/investigate`, `/cso` | Review, QA of the running app, design polish, shipping, debugging, security |
| REA (reverse-engineering MCP) | Only under `docs/research/REA_RESEARCH_PROTOCOL.md`: terms check, log entry, user approval first |
