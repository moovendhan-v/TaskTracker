# Creating a new feature module

The procedure end to end, from shared contract to web page. The `comments` module (`apps/api/src/modules/comments`, `apps/web/src/modules/comments`) is the smallest complete example; copy its shape, not its business rules.

Throughout, `<feature>` is the plural module folder (`comments`), `<Entity>` the singular class name (`Comment`) and `<entity>` its kebab-case form (`comment`).

## 0. Before you start

- [ ] Run the reuse search in `reuse-first.md`. Is this really a new module, or a new entity or use case in an existing one? Prefer extending a module that already owns the data.
- [ ] Non-trivial feature? Plan first (`workflow.md`: `/office-hours`, `/autoplan` or `/plan-eng-review`).
- [ ] Decide the permissions. Reuse an existing one from `packages/shared-types/src/domain/permissions.ts` where it fits. A new permission is data: add it there and to the system roles that should hold it.
- [ ] Decide whether the rows are tenant data (almost always yes: they carry `workspace_id` and get RLS) and whether they live inside a space (then they also carry `space_id` and get the space policy).

## 1. Shared contract: `packages/shared-types`

1. Limits, enums and patterns in `src/domain/<area>.ts`, or next to the contract for a small feature (see `COMMENT_BODY_MAX` in `contracts/comment.contract.ts`).
2. Request and response shapes in `src/contracts/<entity>.contract.ts`:
   ```ts
   export const WIDGET_NAME_MAX = 120;
   export interface WidgetResponse { id: string; name: string; createdAt: string; updatedAt: string }
   export interface CreateWidgetRequest { name: string }
   export interface UpdateWidgetRequest { name?: string }
   ```
   Dates are ISO strings in responses. Never put internal fields (secrets, hashes, other tenants' ids) in a response type.
3. Re-export from `src/index.ts`.
4. If it emits realtime events, add the entity type to `REALTIME_ENTITY_TYPES` in `src/domain/notification.ts`.

## 2. Domain layer: `apps/api/src/modules/<feature>/domain/`

Plain TypeScript only. ESLint blocks Nest, TypeORM, `infrastructure/` and `presentation/` here.

- `<entity>.ts`: `interface <Entity>` plus input types (`type New<Entity> = Pick<...>`).
- `<entity>.repository.ts`: the port, an **abstract class** (Nest needs a runtime token). Small and specific (ISP): only the methods the service needs. Every method takes `workspaceId`. Document the contract (null when not found, ordering, caps).
  ```ts
  export abstract class WidgetRepository {
    abstract findInWorkspace(workspaceId: string, id: string): Promise<Widget | null>;
    abstract listInWorkspace(workspaceId: string, page: PageRequest): Promise<Widget[]>;
    abstract create(widget: NewWidget): Promise<Widget>;
    abstract save(widget: Widget): Promise<Widget>;
    abstract delete(workspaceId: string, id: string): Promise<void>;
  }
  ```
- `<rule>.policy.ts`: one business rule each, as a pure function or object that throws `DomainError` (see `comment-ownership.policy.ts`). Plus `<rule>.policy.spec.ts`.

## 3. Infrastructure layer: `infrastructure/`

- `<entity>.orm-entity.ts`: `@Entity({ name: '<table>' })`, `extends TenantOrmEntity implements <Entity>`, explicit column types, and an `@Index` that starts with `workspaceId` for the main lookup.
- `typeorm-<entity>.repository.ts`: `@Injectable() class TypeOrm<Entity>Repository extends <Entity>Repository`. Get repositories from `TransactionalManager.repository(Entity)` so every call joins the operation's transaction and RLS scope. **Every query filters by `workspaceId`** (`{ id, workspaceId }`), with bound parameters only, `escapeLike` for search, and a `limit` on every list.
- Register the ORM entity in `apps/api/src/core/database/orm-entities.ts`.

## 4. Migration and RLS: `apps/api/src/core/database/migrations/`

- New file `<timestamp>-<kebab-name>.ts`, with a timestamp greater than the last one in `index.ts`, and a class `<PascalName><timestamp>`. Add it to the end of the array in `migrations/index.ts`. **Never edit a migration after it is merged**; write a new one.
- Write SQL with `queryRunner.query`. Give every `up` a working `down`.
- For a tenant table, in the same migration:
  ```sql
  ALTER TABLE widget ENABLE ROW LEVEL SECURITY;
  ALTER TABLE widget FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON widget
    USING (app_can_access_workspace(workspace_id)) WITH CHECK (app_can_access_workspace(workspace_id));
  -- only when the table has space_id:
  CREATE POLICY space_visible ON widget AS RESTRICTIVE
    USING (app_task_space_visible(space_id)) WITH CHECK (app_task_space_visible(space_id));
  ```
  Copy the exact helper names from the latest migration that creates a tenant table (e.g. `1730210000000-qa-test-management.ts`). Never `USING (true)`. The startup check `row-level-security.check.ts` fails if a tenant table lacks forced RLS.
- Add `CHECK` constraints for limits the database can enforce (lengths, enums), as well as validating in code.

## 5. Application layer: `application/`

- `<feature>.service.ts`: `@Injectable()`, constructor-injected **ports** (abstract classes) and other modules' exported services. One public method per use case, taking `actor` / `access` / `workspaceId` first, then the request.
  - Load with `found(await repo.findInWorkspace(...), '<Entity>')`.
  - Check rules with domain policies, and space-level permissions with `SpaceGuard.assert(spaceId, perm)`.
  - Writes that matter get `@Audited('<entity>.create', ...)` (privileged or admin actions must) and `@Announces('<entity>.created', ...)` or `eventBus.publish(domainEvent(...))` for realtime and notifications.
  - Reads that are hot get `@Cached({ entities: ['<entity>'] })`.
  - Money, credits, counters and balances change under a row lock (`SELECT … FOR UPDATE` in the repository) inside the operation's transaction.
  - Run queries one after another, not with `Promise.all`: one operation shares one connection.
- `<entity>.mapper.ts`: `toResponse(entity): <Entity>Response`, an explicit field list (never spread the entity).

## 6. Test fake: `testing/in-memory-<entity>.repository.ts`

Implements the port with the **same contract** as the TypeORM adapter (Liskov): same nulls, ordering, caps and workspace filtering. Use it in `application/<feature>.service.spec.ts`. For RLS or access behaviour, add an API e2e spec in `apps/api/test/e2e/`.

## 7. Presentation layer: `presentation/graphql/`

- `<entity>.types.ts`:
  ```ts
  @ObjectType('Widget')
  export class WidgetGql implements WidgetResponse { @Field(() => ID) id: string; @Field() name: string; /* … */ }

  @FormSchema('widget.save')
  @InputType()
  export class WidgetInput implements CreateWidgetRequest {
    @Field() @IsString() @IsNotBlank() @MaxLength(WIDGET_NAME_MAX) name: string;
  }
  ```
  Validate every input field. Use `IsOmittable` for optional fields that must not be null, and `IsClearable` / `IsNullable` where null means "clear". Take limits from shared-types. Sensitive output fields use `@SensitiveField`.
- `<feature>.resolver.ts`: thin. Each operation has `@RequirePermissions(...)` (or `@RequirePlatformAdmin()`, or `@Public()` with a comment saying why), `@WorkspaceIdArg()`, `@UuidArg('id')` for ids, `@CurrentActor()` / `@CurrentAccess()`, and a `complexity` on lists (`cappedListComplexity(n)` or `pagedComplexity`). Map the arguments, call the service, return. No rules here.
  - Expensive, AI, email or upload operations: `@Throttle(...)` (reuse the shared `PER_MINUTE` helper; see `reuse-first.md`).
  - AI-agent exposure: check the operation against `docs/agents/MCP_UTCP.md`. Add `@AgentTool(false)` to hide it, or `@AgentTool(true)` for a safe membership-only mutation. Never offer delete, admin or security operations.
- List the resolver in `apps/api/src/graphql-resolvers.ts` (a spec fails if you forget).

## 8. Wiring

- `<feature>.module.ts`: wiring only.
  ```ts
  @Module({
    imports: [/* modules whose exported services you use */],
    providers: [WidgetsService, WidgetsResolver, { provide: WidgetRepository, useClass: TypeOrmWidgetRepository }],
    exports: [WidgetsService],
  })
  export class WidgetsModule {}
  ```
- Import it in `apps/api/src/app.module.ts`.

## 9. SDK: `packages/sdk`

1. Add a fragment for the new type to `operations/fragments.graphql`, selecting every field.
2. Add `operations/<feature>.graphql` with the queries and mutations the web uses, all using the fragment.
3. Run `pnpm sdk:generate` and commit `schema.graphql` and `src/generated/graphql.ts`. Never edit the generated file.

## 10. Web module: `apps/web/src/modules/<feature>/`

- `api/<feature>.api.ts`: the only file that imports `@taskflow/sdk` documents. Each function calls `graphql(Document, vars)` and unwraps the field.
- Query keys: add them to `apps/web/src/lib/query-keys.ts`, with a `<feature>Root(workspaceId)` for invalidation.
- `hooks/use-<entities>.ts` (`useQuery`) and `hooks/use-<entity>-mutations.ts` (`useMutation` with invalidation or cache updates, and `toast.error(getErrorMessage(e))` on errors).
- Realtime: map the entity type to its query keys in `core/realtime/invalidations.ts`.
- `components/`: presentational, data through props. Build from `components/{ui,common,kit}`. Forms use `useServerForm('<entity>.save')`.
- `pages/<feature>-*.page.tsx`: containers that call hooks and pass data down. Gate actions with `<Can>` / `usePermissions` (UI only; the server is the real check).
- `store/<feature>.store.ts` only for UI state (Zustand), never server data.
- `index.ts`: the public surface. Other modules import only from here.
- Routes: add them in `apps/web/src/app/routes.tsx`, not in the module.

## 11. Finish

- [ ] Update `docs/architecture/FOLDER_STRUCTURE.md` (§2.6 and §3.4) with the new module, in the same PR.
- [ ] Specs: policy specs, a service spec with the fake, a resolver or access e2e spec, and web unit specs for pure `lib/` helpers.
- [ ] `pnpm lint && pnpm typecheck && pnpm test`, then `pnpm test:e2e` (or the API half) because the change adds access rules and a table.
- [ ] Self-review with `pr-review.md`, then run `/security-review` (AGENTS.md rule 17: it touches data access).
