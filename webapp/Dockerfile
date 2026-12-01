FROM node:22-alpine

WORKDIR /app

COPY package.json ./
COPY shared ./shared
COPY server ./server
COPY dist ./dist

ENV NODE_ENV=production
ENV PORT=8787

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/api/v1/health || exit 1

CMD ["node", "server/index.mjs"]
