# CampusFlow Node.js API (Express + SQLite via node:sqlite)
# Render runs this image from the repository root.
FROM node:24-alpine

WORKDIR /app

ENV NODE_ENV=production \
    PORT=4318

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server

# SQLite database + uploads live here. On Render's free plan this filesystem is
# ephemeral, so the demo database is re-seeded from server/seed.js on each boot.
RUN mkdir -p /app/data

EXPOSE 4318

CMD ["node", "server/index.js"]
