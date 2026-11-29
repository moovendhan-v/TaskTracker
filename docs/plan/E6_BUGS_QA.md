# E6 — Visual bug reporting, QA and MCP

Extends TaskFlow; reuses tasks (a bug **is** a task of type `bug`, so assignment, comments,
sprints, watchers, attachments, automations, GitHub sync and the `duplicates` relation all apply),
permissions (space-scoped), storage (private bucket, signed links, magic-byte checks, virus scan)
and the audit log. Nothing here rebuilds those.

## References and licences (checked 2026-11-26)

| Project | Licence | Use in TaskFlow |
|---|---|---|
| rrweb (rrweb-io/rrweb) | MIT | **Dependency** for session recording and replay. |
| Crikket (redpangilinan/crikket) | AGPL-3.0 | Patterns only (capture flow, extension UX). **No code copied.** |
| BugPin (aranticlabs/bugpin) | AGPL-3.0 | Patterns only (annotation, widget). **No code copied.** |
| ZenTao (easysoft/zentaopms) | ZPL-1.2 / AGPL-3.0 | Patterns only (case → suite → plan → run model). **No code copied.** |
| Jam.dev | proprietary SaaS | Product inspiration only. |

AGPL/ZPL code can't be copied into TaskFlow without putting TaskFlow under those terms, so
everything below is written from scratch.

## Checklist

### 0. Ground work
- [x] CI green again (test typecheck, generated-file lint warning, compose placeholder for MinIO)
- [x] Rate-limit Redis connects lazily (the migration CLI no longer hangs when REDIS_URL is set)
- [x] API tokens with scopes (bugs:read / bugs:write; tasks:* reserved for MCP): PKCE connect, hashed, 90-day expiry, revocable, audited

### 1. Bug reports (API)
- [x] `bug_report` (1:1 with a `bug` task): kind (bug, suggestion, enhancement, feature request),
      severity P0–P4, environment (development, UAT, staging, production), module, expected and
      actual results, manual + captured reproduction steps, page URL, browser, OS, viewport,
      QA state (new → confirmed → fixed → retest → verified / reopened / closed)
- [x] Diagnostics (`bug_capture`): console logs, JS errors, network requests (failed ones marked),
      user actions; redacted (tokens, cookies, auth headers, passwords, keys) and size-capped
- [~] Screenshots, recordings (WebM/MP4) and replay files through task attachments (WebM/MP4 accepted by magic bytes; replay files with the SDK)
- [x] Duplicate detection (similar titles in the project) and linking through `duplicates`
- [x] Retest / reopen / verify, recorded in task activity
- [x] Shareable read-only links (random, hashed, 1/7/30 days, revocable, audited); status-only tracking links for reporters
- [x] GraphQL API, permissions, activity, e2e tests (`test/e2e/bugs.e2e-spec.ts`)
- [x] Values typed into secret-looking fields are never kept, and never appear in generated steps

### 2. Bug reports (web)
- [x] Bugs view per project: filters (kind, severity, environment, QA state), duplicate badge
- [x] Bug detail panel: screenshots, recordings, steps, console, network, actions, QA actions, possible duplicates; comments / assignee / history on the task (one click)
- [x] Session replay player (rrweb 2.2.2 Replayer in its sandboxed iframe, lazy-loaded) in the bug detail and full share links
- [x] Report a bug dialog in the app (screenshot + annotation incl. pixelate, recording with optional mic, element pick, auto diagnostics, similar-report warning)
- [x] Client / QA feedback portal (`/f/<key>`): public intake per project with origin checks, CAPTCHA, honeypot, per-IP and per-project limits; reporters follow progress at `/f/track/<token>`

### 3. Capture SDK and browser extension
- [x] `packages/bug-capture`: console, errors, network (fetch/XHR, GraphQL errors), clicks/inputs → steps,
      environment detection, element picker, annotation canvas, recording (MediaRecorder), redaction
- [x] rrweb session replay in `packages/bug-capture` (rolling window, every input masked, data-private blocked); attached by the in-app reporter and the extension
- [ ] Session replay in the embeddable widget (the public intake takes 1 MB JSON; needs an upload path first)
- [x] Embeddable widget (`packages/feedback-widget`, served at `/embed/v1/feedback.js`): one `<script>` tag, shadow DOM, console/network/clicks capture, screenshot, CAPTCHA; real-browser e2e from another origin
- [x] Browser extension (Manifest V3, Chrome + Firefox) using the same capture core and an API token (`apps/extension`):
      connect, screenshot + annotate, element pick, tab recording, per-tab or always-on capture, duplicate warning; real-browser e2e;
      downloadable per browser at `/downloads/extension/latest`
- [x] Extension side panel on the page (the toolbar button or Alt+Shift+B toggles it): screenshot, select an area,
      pick the element, quote selected text, record the screen (the panel shrinks to a bar with a working Stop),
      annotate full-size, title + description + details, live diagnostics counts, settings; files without leaving the page
- [x] "Fix with AI": `bugFixContext` turns a report into a brief for an AI assistant (summary, the reporter's words fenced
      as data, steps, console errors with stacks, failed requests with bodies, recorded actions, files, what to do);
      copy it in the bug detail or right after filing from the extension; MCP/UTCP agents get it as a tool automatically

### 4. QA and test management
- [x] Test cases (steps, expected), suites, plans (sprint / release), runs with results
      (passed, failed, blocked, skipped) and history
- [x] Failed case → bug with the run's details; a passing retest verifies it, a failing one reopens it
- [x] Links to tasks (covered features), bugs, sprints and releases
- [x] QA approval / rejection of a plan (project admins; failures need a note; approved plans frozen; audited)
- [x] Coverage (features with tests, never run, flaky) and release readiness checks

### 5. MCP server
- [x] Streamable HTTP MCP endpoint (`/api/mcp`) and a UTCP 1.0 manual (`/api/utcp`), API-token auth with read / write scopes; the owner's permissions and space limits apply
- [x] Tools generated from the GraphQL API (bugs, diagnostics, tasks, comments, QA, sprints, docs, time…): new features need no MCP code;
      destructive, admin and security operations excluded
- [x] Every call audited (agent, tool, resource, arguments, before/after, outcome); task history and comments mark AI changes
