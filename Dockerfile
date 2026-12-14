# CampusFlow Node.js API (Express + SQLite via node:sqlite)
# Render runs this image from the repository root.
FROM node:24-alpine

WORKDIR /app

ENV NODE_ENV=production \
    PORT=4318

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server

# Records live in PostgreSQL (DATABASE_URL). This folder only holds uploaded
# files; on hosts with an ephemeral disk they are also mirrored to Supabase
# Storage by server/durable.js.
RUN mkdir -p /app/data/uploads

EXPOSE 4318

CMD ["node", "server/main.js"]
