# Upstream Touchpoints

This document lists every upstream file modified for HA integration. All changes are delimited with `// [HA-START]` and `// [HA-END]` comments for easy identification and re-application after upstream merges.

## Modified Files

### 1. `src/server/server.ts`

**Nature of change:** Import of `HaServerSetup` and wrapping the default HTTP fetch handler with HA middleware (correlation ID, rate limiting, inflight tracking, health routes).

**Sections modified:**

| Location | Lines (approx) | Description |
|----------|---------------|-------------|
| Import block | ~14–16 | Added `import { HaServerSetup } from "../ha/server/setup"` |
| `Default()` export | ~56–65 | Replaced direct `defaultHttpApi` return with conditional HA middleware wrapping via `HaServerSetup.wrapFetch` |
| `listen()` function body | ~139–142 | Added `await HaServerSetup.init()` call after server starts listening |

**Total lines added:** ~18 lines across 3 sections

---

### 2. `src/server/routes/instance/httpapi/server.ts`

**Nature of change:** Import of `haHealthRoutes` and inclusion in the Effect route layer so `/health` and `/ready` endpoints are served alongside existing routes.

**Sections modified:**

| Location | Lines (approx) | Description |
|----------|---------------|-------------|
| Import block | ~4–6 | Added `import { haHealthRoutes } from "@/ha/server/ha-routes"` |
| `createRoutes()` function | ~183–185 | Added `haHealthRoutes` to the `Layer.mergeAll(...)` call |

**Total lines added:** ~4 lines across 2 sections

---

### 3. `packages/opencode/package.json`

**Nature of change:** Added `ioredis` and `mysql2` as direct dependencies for Redis transport/lock and MySQL storage/lock backends.

**Lines modified:**

| Entry | Version | Purpose |
|-------|---------|---------|
| `"ioredis"` | `5.10.1` | Redis Pub/Sub transport and Redis lock backend |
| `"mysql2"` | `3.14.1` | MySQL storage adapter and MySQL lock backend |

**Note:** These dependencies are dynamically imported at runtime only when their respective backends are configured via environment variables. They do not affect the default single-machine experience.

---

### 4. `src/storage/storage.ts`

**Nature of change:** Replaced the inline `defaultLayer` export with a conditional HA storage layer that routes to either the original file-based layer or a MySQL-backed layer depending on configuration.

**Sections modified:**

| Location | Lines (approx) | Description |
|----------|---------------|-------------|
| After module body | ~236–240 | Added `import { HaStorageLayer } from "../ha/storage/effect-layer"` and replaced `defaultLayer` with `HaStorageLayer.resolve()` |

**Total lines added:** ~5 lines in 1 section

---

### 5. `src/sync/index.ts`

**Nature of change:** Import of `HaSyncLock` and wrapping the `Database.transaction()` call in `run()` with a distributed lock on the aggregate ID, providing cross-node coordination before transaction execution.

**Sections modified:**

| Location | Lines (approx) | Description |
|----------|---------------|-------------|
| Import block | ~11 | Added `import { HaSyncLock } from "../ha/sync/lock-wrapper"` |
| `run()` method body | ~133–147 | Wrapped `Database.transaction()` in `HaSyncLock.withLock(agg, () => { ... })` via `Effect.promise()` |

**Total lines added:** ~15 lines across 2 sections

---

### 6. `src/session/llm.ts`

**Nature of change:** Import of `HaProviderWrapper` and wrapping the resolved language model with per-provider circuit breaking before passing it to `streamText()`.

**Sections modified:**

| Location | Lines (approx) | Description |
|----------|---------------|-------------|
| Import block | ~30–32 | Added `import { HaProviderWrapper } from "@/ha/provider/provider-wrapper"` |
| `run()` function body (after language model resolution) | ~97–99 | Added `const wrappedLanguage = HaProviderWrapper.wrap(input.model.providerID, language)` |

**Total lines added:** ~5 lines across 2 sections

---

## How to Find HA Changes

All inline modifications in TypeScript files are wrapped with comment markers:

```typescript
// [HA-START]
// ... HA-specific code ...
// [HA-END]
```

To locate all touchpoints in the codebase:

```bash
grep -rn "\[HA-START\]" packages/opencode/src/ --include="*.ts"
# Expected: 4 files, 8 marker pairs
```

Note: `src/sync/index.ts` does not use `[HA-START]`/`[HA-END]` markers — search for `HaSyncLock` to locate its touchpoints.

---

## Re-application Instructions After Upstream Merge

### General Process

1. **Pull upstream changes** into your branch and resolve any merge conflicts in the files listed above.
2. **Search for missing markers** — run the grep command above. If any `[HA-START]`/`[HA-END]` blocks were lost during the merge, re-apply them.
3. **Verify each touchpoint** using the instructions below.

### Per-File Instructions

#### `src/server/server.ts`

