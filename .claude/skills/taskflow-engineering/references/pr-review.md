# PR review

Review the diff against this repo's rules, find real problems, and give a concrete fix for each. Report findings, not compliments.

## Procedure

1. **Get the diff and its intent.**
   - Local branch: `git fetch origin main && git diff origin/main...HEAD` and `git log origin/main..HEAD --oneline`.
   - GitHub PR: read the description, linked issue and changed files (`gh api repos/{owner}/{repo}/pulls/{n}/files` where `gh` porcelain is unavailable).
   - Note which areas it touches: API module, migration, shared-types, SDK, web module, infra, CI.
2. **Read the changed files in full**, not just the hunks, plus the code they call. A hunk can look fine while the function around it is wrong.
3. **Run the checks** (or read CI): `pnpm lint`, `pnpm typecheck`, `pnpm test`; add `pnpm test:e2e` when access, RLS or flows changed. Stale SDK: `pnpm sdk:generate && git diff --exit-code packages/sdk`.
4. **Walk the checklist below.** Only flag what you can point to in the code.
5. **Verify each finding** before reporting it: re-read the code, and confirm the failure scenario is real (inputs → wrong result). Drop anything speculative.
6. **Report** in the format at the bottom, most severe first.

For a deeper pass, also run the built-in `/code-review` (correctness) and `/security-review` (required by AGENTS.md rule 17 for auth, data access, payments or uploads). Use `/simplify` for clean-up suggestions.

## Checklist

### Reuse and DRY
- [ ] Does any new function, type, constant, regex, decorator, pipe, component or hook duplicate something that exists? Search with `reuse-first.md`, and name the existing one in the finding.
- [ ] Is a limit or enum copied instead of imported from `@taskflow/shared-types`?
- [ ] Is a request or response type hand-written when shared-types or the generated SDK already has it?
- [ ] Are two new code paths nearly identical, so one helper should serve both?
- [ ] Does it add a copy of a known duplicate (`reuse-first.md`, "Known duplication")?

### Structure and SOLID
- [ ] Is each file in the right layer and folder (FOLDER_STRUCTURE.md)? Does it follow the naming by role?
- [ ] Is the resolver thin (no rules, no repository calls)? Do services depend on ports, not TypeORM?
- [ ] Is `domain/` free of Nest and TypeORM imports? Did anyone add an `eslint-disable` for boundaries?
- [ ] Is each new port small (ISP)? Does the in-memory fake honour the same contract as the adapter (LSP)?
- [ ] Is a new provider added as an adapter behind a port, not by editing callers (OCP)?
- [ ] Is anything over ~200 lines, or does a file have more than one reason to change?
- [ ] For a new module or folder: is FOLDER_STRUCTURE.md updated?

### GraphQL, validation, SDK
- [ ] Does every input field have class-validator rules with shared limits? Is `@FormSchema` on forms the web uses?
- [ ] Are optional versus clearable versus nullable semantics right (`IsOmittable`, `IsClearable`, `IsNullable`)?
- [ ] Are ids taken with `@UuidArg` / `@WorkspaceIdArg`? Do lists have `complexity` and a capped page size?
- [ ] Do object types `implements` the shared contract? Do responses go through a mapper with explicit fields (no internal fields leaking)?
- [ ] Is the resolver listed in `graphql-resolvers.ts`? Are `schema.graphql` and `generated/graphql.ts` regenerated and committed?
- [ ] Is AI-agent exposure right: `@AgentTool(false)` on anything that shouldn't be a tool, and no delete, admin or security operation offered?

### Data and migrations
- [ ] Does every repository query filter by `workspaceId` and use bound parameters? Are lists limited and ordered deterministically?
- [ ] Does a new tenant table have ENABLE + FORCE RLS, a `tenant_isolation` policy, a `space_visible` policy when it has `space_id`, and no `USING (true)`?
- [ ] Is the migration new (no merged migration edited), listed in `migrations/index.ts`, with a working `down`?
- [ ] Is the ORM entity registered in `orm-entities.ts`?
- [ ] Do money, counters and balances change under a row lock in one transaction? No `Promise.all` over queries in one operation?

### Security (AGENTS.md)
- [ ] Does every operation have `@RequirePermissions` / `@RequirePlatformAdmin`? Does every `@Public()` have a comment saying why?
- [ ] Do ownership and roles come from the session and database, never the request body? Is there an IDOR check (`id AND workspace_id`, plus `SpaceGuard` for space-level actions)?
- [ ] Do not-found and not-allowed look the same (NOT_FOUND)? No user enumeration?
- [ ] Are expensive, AI, email or upload operations throttled? Is a privileged action `@Audited`?
- [ ] No raw HTML from users, no `eval`, no string-built SQL or shell, no secrets in code, logs or responses?
- [ ] Uploads: magic-byte check, size limit, renamed, private storage, signed URLs?
- [ ] New dependency: needed (not covered by existing code)? Pinned, lockfile committed, no known high or critical advisories, not a typosquat?

### Web
- [ ] Is the SDK imported only from `api/*.api.ts`? Is server state only in TanStack Query, with keys from `query-keys.ts`?
- [ ] Do mutations invalidate the right keys? Is the realtime invalidation added for new entity types?
- [ ] Do forms use `useServerForm`, with no rules duplicated client-side?
- [ ] Are loading, error and empty states handled? Is UI gating only cosmetic, backed by a server check?
- [ ] Are existing `ui`, `common` and `kit` components reused?

### Tests
- [ ] Do new policies have unit specs, and services have specs with the fake? Is new access or RLS behaviour covered by an e2e spec?
- [ ] Do tests assert behaviour, not implementation? No skipped or loosened tests to get green.

## Report format

```
## Review: <branch or PR>

**Verdict:** request changes | approve with nits | approve
**Checks:** lint ✅ · typecheck ✅ · unit ❌ (2 failing: …) · e2e not run (why)

### Findings
1. [important] apps/api/src/modules/widgets/infrastructure/typeorm-widget.repository.ts:42 — `findById` filters by `id` only.
   Scenario: a member of workspace A passes a widget id from workspace B and reads it if RLS is ever off for that table.
   Fix: `where: { id, workspaceId }`; add an e2e case for cross-workspace access.
2. [dry] apps/api/src/modules/widgets/presentation/graphql/widget.types.ts:12 — `MaxLength(120)` duplicates `NAME_MAX` in shared-types `domain/workspace.ts`.
   Fix: import `NAME_MAX`.
3. [nit] …

### Reused well
- (optional, one line) …
```

Severity: **important** (a bug or security hole this change adds), **dry** (duplication of existing code), **structure** (wrong layer, boundary or SOLID break), **pre-existing** (found nearby, not caused by this change), **nit** (minor). Post comments on GitHub only when the user asks.
