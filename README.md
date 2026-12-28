# TaskFlow

TaskFlow is a work-management app: tasks and boards, sprints, docs, and HR (people directory and time off) in one workspace, with project templates, automations, a GitHub integration, built-in and custom roles with space-level policies, live updates, an inbox and a platform admin console. It's built in our own visual style; see [the plan](docs/plan/TASKFLOW_PLAN.md) for scope.

Docs pages open in [Md2Magic](https://md2magic.cybertechmind.com/): text, diagrams, slides, databases and APIs on one canvas, with the live status of the tasks they name.

| Part | Stack |
|------|-------|
| API | NestJS 12, GraphQL (Apollo, code-first), TypeORM, Postgres 16 with row-level security, Better Auth |
| Web | React 19, Vite, TanStack Router and Query, Zustand, Tailwind and shadcn/ui |
| Shared | `@taskflow/shared-types` (domain constants and contracts), `@taskflow/sdk` (typed GraphQL operations generated from the schema) |
| Infra | Docker Compose and Terraform (Docker provider) for the local stack, GitHub Actions CI |

## Screenshots

Captured from the demo workspace (`pnpm --filter @taskflow/api seed`). All of them are in [docs/screenshots](docs/screenshots).

| | |
|---|---|
| ![Home dashboard](docs/screenshots/ui-01-home.png) | ![Home charts](docs/screenshots/ui-02-home-charts.png) |
| ![List view grouped by status](docs/screenshots/ui-04-list.png) | ![Bulk actions on selected tasks](docs/screenshots/ui-05-list-bulk.png) |
| ![Board view](docs/screenshots/ui-06-board.png) | ![Table view built from the resource schema](docs/screenshots/ui-07-table.png) |
| ![Calendar](docs/screenshots/ui-08-calendar.png) | ![Timeline](docs/screenshots/ui-09-timeline.png) |
| ![Team planner](docs/screenshots/ui-10-team-planner.png) | ![Time report](docs/screenshots/ui-11-time-report.png) |
| ![Project dashboard](docs/screenshots/ui-12-project-dashboard.png) | ![Task detail](docs/screenshots/ui-14-task-detail.png) |
| ![Timesheets](docs/screenshots/ui-15-timesheets.png) | ![Log time](docs/screenshots/ui-16-log-time.png) |
| ![Daily log](docs/screenshots/ui-17-daily-log.png) | ![My tasks](docs/screenshots/ui-18-my-tasks.png) |
| ![Sprints](docs/screenshots/ui-19-sprints.png) | ![List in light mode](docs/screenshots/ui-20-list-light.png) |

## Repository layout

```
apps/api        NestJS API: one module per feature, four layers each (see docs/architecture)
apps/web        React app: one module per feature, mirrors the API
apps/landing    public marketing site (Next.js static export, deploys to Netlify)
packages/sdk    schema.graphql, operations/*.graphql and the generated typed client
packages/shared-types   permission keys, domain constants, request/response contracts
infra/docker    docker-compose.yml and the Postgres role script
infra/terraform the same stack with the Docker provider
docs/           plan, architecture (folder structure and rules), research log
```

The file-by-file layout and the SOLID and import-boundary rules are in [docs/architecture/FOLDER_STRUCTURE.md](docs/architecture/FOLDER_STRUCTURE.md). ESLint enforces the boundaries.

## Dev environment in one command

Needs only Docker with Compose v2.

```sh
./scripts/dev.sh
```

(`pnpm dev:stack` does the same.)

The first run creates `.env` from `.env.example` with fresh random secrets (git-ignored, `chmod 600`, never printed). Then it starts Postgres, Redis and Mailpit and runs a bootstrap container that installs dependencies, builds the shared packages and the API, applies migrations as the schema owner and seeds the demo workspace. Finally it starts the API and the Vite app with live reload, and follows their logs.

| | |
|---|---|
| App | http://localhost:5180 |
| API | http://localhost:3100/api/graphql |
| Emails (Mailpit) | http://localhost:8125 |
| Postgres | localhost:55432 (loopback only) |

Sign in as `avery@example.com` (or jordan@, sam@, kai@) with `SEED_PASSWORD` from `.env`. Every step is idempotent, so running it again only starts things. The dev ports differ from the other stack's (`pnpm infra:up`), so both can run at once, and the script never stops anything: if a port is taken it moves to the next free one, saves it in `.env` and prints the addresses it used. An older `.env` gets any settings it lacks added. To start it in the background without following the logs, run `./scripts/dev.sh start` (or `-d`). Other commands: `./scripts/dev.sh down` (stop, keep data), `logs`, `bootstrap` (re-run install, build, migrations and seed), `reset` (delete the database and dependency volumes). Ports and seeding are set in `.env` (`DEV_WEB_PORT`, `DEV_API_PORT`, `DEV_POSTGRES_PORT`, `DEV_MAIL_PORT`, `SEED_DEMO`). Behind a proxy that inspects TLS, put its CA in a git-ignored `infra/docker/docker-compose.dev.override.yml` (mount it into `bootstrap` and set `NODE_EXTRA_CA_CERTS`); the script picks that file up.

The compose file is `infra/docker/docker-compose.dev.yml`. Dependencies live in Docker volumes, so they never mix with `node_modules` on the host, and the API and web containers run as your user, so files they write stay yours.

## Run the whole stack in Docker

Needs Docker with Compose.

```sh
cp .env.example .env
# Fill in POSTGRES_PASSWORD, APP_DB_OWNER_PASSWORD, APP_DB_PASSWORD and BETTER_AUTH_SECRET
# (e.g. `openssl rand -base64 48` for each). Never commit .env.
pnpm infra:up      # builds the images, runs migrations, starts Postgres, the API and the web app
```

Open http://localhost:8080. Production builds require a CAPTCHA and outgoing mail, so the stack uses safe local defaults:

- **CAPTCHA:** Cloudflare's public Turnstile test keys, which always pass. Set `TURNSTILE_SECRET_KEY` and `VITE_TURNSTILE_SITE_KEY` to real keys for a real deployment.
- **Mail:** a Mailpit container. Password reset emails land in its inbox at http://localhost:8025, and nothing leaves the machine. Set `SMTP_URL` and `MAIL_FROM` to a real provider for a real deployment.

`./scripts/prod.sh` does the same in one step and waits until the app is healthy: `./scripts/prod.sh up [PUBLIC_URL] [PORT]` (creates `.env` with random secrets if missing), then `./scripts/prod.sh admin admin@example.com` creates the platform admin with a generated password, printed once. `status`, `logs` and `down` do what they say.

The web app listens on `127.0.0.1:${WEB_HOST_PORT}` only. To put it behind a host proxy or port forwarder, set `WEB_BIND_ADDRESS=0.0.0.0` and `PUBLIC_URL` to the address people open (it must be HTTPS: production cookies are `Secure`).

`pnpm infra:down` stops everything.

The same stack is described in Terraform under `infra/terraform`: copy `terraform.tfvars.example` to `terraform.tfvars`, fill it in, then `terraform init && terraform apply`.

## Develop locally

Needs Node 22 (`.nvmrc`), pnpm 10 (`corepack enable`) and Docker for Postgres.

```sh
pnpm install
cp .env.example .env          # fill in the values; see the comments in the file
pnpm db:up                    # only Postgres, on 127.0.0.1:5432, with the two roles below
pnpm --filter @taskflow/api migration:run
SEED_PASSWORD='choose-a-password' pnpm --filter @taskflow/api seed   # optional demo workspace
pnpm dev:api                  # http://localhost:3000
pnpm dev:web                  # http://localhost:5173 (proxies /api to the API)
```

`DATABASE_URL` uses the runtime role (`APP_DB_USER`/`APP_DB_PASSWORD`) and `MIGRATION_DATABASE_URL` the schema owner (`APP_DB_OWNER`/`APP_DB_OWNER_PASSWORD`). The API's dev and CLI scripts read the repo's `.env`.

The seed creates "Northwind Studio" with three accounts (avery@, jordan@ and sam@example.com) that sign in with `SEED_PASSWORD`. It refuses to run when `NODE_ENV=production`.

## The API

Everything is GraphQL at `POST /api/graphql`. The only other routes are Better Auth's own handler at `/api/auth/*` (sign-up, sign-in, sessions, password reset), the `GET /api/health` liveness probe for Docker, and the signed GitHub webhook at `POST /api/integrations/github/webhook/:id`. Outside production, introspection is on, so any GraphQL client can browse the schema; the schema is also committed at `packages/sdk/schema.graphql`.

Every workspace-scoped operation takes a `workspaceId` argument. A guard checks membership and permissions before the resolver runs, and callers outside the workspace get `NOT_FOUND`.

### Live updates and the inbox

The same path also takes GraphQL subscriptions over WebSocket (`graphql-ws`). `subscription workspaceEvents(workspaceId)` streams what changes in a workspace (`task.updated`, `comment.created`, `notification.created` and so on). Events carry ids only: the web app refreshes the affected queries, so every read still goes through the normal permission checks. Notification events only reach their recipient.

Services publish domain events inside their transaction, and `pg_notify` sends them on commit, so nothing is announced for a change that rolled back, and every API instance receives every event. The inbox (`query notifications`, `mutation markNotificationsRead`) is filled from the same events: assignments, comments on your tasks, time-off requests and decisions, and being added to a workspace. You never get notified about your own actions.

Sockets check the `Origin` header against `CORS_ORIGINS` and the session cookie before the connection is accepted. Subscribing needs workspace membership, and the server rechecks the session and membership every 30 seconds and ends the stream when either is gone. Reverse proxies need to pass the WebSocket upgrade for `/api/graphql` (the bundled nginx config and the Vite dev proxy do).

### Validation: one set of rules

Input rules live only on the API's input classes (class-validator), and `@FormSchema('task.create')` publishes them. The public `formSchemas` query returns every form's fields and rules (required, lengths, ranges, patterns, enums, dates, and cross-field rules such as "end on or after start"), each with the message the API itself uses. The web app has no validation library of its own: `useServerForm('task.create')` checks input in the browser with those rules, and when the API rejects a submit anyway, its per-field messages (`extensions.fields`) land next to the same inputs. The sign-in, sign-up and password forms work the same way; Better Auth checks them in a `before` hook.

### Filters, sorting and paging

Every list that grows (tasks, members, the audit log) is a *query resource*: a class in the feature's `infrastructure/` folder that declares which fields exist and how each can be filtered and sorted.

```ts
@QueryResource({ name: 'tasks', label: 'Tasks', permission: 'task.view', idColumn: 'task.id', defaultSort: [{ field: 'position', direction: 'asc' }] })
export class TaskQueryResource {
  @QueryField({ type: 'enum', column: 'task.status_id', sortable: true })   // options: the space's own statuses
  statusId: string;

  @QueryField({ type: 'json', column: 'task.metadata' })   // filter as metadata.<key>
  metadata: string;
}
```

Clients send filters as a tree (`and`, `or`, `not`, conditions with `eq`, `neq`, `lt`…`gte`, `between`, `in`, `nin`, `contains`, `starts_with`, `ends_with`, `is_null`, `is_not_null`) or as a compact query string:

```graphql
searchTasks(workspaceId: $w, query: { where: "statusCategory[in]=unstarted,started&metadata[order_id]=6735&assigneeId=@me", sort: [{ field: "dueDate", direction: desc }], pageSize: 50 })
```

The API checks every field, operator and value against the resource, enforces limits (depth 4, 30 conditions, 100 values per list, page size per resource) and compiles the rest to SQL with bound parameters only. `resourceSchema(workspaceId, resource)` describes each resource (fields, types, operators, enum options, sortable fields, page sizes, which of and/or/not are allowed), trimmed to the fields the caller may see, so the web app builds its tables and filter UI from it instead of hard-coding them.

### Tasks: custom statuses and richer work items

Each space has its own statuses (`statuses`, `createStatus`, `updateStatus`, `reorderStatuses`, `deleteStatus` with a status to move tasks to). New spaces start with To do, In progress, In review, Blocked and Done. Every status has a name, a colour and a category (`unstarted`, `started`, `review`, `blocked`, `done`, `cancelled`), and sprint progress, the backlog, "completed" timestamps and overdue warnings all go by the category, so renaming or adding statuses never breaks them.

Tasks also have a workspace-wide number (`taskByNumber`), a type, subtasks (up to three levels, same list), start date, estimate, progress, watchers (`watchTask`; watchers hear about comments), relations (blocks, relates to, duplicates), an activity history of field changes (`taskActivity`) and custom fields. Custom fields are defined per space (`customFields`, text, number, date, checkbox, select, multi-select, URL) and can be filtered and sorted like built-in fields as `custom.<key>`. Spaces have a status, dates and their own custom fields too.

### Time tracking and dashboards

People with `time.log` start and stop a timer (`startTimer`, `stopTimer`, one running per person), log time against a task or a project (`logTime`), or save a whole day at once (`logTimeBatch`, all or none, at most 24 hours). `timeEntries(from, to)` feeds timesheets and the Time view. Without `time.view_all` a person only ever sees their own entries, and changing someone else's entry needs `time.manage` and is audited. The managed *Time manager* policy grants both.

`dashboard(input: { from, to, timeZone, spaceId?, userIds? })` returns everything the Home and project dashboards show: live task counts (open, closed, overdue, due soon, unassigned), status and priority breakdowns, overdue aging, a due-date forecast, created vs closed per week, hours per day, person, project and task, workload per person, project health, phases (parent tasks with their subtasks) and the overdue, due-soon and recently updated lists. All of it is computed in SQL with bound parameters, and the result is cached until a task, status, space or time entry changes. Hours cover everyone only for callers with `time.view_all`.

### Spaces, folders, lists and docs

A space (project) holds folders, which hold lists and other folders (`folders`, `createFolder`, `moveFolder`, `deleteFolder`; at most three levels, and deleting a folder moves what it holds up a level). Lists can sit in a folder or directly in the space (`moveList`). Docs can belong to a space (`createDocument` with `spaceId`, or `moveDocument` with `spaceId` for a top-level page, which carries its sub-pages along). Spaces, folders, lists and docs take an `icon` from a fixed set of keys (`IconKey`), so icons never carry markup or URLs.

### Sprints

The Sprints tab shows the running sprint's health (days left, work done against time gone, a burndown against the ideal line, tasks by status and open work per person), planning lanes for the active and planned sprints next to the backlog (drag tasks between them, or select several and move them together), and the completed sprints with a velocity chart.

### Project templates

`projectTemplates` lists a built-in gallery (Scrum, Kanban, bug tracking, marketing campaign, content calendar, product launch, client project, employee onboarding) and the workspace's own templates. `createSpaceFromTemplate` builds a whole space (statuses, custom fields, folders, lists and optional starter tasks, subtasks and docs) through the normal services in one transaction. `saveSpaceAsTemplate` turns a space into a template, and `spaceTemplateContent` returns it as JSON to export; `importTemplate` takes such a file and checks every field (sizes, known icons, colours and enums, references only to earlier entries) before storing it.

### Automations

Each space can have automations (`automations`, `createAutomation`, `updateAutomation`, `setAutomationEnabled`, `deleteAutomation`, `automationRuns`): *when* a task is created, changes status, priority or due date, is assigned or commented on, or a linked pull request opens, merges or closes, *for* tasks in some lists or of some types or priorities, *then* set the status or priority, assign or unassign, and notify people in their inbox with a message that fills in `{{task}}`, `{{status}}`, `{{actor}}` and `{{pr}}`. Rules run in the same transaction as the change, as the person who last saved them, with that person's access re-checked each time (a rule whose owner left or lost a permission is skipped). Each rule runs in its own savepoint, so a failing rule never undoes the user's change, and changes made by rules never trigger rules. Every run is logged. Managing automations needs `automation.manage` in that space.

### GitHub

Workspace settings → Integrations connects a repository (`connectGithub`, needs `integration.manage`) and returns a webhook URL and secret, shown once, to add in GitHub (content type `application/json`, event "Pull requests"). Pull requests that mention a task as `<PREFIX>-<number>` (prefix per connection, `TF` by default) in their title, description or branch link to it (`taskPullRequests`), move it to the first status of a chosen meaning when they open or merge, and fire the GitHub automation triggers. `POST /api/integrations/github/webhook/:connectionId` is the only route outside GraphQL, Better Auth and health: it reads the raw body (JSON only, size limited), checks `X-Hub-Signature-256` in constant time, handles each delivery id once, and treats the payload as untrusted. Secrets are stored encrypted (AES-256-GCM, key derived from `BETTER_AUTH_SECRET`; rotating that secret means making new webhook secrets with `rotateGithubSecret`).

### Building blocks for the web app

Screens are assembled from a small kit in `apps/web/src/components/kit`, each piece configured through props rather than copied: `DataTable` (multi-column sort, selection, paging, column show/hide, drag to reorder, drag to resize; the layout goes in and comes out so callers can save it), `Modal` (sizes, header actions, footer, optional side column), `Section` (collapsible, controlled or remembered), `Segmented`, `Panel`, `StatCard`, `StatusPill`, small charts, and `notify` for toasts with shared durations. `ResourceTable` (in the `resources` module) builds a `DataTable` and a filter builder from `resourceSchema`, so a new list in the API shows up as a table with the right filters, operators, sorting and page sizes without front-end changes; the user's column layout, sort and page size are saved to their preferences.

The workspace shell is a resizable sidebar (Home, Inbox, Docs, My tasks, Daily log, Timesheets, then the spaces tree and the workspace and people pages) and a top bar with task search (Cmd/Ctrl+K), the running timer, notifications and "+ Task". Each space shows its live counts, folders (nested up to three levels), lists and docs, each with its own icon and colour, and everything can be added, renamed, moved between folders or deleted from the tree. Each project has ten task and planning views (List, Board, Table, Calendar, Timeline, Team planner, Time, Sprints, Members, Dashboard) plus Automations and Settings (appearance, statuses, custom fields, save as template). Tasks open over any page (`?task=`), as a modal or a side panel depending on the user's preference.

### Preferences

Each user's settings live on the server (`myPreferences`) and load with the session, so they follow the user to every device: theme (system, light, dark), accent palette, density, sidebar, default task view, where tasks open, date and time formats, the first day of the week, table layouts (column order, hidden columns, widths, paging, sort), saved views (named filter sets, optionally pinned) and the open tabs of the multi-tab workspace. Inputs are validated like every other form, tabs only ever point inside the app, and the row is protected by row-level security so only its owner can read or write it.

### Caching

Reads are cached in Redis (`REDIS_URL`, required in production; without it each instance caches in memory). Service methods opt in with a decorator:

```ts
@Cached({ entities: ['space'], shared: true })   // shared: same answer for every member
async list(workspaceId: string): Promise<SpaceResponse[]> { ... }
```

Keys are scoped to the workspace (and to the user unless `shared`), mutations never read the cache, and every domain event drops the tags it affects, first in the transaction and again on every instance after commit. Membership checks are cached for 60 seconds at most. Writes use `@Audited(...)` and `@Announces(...)` instead of hand-written audit and event code.

### Typed client (SDK)

The web app never writes queries inline. Operations live in `packages/sdk/operations/*.graphql`, and codegen turns them into typed documents:

```ts
import { TasksDocument } from '@taskflow/sdk';
const { tasks } = await graphql(TasksDocument, { workspaceId, listId, pageSize: 50 }); // fully typed
```

After changing a resolver or an operation, run `pnpm sdk:generate`. It exports the schema from the API, validates every operation against it, regenerates the types, and rebuilds the SDK. Commit the result; CI fails if the generated files are stale.

## Tests and checks

```sh
pnpm lint          # ESLint, including the architecture boundary rules
pnpm typecheck
pnpm test          # unit tests (API and web)
pnpm build
```

End-to-end tests run the built API against a real Postgres. The API suite calls GraphQL over HTTP and also checks row-level security directly in the database. The web suite drives Chromium with Playwright. They need a dedicated database whose name contains "test":

```sh
pnpm db:up
sh scripts/create-e2e-database.sh   # creates taskflow_test with its own roles, writes .env.e2e
pnpm build
pnpm test:e2e
```

CI (`.github/workflows/ci.yml`) runs all of the above, plus `pnpm audit`, a check that the generated SDK is current, and Terraform and Compose validation. Every action is pinned to a commit SHA.

## Security

[AGENTS.md](AGENTS.md) lists the rules every change must keep. The main mechanisms:

- **Tenant isolation in the database.** Postgres row-level security is forced on every tenant table. The API runs each GraphQL operation in a transaction scoped to one workspace, so a query that forgets its `workspace_id` filter still can't read or write another tenant's rows. The API connects as a role that owns nothing and can't bypass RLS, and it refuses to start in production otherwise.
- **Policies (IAM).** Roles get their rights from policies: ready-made *managed* policies (Full access, Workspace admin, Contributor, Read only, Sprint planner, People manager, Auditor, Hide member emails), the workspace's own *custom* policies, and an *inline* policy per role, all edited in Roles → Policies. Statements allow or deny permissions (`task.*`) and fields (`member.email`), and deny always wins. Nobody can attach, edit or remove a policy if the role would end up with more than they have themselves, and the Owner role can't be changed.
- **Space-level access.** A deny statement can be limited to some spaces (`spaces`) or to every space except some (`notSpaces`), for permissions that act inside a space. Denying `task.view` in a space hides it completely: the caller's space limits travel with the transaction, and restrictive row-level security policies hide the space and everything in it (folders, lists, tasks, comments, sprints, statuses, automations, pull request links; `doc.view` does the same for its docs). Services check the other permissions per space, so a space can be visible but read-only. Cached reads are keyed by the caller's space limits, and nobody can build or hand out a role that reaches spaces they are kept out of.
- **Field-level access.** Fields marked `@SensitiveField('member.email', ...)` resolve to null for callers whose policies don't allow them; member emails are hidden by default and visible to owners, admins and People managers. The same rules keep those fields out of filters, sorting, search and `resourceSchema`.
- **Access checks on the server.** A session guard runs on every operation. A workspace guard checks membership and the permission keys of the member's role. Custom roles can't grant permissions their creator doesn't have. Super admins are audited when they write inside someone else's workspace.
- **GraphQL limits.** Query depth, cost (which stops alias amplification) and token limits; page sizes capped at 100; no batching; CSRF prevention; introspection and "did you mean" hints off in production; generic error messages.
- **Input.** Every argument is validated on the server, and unknown fields are rejected. Markdown is sanitised on the server and rendered without raw HTML.
- **Auth.** Better Auth with secure cookies and rate limits on sign-up, sign-in and password reset. Reset links are single use, expire after 30 minutes and sign out every other session. New accounts get a confirmation email, and workspace invites only reach confirmed addresses, so nobody can sign up with a colleague's email and inherit their access. Turnstile CAPTCHA on public forms, required in production.
- **Audit.** Admin, role, HR, template, automation and integration actions go to an append-only audit log (a trigger blocks changes).

Operator tasks: `pnpm --filter @taskflow/api admin:promote <email>` makes an existing account a super admin. It needs database access, so it can't be triggered from the web.
