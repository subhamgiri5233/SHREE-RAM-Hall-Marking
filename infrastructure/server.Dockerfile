FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm install --ignore-scripts

COPY shared ./shared
COPY server ./server

RUN npm run build --workspace=shared && npm run build --workspace=server

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

# Chromium deps for Puppeteer PDF generation
RUN apk add --no-cache chromium nss freetype harfbuzz ca-certificates ttf-freefont
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/shared/package.json ./shared/
COPY --from=builder /app/shared/dist ./shared/dist
COPY --from=builder /app/server/package.json ./server/
COPY --from=builder /app/server/dist ./server/dist

RUN mkdir -p /app/server/uploads && chown -R node:node /app
USER node

EXPOSE 4000
CMD ["node", "server/dist/server.js"]
