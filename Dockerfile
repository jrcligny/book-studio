FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages ./packages
COPY modules ./modules
COPY docs ./docs
RUN npm ci
RUN npm run build -w @book-studio/annotation
COPY deploy/docker-entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
ENV NODE_ENV=production \
    PORT=3000 \
    BOOKS_PATH=/books \
    ANNOT_CACHE=/tmp/annot-cache
EXPOSE 3000
ENTRYPOINT ["/entrypoint.sh"]
