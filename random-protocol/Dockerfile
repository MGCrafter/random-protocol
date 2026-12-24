FROM node:22-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Baked into canonical tags, hreflang and sitemap.xml at prerender time.
ARG SITE_URL=https://random-protocol.eu
ENV SITE_URL=$SITE_URL
# The Plausible site name. Empty value = no tracking snippet in the output.
ARG PLAUSIBLE_DOMAIN=random-protocol.eu
ENV PLAUSIBLE_DOMAIN=$PLAUSIBLE_DOMAIN
RUN npm run build

FROM node:22-alpine AS runtime

ENV NODE_ENV=production
ENV PORT=80

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
COPY src/liveState.js ./src/liveState.js

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/healthz || exit 1

CMD ["node", "server/index.mjs"]
