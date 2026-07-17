# API Catalog Assistant — runs directly from TypeScript via tsx (no build step).
FROM node:22-slim

WORKDIR /app

# Install dependencies first for better layer caching.
COPY package.json package-lock.json* ./
RUN npm ci

# App source and data.
COPY tsconfig.json ./
COPY src ./src
COPY data ./data
COPY public ./public

ENV PORT=3000 HOST=0.0.0.0 NODE_ENV=production
EXPOSE 3000

# tsx runs the server; --env-file-if-exists picks up a mounted .env if present.
CMD ["npm", "run", "start"]
