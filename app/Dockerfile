# ---- build ----
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- runtime ----
FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
# Checks and shortens learners' recordings before speech recognition (src/lib/server/speech/audio.ts).
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/build ./build
COPY --from=build /app/drizzle ./drizzle
COPY scripts ./scripts
# the content importer loads these as they are (scripts/content-schema.mjs); src/lib/server/content/production-image.test.ts keeps this list complete
COPY src/lib/engine ./src/lib/engine
COPY content ./content
# the content importer checks audio against the manifest, not the files
COPY audio-manifest.json image-manifest.json ./
# word times for read-along highlighting (src/lib/server/stories/timings.ts)
COPY audio-timings ./audio-timings
COPY static ./static
COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh
EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
