# Backend patterns: NestJS, GraphQL, TypeORM

The API is code-first GraphQL at `/api/graphql`. The only other HTTP routes are Better Auth (`/api/auth/*`), `/api/health`, signed webhooks under `/api/integrations/*`, and the agent endpoints (`/api/mcp`, `/api/utcp`). Don't add REST controllers for app features.

## Request pipeline (what runs, in order)

1. **Bootstrap** (`src/bootstrap/*`): helmet security headers and CSP, CORS from env, body size limits, a raw body for webhook routes, WebSocket path lock.
2. **Guards.**
   - Global, registered in `app.module.ts`, in this order (the throttler keys on the user the session guard sets):
     - `SessionGuard`: a valid session or 401. Fails closed. Skipped only for `@Public()`.
     - `UserThrottlerGuard`: rate limit by user, falling back to IP. `@Throttle(...)` tightens it per operation.
   - Attached by decorators, through `applyDecorators(SetMetadata(...), UseGuards(...))`:
     - `@RequirePermissions(...)` adds `WorkspaceAccessGuard`: membership in the `workspaceId` argument's workspace, plus the permissions.
     - `@RequirePlatformAdmin()` adds `PlatformAdminGuard`: SUPER_ADMIN only; everyone else gets NOT_FOUND.
3. **`DataScopeInterceptor`**: runs the whole operation in one transaction with its RLS scope (workspace, user or platform, plus space rules).
4. **Pipes**: the global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`) validates every `@InputType` / `@ArgsType`. Argument pipes (`UUID_PIPE` via `@WorkspaceIdArg()` / `@UuidArg()`) validate ids.
5. **Resolver → service → policy / repository.**
6. **Method decorators on services** run around the call: `@Cached`, `@Audited`, `@Announces`, `@EvictsUserCache`.
7. **`AllExceptionsFilter`**: `DomainError` kinds become GraphQL codes (`NOT_FOUND`, `FORBIDDEN`, `BAD_USER_INPUT`, `CONFLICT`). Clients get generic messages; details go to logs.

Put a concern at the right step: an access rule is a guard or decorator, an input rule a class-validator decorator, a business rule a policy, and a side effect an event. Don't put any of these in a resolver body.

## Validation (payload validation)

- Every input field has class-validator decorators: type, length, format, range. Limits come from `@taskflow/shared-types` constants.
- Use the repo's field decorators (`core/forms/form-field.decorators.ts`) for meaning class-validator lacks:
  - `IsOmittable`: may be left out, never null.
  - `IsClearable`, `IsNullable`: null means "clear".
  - `IsNotBlank`, `IsCalendarDate`.
  - `OnOrAfter('startDate')`, `WithinDaysOf(...)`, `SameAs(...)`.
  - `Label('Due date')` for error messages.
- Put `@FormSchema('<entity>.<action>')` on the `@InputType` so the web form gets exactly the same rules (`formSchemas` query → `useServerForm`).
- Structured or untrusted blobs (JSON, imports, webhooks, model output, third-party responses) are parsed and bounded by a policy or parser in `domain/` (see `template-content.policy.ts`, `realtime-event.ts`), not trusted because they typed-checked.
- Mass assignment: map input fields explicitly onto the entity. Never `Object.assign(entity, input)` or spread a request into a save.

## Writing a custom decorator

Before writing one, check the catalog in `reuse-first.md`; most needs are covered. If you do need one:

- **Parameter decorator** (reads request context): `createParamDecorator`, in `core/http/decorators/` or `core/access/`. See `current-actor.decorator.ts`.
- **Metadata decorator** (read by a guard): `SetMetadata(KEY, value)` plus the guard that reads it with `Reflector`. See `require-permissions.decorator.ts` and `workspace-access.guard.ts`.
- **Method decorator that wraps behaviour**: use `wrapMethod()` from `core/runtime/method-decorator.ts` (keeps `this`, async-safe). Use `decorator-runtime.ts` to reach Nest providers at call time. See `audited.decorator.ts`, `cached.decorator.ts`.
- **Validation decorator**: `registerDecorator` with a rule `describe-rules.ts` can publish, in `core/forms/form-field.decorators.ts`, so the web gets it too.
- Give it a spec, and add it to the catalog in `reuse-first.md`.

## Pipes, guards, interceptors, middleware

- **Pipes** live in `core/http/pipes/`. Prefer an existing pipe or a class-validator rule; a new pipe is for argument transformation shared by many resolvers.
- **Guards** make one check each (SRP) and fail closed: if the check throws, deny. Read metadata with `Reflector`. A check every request needs is a global guard in `app.module.ts`. A check some operations opt into is a decorator that bundles its metadata and `UseGuards` (as `@RequirePermissions` does), so resolvers never write a bare `@UseGuards`.
- **Interceptors**: there is one data-scope interceptor. Don't add per-feature interceptors for things a method decorator or event handler can do.
- **Express middleware** only belongs in `bootstrap/` (headers, body parsers, raw bodies). Feature logic never goes in middleware.

## Errors

- Services and policies: `throw DomainError.notFound('Widget')`, `DomainError.forbidden(...)`, `DomainError.invalid(...)`, `DomainError.conflict(...)`, or `found(value, 'Widget')`.
- "Not yours" and "doesn't exist" both answer NOT_FOUND, so ids can't be probed (no IDOR oracle, no user enumeration).
- No empty `catch`. Catch only to convert or add context, and never around auth (fail closed).

## TypeORM and data access

- Repositories get the current transaction's repository from `TransactionalManager.repository(OrmEntity)`. Don't inject `DataSource` or `getRepository` directly in a feature.
- Always filter by `workspaceId`, even though RLS also does: `findOne({ where: { id, workspaceId } })`, `delete({ id, workspaceId })`.
- Query builder with named parameters (`:workspaceId`) or `query(sql, [$1, $2])`. Never build SQL from strings with user input. `escapeLike` for `LIKE` / `ILIKE`. `ANY($1::uuid[])` for lists.
- Every list has a `limit` and a deterministic `ORDER BY` (with an id tie-breaker for paging). Page sizes are capped (`PAGE_SIZE_MAX`, `WorkspacePageArgs`).
- Client-driven filtering and sorting goes through `core/query` (`@QueryResource` on a `*.query-resource.ts`, `applyResourceQuery`), never through ad hoc `ORDER BY ${field}`.
- Row locks for balances and counters: `.setLock('pessimistic_write')` / `FOR UPDATE` inside the operation's transaction.
- One operation, one connection: run queries one after another, not with `Promise.all`.
- Partial failure inside a larger operation (like automations): `TransactionalManager.savepoint(work)`.

## GraphQL specifics

- Object types `implements` the shared response contract; input types `implements` the shared request contract. Name GraphQL types without the `Gql` suffix: `@ObjectType('Widget') class WidgetGql`.
- Lists declare `complexity`. Paged lists use `PageOf(T)` and `WorkspacePageArgs`. The server also enforces depth (8) and cost (5000).
- IDs are `ID` and validated as UUIDs by `@UuidArg`.
- Subscriptions go through `core/realtime` and the `workspaceEvents` subscription. Don't add a new subscription per feature: publish a domain event and add the web invalidation.
- After any schema change: `pnpm sdk:generate`, then commit.

## Events, cache, audit

- Domain events carry ids only (`{ type, workspaceId, actorId, entityType, entityId, facts }`); handlers load what they need. They're published in the caller's transaction and fanned out after commit.
- `@Cached` reads are invalidated by entity tags on every domain event, so a new entity that is cached must also publish events when it changes.
- `@Audited` for privileged and admin actions (AGENTS.md rule 12): who, what, target and when, with the IP recorded by the logger. The audit log is append-only.

## Ports and adapters (dependency inversion)

- External things (mail, storage, sanitizer, clock, CAPTCHA, AI provider) sit behind an abstract-class port in `domain/` or `core/`, with an adapter in `infrastructure/` or `core/`. The module binds `{ provide: Port, useClass: Adapter }`.
- Third-party responses are untrusted: validate them, set timeouts, and bound the sizes.
- Core never imports a feature module. When core needs feature data, define a port in core and bind a feature adapter in `app.module.ts` (see `membership-reader.port.ts`).
