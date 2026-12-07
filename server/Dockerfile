FROM node:24-alpine

RUN corepack enable && corepack prepare pnpm@11.23.0 --activate

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod
COPY . .

RUN mkdir -p /app/data /app/storage /app/data/backups && chown -R node:node /app
USER node
EXPOSE 5050

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5050/api/v1/health || exit 1

CMD ["node", "src/server.js"]
