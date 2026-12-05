# SOSok: HQ server + PWA static files in one image.
# Build:  docker build -t sosok .
# Run:    docker run -p 8080:8080 -v sosok-data:/data sosok
FROM node:22-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
# Build the PWA if the web app has a build script (M1).
RUN pnpm --filter @sosok/web --if-present run build

FROM base AS runtime
COPY --from=build /app /app
ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    DB_PATH=/data/sosok.sqlite \
    STATIC_DIR=/app/apps/web/dist
VOLUME /data
EXPOSE 8080
CMD ["pnpm", "--filter", "@sosok/server", "start"]
