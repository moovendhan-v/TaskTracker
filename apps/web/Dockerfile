# syntax=docker/dockerfile:1.7
# Build context: repository root (the web app depends on workspace packages).

FROM node:22.22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/sdk/package.json packages/sdk/
COPY packages/bug-capture/package.json packages/bug-capture/
COPY packages/feedback-widget/package.json packages/feedback-widget/
COPY apps/extension/package.json apps/extension/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @taskflow/web...
COPY packages/shared-types packages/shared-types
COPY packages/sdk packages/sdk
COPY packages/bug-capture packages/bug-capture
COPY packages/feedback-widget packages/feedback-widget
COPY apps/extension apps/extension
COPY apps/web apps/web
ARG VITE_TURNSTILE_SITE_KEY=""
ENV VITE_TURNSTILE_SITE_KEY=$VITE_TURNSTILE_SITE_KEY
RUN pnpm --filter @taskflow/shared-types build \
 && pnpm --filter @taskflow/sdk build \
 && pnpm --filter @taskflow/bug-capture build \
 && pnpm --filter @taskflow/feedback-widget build \
 && pnpm --filter @taskflow/extension build \
 && pnpm --filter @taskflow/web build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
# Rendered at start-up (envsubst) into /tmp itself: the read-only container mounts an empty tmpfs
# there, so a subdirectory would not exist and the entrypoint would skip rendering.
COPY apps/web/security-headers.conf.template apps/web/md2magic.conf.template /etc/nginx/templates/
ENV NGINX_ENVSUBST_OUTPUT_DIR=/tmp \
    LIVEKIT_CONNECT_SRC= \
    MD2MAGIC_SITES="https://md2magic.cybertechmind.com https://md2arch.cybertechmind.com https://md2slides.cybertechmind.com https://md2db.cybertechmind.com https://md2api.cybertechmind.com"
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
