# ClipForge video worker. Build from the worker/ directory:  docker build -t clipforge-worker .
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg fontconfig fonts-montserrat fonts-inter fonts-roboto fonts-open-sans fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/* && fc-cache -f
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY tsconfig.json ./
ENV NODE_ENV=production WORKER_TMP_DIR=/tmp/clipforge
CMD ["npm", "start"]
