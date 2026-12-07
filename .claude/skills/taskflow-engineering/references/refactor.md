# Refactoring

A refactor changes structure, not behaviour. Keep it separate from feature work, small enough to review, and proven by tests that pass before and after.

## When to refactor

- Duplication: the same rule, constant, helper or type in two or more places (`reuse-first.md`).
- A file over ~200 lines, or one with more than one reason to change.
- Code in the wrong layer or folder, or an ESLint boundary that someone disabled.
- A port that grew into a "god" interface, or a service that talks to TypeORM directly.
- A fake that no longer matches its adapter's contract.

Don't refactor code you aren't otherwise touching in a feature PR. Note it instead, and do it in its own PR.

## Procedure

1. **Find every copy and every caller first.**
   ```bash
   rg -n "<the duplicated expression or name>" apps packages
   rg -n "from '.*<module-or-file>'" apps packages
   ```
   Write the list down; it is the scope of the PR.
2. **Make sure behaviour is pinned by tests.** If the code has no spec, add one for the current behaviour first, as its own commit.
3. **Pick the shared home** from the table in `reuse-first.md`. Put it in the lowest layer every caller can import without breaking a boundary:
   - Shared by API and web → `packages/shared-types`.
   - API-wide → `core/`.
   - One module → that module's `domain/` or `application/`.
4. **Extract once.** Keep the name and signature of the most-used copy unless it's wrong. Give it a doc comment saying what it guarantees.
5. **Move callers over in the same PR,** then delete every old copy. Don't leave an old copy "for compatibility" inside the repo. A public contract (GraphQL schema, SDK) changes only with a deprecation plan.
6. **Keep the layers:** an extraction must not make `domain/` import Nest or TypeORM, or `core/` import a feature module.
7. **Run everything:** `pnpm lint && pnpm typecheck && pnpm test`. Add `pnpm sdk:generate` if anything GraphQL-facing moved, and the e2e suites if access, RLS or data code moved.
8. **Update docs:** FOLDER_STRUCTURE.md if files moved, and the catalog and "Known duplication" list in `reuse-first.md`.
9. **PR description:** what moved where, the list of callers changed, "no behaviour change", and how that was verified.

## Example: the duplicated throttle helper

`const PER_MINUTE = (limit: number) => ({ default: { limit, ttl: 60_000 } });` is copied in 11 resolvers.

1. Find them: `rg -n "const PER_MINUTE = " apps/api/src`.
2. Create `apps/api/src/core/http/throttle.ts`:
   ```ts
   /** Throttler options: at most `limit` calls per minute for this operation (per user, falling back to IP). */
   export const PER_MINUTE = (limit: number) => ({ default: { limit, ttl: 60_000 } });
   ```
3. In each resolver, delete the local const and `import { PER_MINUTE } from '<relative>/core/http/throttle.js';`.
4. Run `pnpm lint && pnpm typecheck && pnpm test`. Behaviour is unchanged because the values are identical.
5. Remove the entry from "Known duplication" in `reuse-first.md`, and add `PER_MINUTE` to the catalog.

## Safe moves

- Rename: update every import, keep the file-name-matches-class rule, and fix FOLDER_STRUCTURE.md.
- Split a big service by use case into two services, both injected where needed. Don't create a "manager" that forwards calls.
- Split a big port by caller (ISP). The adapter can implement both ports, and the module binds both tokens to it.
- Never rewrite a merged migration. Schema changes are new migrations.
