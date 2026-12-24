FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && rm -rf .next/cache && npm prune --omit=dev

# The web server hands out scripts, styles and fonts itself, already compressed, so that a whole college opening a test does not keep the app busy.
FROM caddy:2-alpine AS web
COPY --from=build /app/.next/static /srv/_next/static
RUN find /srv -type f \( -name '*.js' -o -name '*.css' \) -exec gzip -9 -k {} +
COPY deploy/Caddyfile /etc/caddy/Caddyfile

FROM node:22-alpine AS app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build /app ./
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "-p", "3000"]
