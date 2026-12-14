# syntax=docker/dockerfile:1
# Multi-stage build. Context = repo root (docker-compose.platform.yml build.context: .)
# vì Route Handler proxy (src/app/api/[...path]/route.ts) không cần biết gì về backend
# lúc build — chỉ COPY riêng frontend/, không lôi theo backend/.
#
# Monaco (Task 18): public/monaco/ là build artifact sinh từ node_modules/monaco-editor
# qua scripts/copy-monaco-assets.mjs, gitignored — KHÔNG có sẵn trong build context git.
# `npm ci` kích hoạt hook "postinstall" -> sinh public/monaco/vs ngay ở stage deps; stage
# build chạy lại (`npm run build` -> hook "prebuild") mang tính idempotent/defensive. Stage
# run PHẢI copy public/ sau khi build (không phải từ deps) để không thiếu asset (xem
# task-18-report.md mục "What a future frontend/Dockerfile must copy").
#
# frontend/public/ (git-tracked — hiện chỉ .gitkeep, nhưng bất kỳ static asset thật nào
# sau này: favicon.ico, robots.txt, manifest.json...) PHẢI được COPY từ build context vào
# TRƯỚC "npm ci" — nếu không, public/ trong image chỉ có mỗi public/monaco/ do script sinh
# ra, và mọi file tracked khác trong public/ biến mất khỏi image một cách âm thầm dù build
# vẫn xanh (đúng lỗi mà symlink Monaco task này tồn tại để tránh — review Task 12,
# Important 3). copy-monaco-assets.mjs chỉ rm+tạo lại public/monaco/, không đụng phần còn
# lại của public/, nên COPY trước là an toàn.

FROM node:24.21.0-alpine3.24 AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
# The browser is installed/managed by the E2E runner, not shipped in the
# production web image. Avoid a large network download during npm ci.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
# scripts/ phải có mặt TRƯỚC npm ci vì postinstall gọi "node scripts/copy-monaco-assets.mjs"
COPY frontend/package.json frontend/package-lock.json ./
COPY frontend/scripts ./scripts
COPY frontend/public ./public
RUN npm config set fetch-retries 5 \
    && npm config set fetch-retry-mintimeout 20000 \
    && npm config set fetch-retry-maxtimeout 120000 \
    && npm ci

FROM node:24.21.0-alpine3.24 AS build
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/public ./public
COPY frontend/package.json frontend/package-lock.json ./
COPY frontend/next.config.mjs frontend/tsconfig.json frontend/postcss.config.mjs \
     frontend/tailwind.config.ts frontend/eslint.config.mjs frontend/next-env.d.ts ./
COPY frontend/scripts ./scripts
COPY frontend/src ./src
COPY frontend/tests ./tests
COPY frontend/vitest.config.ts ./vitest.config.ts
ENV NODE_OPTIONS="--max-old-space-size=2048"
RUN npm run check && npm run build

FROM node:24.21.0-alpine3.24 AS run
WORKDIR /app
ENV NODE_ENV=production
# Non-root runtime (Architecture §11) — platform-web không có bind mount nào (khác
# platform-api), nên không cần bước chown-rồi-drop bằng gosu: --chown lúc COPY là đủ.
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs
COPY --from=build --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=build --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=build --chown=nextjs:nodejs /app/.next ./.next
# public/ ở stage build (KHÔNG phải deps) — đã qua "npm run build" -> prebuild hook chạy
# lại copy-monaco-assets.mjs lần cuối, đảm bảo public/monaco/ khớp với bundle .next vừa build.
COPY --from=build --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000
CMD ["npm", "run", "start"]
