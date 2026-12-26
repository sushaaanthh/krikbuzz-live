FROM node:22-bookworm-slim

WORKDIR /app

# Prisma's native engine needs OpenSSL available in the runtime image.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run db:generate
RUN npm run build

ENV NODE_ENV=production
EXPOSE 4000
CMD ["sh", "-c", "npm run db:migrate:deploy && npm run db:seed && npm run start:api"]
