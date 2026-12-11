# TaskFlow landing page

The public marketing site: what TaskFlow does, the AI (MCP) integration, security, pricing on AWS
Marketplace and an FAQ. Next.js with a static export, Tailwind 4 and the same shadcn components and
design tokens as the app (`apps/web`).

## Commands

```bash
pnpm --filter @taskflow/landing dev        # http://localhost:3200
pnpm --filter @taskflow/landing build      # static site in apps/landing/out
pnpm --filter @taskflow/landing typecheck
```

## What to edit

- `src/lib/site.ts`: links, the AWS Marketplace listing URL and the price. Change them here only.
- `src/components/sections/`: one file per section of the page.
- `public/shots/`: product screenshots (WebP, about 1920 px wide).
- `src/app/globals.css`: a copy of the app's tokens from `apps/web/src/styles/globals.css`, so this
  folder builds on its own. Keep the two in step when the palette changes.

## Deploying to Netlify

Create a site from this repository and set **Base directory** to `apps/landing`. `netlify.toml`
supplies the build command, the `out` publish folder and the security headers. Any static host
works the same way: upload `out/`.
