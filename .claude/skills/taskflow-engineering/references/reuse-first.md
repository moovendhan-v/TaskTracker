# Reuse first (DRY)

Search before you write. A second copy of a rule, limit, helper or type is a future bug: one copy gets fixed and the other doesn't.

## The search procedure (do this every time)

1. **Name what you need in plain words:** "parse a UUID argument", "check the caller may edit this space", "format minutes as hours", "a dialog that asks for a name".
2. **Look in the shared homes first, in this order:**
   - API cross-cutting: `apps/api/src/core/**` (catalog below, and FOLDER_STRUCTURE.md §2.3).
   - Contracts, constants, limits, enums, pure helpers used by both apps: `packages/shared-types/src/**`.
   - Another module's exported service or domain policy: `apps/api/src/modules/*/application/*.service.ts`, `*/domain/*.policy.ts`.
   - Web cross-cutting: `apps/web/src/core/**`, `apps/web/src/components/{ui,common,kit,layout}/**`, `apps/web/src/lib/**`.
   - Another web module's public surface: `apps/web/src/modules/*/index.ts`.
3. **Search by behaviour, not just by name.** Names drift, so search for the operation itself:
   ```bash
   rg -n "export (const|function|class|abstract class) \w*(Uuid|Page|Escape|Clamp|Slug|Duration)" apps packages
   rg -n "ParseUUIDPipe|escapeLike|toPageRequest|found\(" apps/api/src
   rg -n "<the constant or regex you were about to write>" apps packages
   rg -ln "<domain word>" apps/api/src/core apps/web/src/lib apps/web/src/components packages/shared-types/src
   ```
4. **Decide:**
   - **Fits:** use it.
   - **Almost fits:** extend it (a new option or a new adapter behind the port), keeping existing callers working. Add a test for the new case.
   - **Doesn't exist, but two or more places need it:** create it once in the right shared home (table below), then use it in every place.
   - **Only one place needs it:** keep it private to that file or module. Don't promote code to `core/` "just in case".
5. **Say what you reused** in the PR description: "Uses `SpaceGuard.assert`, `found()`, `COMMENT_BODY_MAX`; new: `X` because …".

## Where shared code goes

| It is… | Put it in |
|--------|-----------|
| A limit, enum, regex or constant both apps use | `packages/shared-types/src/domain/<area>.ts` |
| A request or response shape | `packages/shared-types/src/contracts/<feature>.contract.ts` |
| A pure helper both apps use (no Node or DOM) | `packages/shared-types/src/**` |
| An API cross-cutting concern (decorator, pipe, guard, port) | `apps/api/src/core/<area>/` |
| One business rule used by two services | that module's `domain/<rule>.policy.ts`, exported through its service or imported by path |
| A GraphQL argument or type used by many resolvers | `apps/api/src/core/graphql/` |
| A web UI piece with no feature knowledge | `apps/web/src/components/{ui,common,kit}/` |
| A web pure helper | `apps/web/src/lib/` |
| A TanStack Query key | `apps/web/src/lib/query-keys.ts` (the single factory) |

## Catalog: what already exists (check here before writing)

### API: `apps/api/src/core`

