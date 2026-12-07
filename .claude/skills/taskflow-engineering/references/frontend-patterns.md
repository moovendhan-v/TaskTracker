# Frontend patterns: React, TanStack Query, shared SDK

The web app mirrors the API: one folder per feature, and dependencies point one way. Layout and file names are in FOLDER_STRUCTURE.md §3.

## Data flow (dependency inversion on the web)

```
resolver types → packages/sdk/schema.graphql → operations/*.graphql → generated/graphql.ts (typed documents)
                                                                              ↓
modules/<f>/api/<f>.api.ts  (only place that imports @taskflow/sdk documents; unwraps the field)
        ↓
modules/<f>/hooks/use-*.ts  (TanStack Query: useQuery / useMutation, keys from lib/query-keys.ts)
        ↓
modules/<f>/pages/*.page.tsx  (containers: call hooks, handle loading/error/empty, pass props)
        ↓
modules/<f>/components/*.tsx  (presentational: props in, callbacks out)
```

ESLint enforces it:
- Only `modules/*/api/**` may import `@taskflow/sdk`.
- `components/*` and `lib/*` may not import `modules/*` or `core/api`.
- A module may import another module only through its `index.ts`.

## Shared SDK rules

- Add operations to `packages/sdk/operations/<feature>.graphql`, using the type's fragment from `fragments.graphql`. Select what the screen needs through the fragment, not ad hoc fields per query.
- Run `pnpm sdk:generate` and commit the output. Use the generated types (`WidgetFieldsFragment`, `CreateWidgetMutationVariables`) or the shared-types contract. Never write a hand-made duplicate interface.
- Error codes come through `GraphQLRequestError`. Show them with `getErrorMessage(error)` from `lib/errors.ts`, never `error.message` raw.

## Server state vs UI state

- Server data lives only in TanStack Query. Don't copy it into Zustand or `useState` (except a local draft, via `useResettableState`).
- Zustand stores (`store/*.store.ts`) hold UI state only: view mode, open panel, filters, selection.
- Query keys come from the single factory `lib/query-keys.ts`, scoped by workspace: `['workspaces', workspaceId, '<feature>', ...]`. Add a `<feature>Root(workspaceId)` key so realtime and mutations can invalidate everything at once.
- Mutations invalidate or update the affected keys `onSuccess`, and toast errors. Use optimistic updates only where the UX needs them, and roll back on error.
- Realtime: map the entity type to its keys in `core/realtime/invalidations.ts`. Don't open feature-specific sockets.

## Forms

- `useServerForm('<entity>.<action>')` gives react-hook-form with the API's own rules (`@FormSchema`), input hints (`required`, `maxLength`) and `applyServerErrors(error)` for per-field server errors.
- Don't duplicate validation rules in the component or in a zod schema. If the rule is missing, add it on the server input type and it reaches the form.
- Public forms (sign-up, reset, contact) include the Turnstile widget (`core/auth/turnstile-widget.tsx`), and the server verifies the token.
- Use `components/ui/form-field.tsx` for label, control and error wired for screen readers.

## Components

- Build from what exists: `components/ui` (shadcn primitives), `components/common` (dialogs, states, icons, pickers), `components/kit` (data table, modal, option picker, section, charts, stat cards, toasts). Check them before writing a new one (`reuse-first.md`).
- Props: only what the component renders (ISP). Pass `task` and `onOpen`, not the whole query result plus setters.
- Every data view handles loading (`Skeleton` / `FullPageSpinner`), error (`ErrorState`) and empty (`EmptyState`).
- Permission-aware UI uses `<Can>` / `usePermissions` from `modules/workspaces`. It only hides things; the API enforces.
- No `dangerouslySetInnerHTML` with user content. Render text as text. Markdown goes through the existing preview component, which sanitizes.
- Links to user-supplied URLs: allow only `http(s)`, and add `rel="noopener noreferrer"`.
- Styling: Tailwind with the design tokens in `styles/globals.css`, combined with `cn()`. No hard-coded colours outside tokens.

## Routing

- Routes live in `app/routes.tsx` (typed TanStack Router), with pages exported from each module's `index.ts`. Session guards sit on the route tree, not inside pages.

## Tests

- Pure helpers in `lib/` (module or shared) get `*.spec.ts` with Vitest.
- User journeys go in `apps/web/e2e/*.spec.ts` (Playwright) against the real API and a test database.