1. Add the import at the top of the file (after existing imports):
   ```typescript
   // [HA-START]
   import { HaServerSetup } from "../ha/server/setup"
   // [HA-END]
   ```

2. Replace the `Default` export (or add it if removed). The function should wrap `defaultHttpApi` with HA middleware when `HaServerSetup.current()` returns a context:
   ```typescript
   // [HA-START]
   export const Default = () => {
     const ctx = HaServerSetup.current()
     if (!ctx) return defaultHttpApi
     const app: ServerApp = {
       fetch: HaServerSetup.wrapFetch(defaultHttpApi.app.fetch, ctx),
       request: (input, init) => app.fetch(input instanceof Request ? input : new Request(new URL(input, "http://localhost"), init)),
     }
     return { app }
   }
   // [HA-END]
   ```

3. Inside the `listen()` function, after the server is bound and mDNS is published, add the HA init call:
   ```typescript
   // [HA-START]
   await HaServerSetup.init().catch((err) =>
     log.warn("HA server setup skipped", { error: String(err) }),
   )
   // [HA-END]
   ```

#### `src/server/routes/instance/httpapi/server.ts`

1. Add the import near the top (after the Effect/httpapi imports):
   ```typescript
   // [HA-START]
   import { haHealthRoutes } from "@/ha/server/ha-routes"
   // [HA-END]
   ```

2. In the `createRoutes()` function, add `haHealthRoutes` to the `Layer.mergeAll(...)` call:
   ```typescript
   // [HA-START]
   return Layer.mergeAll(rootApiRoutes, eventApiRoutes, instanceRoutes, docRoute, haHealthRoutes, uiRoute).pipe(
   // [HA-END]
   ```
   Note: `haHealthRoutes` must appear before `uiRoute` (which is a catch-all `/*` route).

#### `packages/opencode/package.json`

1. Ensure these entries exist in the `dependencies` object (version may be bumped):
   ```json
   "ioredis": "5.10.1",
   "mysql2": "3.14.1",
   ```

2. Run `bun install` after adding/updating these entries.

#### `src/storage/storage.ts`

1. At the end of the file (after the `layer` export and before `export * as Storage`), add the HA storage layer:
   ```typescript
   // [HA-START]
   import { HaStorageLayer } from "../ha/storage/effect-layer"

   export const defaultLayer = HaStorageLayer.resolve()
   // [HA-END]
   ```

2. Remove any existing inline `export const defaultLayer = layer` if present — the HA layer conditionally delegates to the original `layer` when `OPENCODE_STORAGE_ADAPTER=file` (default).

#### `src/sync/index.ts`

1. Add the import near the top (after existing imports):
   ```typescript
   import { HaSyncLock } from "../ha/sync/lock-wrapper"
   ```

2. In the `run()` method, wrap the `Database.transaction()` call with `HaSyncLock.withLock`:
   ```typescript
   // HA distributed lock: acquire write lock on aggregate before transaction.
   // For memory backend this is redundant with SQLite IMMEDIATE but harmless.
   yield* Effect.promise(() =>
     HaSyncLock.withLock(agg, () => {
       Database.transaction(
         (tx) => {
           // ... existing transaction body ...
         },
         {
           behavior: "immediate",
         },
       )
     }),
   )
   ```

   Note: The `HaSyncLock` import is not wrapped in `[HA-START]`/`[HA-END]` markers because it is a single-line import integrated into the existing import block. The lock wrapping in the function body uses the comment markers for identification.

#### `src/session/llm.ts`

1. Add the import (wrapped with markers):
   ```typescript
   // [HA-START]
   import { HaProviderWrapper } from "@/ha/provider/provider-wrapper"
   // [HA-END]
   ```

2. After the `provider.getLanguage(input.model)` resolution in the `run()` function, add the wrapper:
   ```typescript
   // [HA-START]
   const wrappedLanguage = HaProviderWrapper.wrap(input.model.providerID, language)
   // [HA-END]
   ```

3. Ensure `wrappedLanguage` is used in place of `language` in the `wrapLanguageModel({ model: wrappedLanguage, ... })` call further down.

---

## Validation Checklist

After re-applying changes:

- [ ] `grep -rn "\[HA-START\]" packages/opencode/src/` shows 4 files, 8 marker pairs
- [ ] `grep -rn "HaSyncLock" packages/opencode/src/sync/` shows the lock integration
- [ ] `bun typecheck` passes from `packages/opencode`
- [ ] Server starts without HA env vars (default memory/file backends)
- [ ] `/health` endpoint returns 200 with nodeId and region
- [ ] `/ready` endpoint returns 200 when no HA transport is configured
- [ ] Storage reads/writes work with default file adapter (no MySQL)
- [ ] SyncEvent.run() executes transactions successfully with memory lock backend
- [ ] LLM provider calls pass through when circuit breaker is disabled