| Need | Use | Path |
|------|-----|------|
| Value or NOT_FOUND | `found(value, 'Space')` | `core/domain/found.ts` |
| Business error | `DomainError.notFound/forbidden/invalid/conflict` | `core/domain/domain-error.ts` |
| Paging in a repository port | `PageRequest`, `toPageRequest()` | `core/domain/page-request.ts` |
| Paged GraphQL result and args (max 100) | `PageOf(T)`, `PageArgs`, `WorkspacePageArgs`, `pagedComplexity`, `cappedListComplexity(n)` | `core/graphql/page.type.ts` |
| `workspaceId` and id arguments, validated as UUID | `@WorkspaceIdArg()`, `@UuidArg('taskId')`, `@OptionalUuidArg(...)` | `core/graphql/args.ts` |
| UUID pipes | `UUID_PIPE`, `OPTIONAL_UUID_PIPE`, `UUID_LIST_PIPE` | `core/http/pipes/uuid.pipe.ts` |
| Field rules beyond class-validator | `IsOmittable`, `IsClearable`, `IsNullable`, `IsNotBlank`, `IsCalendarDate`, `OnOrAfter`, `WithinDaysOf`, `SameAs`, `Label` | `core/forms/form-field.decorators.ts` (re-exported by `core/graphql/validation.ts`) |
| Publish a form's rules to the web | `@FormSchema('feature.action')` | `core/forms/form-schema.decorators.ts` |
| Permission check on an operation | `@RequirePermissions('task.update')` | `core/access/require-permissions.decorator.ts` |
| Super-admin only | `@RequirePlatformAdmin()` | `core/access/require-platform-admin.decorator.ts` |
| Space-level allow or deny inside a service | `SpaceGuard.assert(spaceId, perm)`, `SpaceGuard.allowed(...)` | `core/access/space-guard.ts` |
| Field visible only with a policy | `@SensitiveField('member.email', () => String)` | `core/access/sensitive-field.decorator.ts` |
| Who is calling | `@CurrentActor()`, `@CurrentAccess()`, `@CurrentUser()`, `@CurrentRequest()` | `core/http/decorators/`, `core/access/current-access.decorator.ts` |
| A public route (must say why in a comment) | `@Public()` | `core/http/decorators/public.decorator.ts` |
| Audit-log a privileged change | `@Audited('space.update', { ... })` | `core/audit/audited.decorator.ts` |
| Publish a domain event after success | `@Announces('space.updated', ...)`, or `EventBus.publish(domainEvent(...))` | `core/events/` |
| Cache a read | `@Cached({ entities: [...], shared? , ttlSeconds? })`, `@EvictsUserCache(...)` | `core/cache/` |
| Transactions | `UnitOfWork.run(...)`, `TransactionalManager.repository(Entity)`, `.savepoint(...)` | `core/database/` |
| Filter, sort and page a list from a client query | `@QueryResource`, `@QueryField`, `@ResourceQueryArg()`, `@ValidatedQuery('tasks')`, `applyResourceQuery` | `core/query/` |
| Escape `LIKE` input | `escapeLike(value)` | `core/http/utils/escape-like.ts` |
| Hide or offer an operation as an AI-agent tool | `@AgentTool(false)` / `@AgentTool(true)` | `core/agent/agent-tool.decorator.ts` |
| Encrypt a secret you must read back | `SecretBox` | `core/crypto/secret-box.ts` |
| Current time (testable) | inject `Clock` | `core/time/clock.port.ts` |
| Files | `FileStorage` port, file-type checks | `core/storage/` |

### Web: `apps/web/src`

| Need | Use | Path |
|------|-----|------|
| Call the API | `graphql(Document, vars)` | `core/api/graphql-client.ts` (only from a module's `api/*.api.ts`) |
| Query keys | `queryKeys.*` | `lib/query-keys.ts` |
| Live refresh on server events | add the entity to `invalidations.ts` | `core/realtime/invalidations.ts` |
| A form with the server's rules and errors | `useServerForm('feature.action')` | `core/forms/use-server-form.ts` |
| A readable error message | `getErrorMessage(error)` | `lib/errors.ts` |
| Toasts | `notify.*` / `toast` | `components/kit/notify.ts`, `components/ui/sonner.tsx` |
| Permission-aware UI | `usePermissions`, `<Can>` | `modules/workspaces/index.ts` |
| Table, modal, picker, section, charts, stat cards | `components/kit/*` | `components/kit/` |
| Dialogs, empty, error and loading states, page header, icons | `components/common/*` | `components/common/` |
| Dates, days, periods, CSV export, class names | `lib/dates.ts`, `lib/days.ts`, `lib/periods.ts`, `lib/export-csv.ts`, `lib/cn.ts` | `lib/` |

## Known duplication to fix (don't add more copies)

- `const PER_MINUTE = (limit) => ({ default: { limit, ttl: 60_000 } })` is copied in 11 resolvers (`bugs`, `api-tokens`, `ai`, `checklists`, `hr/attendance`, `qa`, `chat`, `attachments`, `bug-intake`, `organizations/invitations`, `documents/doc-templates`). New code should not add a 12th. Move it once to `core/http/throttle.ts` (refactor procedure in `refactor.md`) and import it.

When you find another duplicate, add it to this list in the same PR, or fix it.
