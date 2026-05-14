# Multi-stage Dockerfile for opencode HA server deployment.
# Build from the repository root:
#   docker build -f packages/opencode/deploy/Dockerfile -t opencode:latest .
#
# Copy .dockerignore from packages/opencode/deploy/.dockerignore to the repo
# root before building, or use BuildKit:
#   DOCKER_BUILDKIT=1 docker build -f packages/opencode/deploy/Dockerfile -t opencode:latest .
#
# Target image size: <150MB

# Stage 1: Install production dependencies
FROM oven/bun:1-alpine AS deps

WORKDIR /app

# Copy workspace root files for dependency resolution
COPY package.json bun.lock bunfig.toml ./
COPY patches/ patches/

# Copy all required workspace package.json files
COPY packages/opencode/package.json packages/opencode/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/script/package.json packages/script/package.json
COPY packages/sdk/js/package.json packages/sdk/js/package.json
COPY packages/plugin/package.json packages/plugin/package.json

# Install production dependencies only (ignore scripts to skip native module
# postinstall hooks like fix-node-pty that aren't needed for server mode)
RUN bun install --frozen-lockfile --production --ignore-scripts

# Stage 2: Prepare source
FROM oven/bun:1-alpine AS builder

WORKDIR /app

# Copy installed node_modules from deps stage
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/opencode/node_modules ./packages/opencode/node_modules

# Copy workspace source files
COPY package.json bun.lock bunfig.toml tsconfig.json ./
COPY packages/opencode/ packages/opencode/
COPY packages/core/ packages/core/
COPY packages/script/ packages/script/
COPY packages/sdk/js/ packages/sdk/js/
COPY packages/plugin/ packages/plugin/

# Remove test files and dev artifacts to reduce final image size
RUN find /app/packages -name "*.test.ts" -delete && \
    find /app/packages -name "*.spec.ts" -delete && \
    find /app/packages -type d -name "__tests__" -exec rm -rf {} + 2>/dev/null; \
    rm -rf /app/packages/opencode/dist /app/packages/opencode/deploy

# Stage 3: Distroless runtime
FROM oven/bun:1-distroless

WORKDIR /app

# Copy prepared application from builder
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/bunfig.toml ./bunfig.toml
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/opencode ./packages/opencode
COPY --from=builder /app/packages/core ./packages/core
COPY --from=builder /app/packages/script ./packages/script
COPY --from=builder /app/packages/sdk/js ./packages/sdk/js
COPY --from=builder /app/packages/plugin ./packages/plugin

ENV NODE_ENV=production
ENV BUN_RUNTIME_TRANSPILER_CACHE_PATH=0

EXPOSE 3000

ENTRYPOINT ["bun", "run", "--conditions=browser", "packages/opencode/src/index.ts"]
CMD ["serve", "--port", "3000", "--hostname", "0.0.0.0"]
