# syntax=docker/dockerfile:1
FROM node:22.22.0-bookworm-slim AS workspace
WORKDIR /app
ENV PNPM_HOME=/opt/pnpm
ENV PATH=/opt/pnpm:$PATH
RUN npm install --global pnpm@11.29.0
COPY . .
RUN pnpm install --frozen-lockfile

FROM workspace AS studio-build
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @framepilot/studio build

FROM workspace AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN mkdir -p /app/data /app/models && chown -R node:node /app /opt/pnpm
USER node

FROM runtime AS studio
COPY --from=studio-build --chown=node:node /app/apps/studio/.next /app/apps/studio/.next
EXPOSE 3000
CMD ["pnpm","--filter","@framepilot/studio","exec","next","start","--hostname","0.0.0.0"]

FROM runtime AS worker
CMD ["node","--import","tsx","src/index.ts"]
WORKDIR /app/apps/worker
