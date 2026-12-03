# CampusFlow Node.js API (Express + SQLite via node:sqlite)
# Render runs this image from the repository root.
FROM node:24-alpine

WORKDIR /app

ENV NODE_ENV=production \
    PORT=4318

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server

# SQLite database + uploads live here. Render's free plan has no persistent
# disk, so server/durable.js restores this file from Supabase Storage before the
# API opens it and re-uploads a checkpoint after every write.
RUN mkdir -p /app/data/uploads /app/data/snapshots

EXPOSE 4318

CMD ["node", "server/main.js"]
