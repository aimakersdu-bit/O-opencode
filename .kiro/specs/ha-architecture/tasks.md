# Implementation Plan: HA Architecture

## Overview

Transform opencode from a single-machine tool into a horizontally scalable stateless service. Implementation follows a phased approach: infrastructure defaults first (memory/file backends), then external backends (Redis/MySQL), then server enhancements, then deployment manifests. All new code lives in `src/ha/` with minimal upstream touchpoints. Uses TypeScript with Bun runtime, Effect framework patterns, and fast-check for property-based testing.

## Tasks

- [x] 1. Phase 1 — Infrastructure foundations (memory/file defaults)
  - [x] 1.1 Fix Node Identity region handling
    - Update `src/node/identity.ts` to trim whitespace and truncate to 128 characters per design spec
    - Current implementation uses raw `process.env.OPENCODE_REGION ?? "default"` without trim/truncate
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_

  - [ ]* 1.2 Write property tests for Node Identity (Properties 1, 2)
    - **Property 1: Node identity stability and uniqueness** — verify same UUID returned across N calls within a process
    - **Property 2: Region label trimming and truncation** — verify trim + slice(0,128) for any non-empty string
    - Create `src/ha/__tests__/node-identity.property.test.ts`
    - **Validates: Requirements 1.1, 1.2, 1.5**

  - [x] 1.3 Implement HA Configuration module
    - Create `src/ha/config.ts` with `HaConfig` namespace
    - Parse all OPENCODE_* environment variables with validation
    - Implement `load()` (throws on invalid required combos) and `get()` (cached)
    - Expose frozen read-only config object
    - Validate dependency rules (redis transport → OPENCODE_REDIS_URL, etc.)
    - Fall back to defaults for invalid enum/numeric values with warning log
    - _Requirements: 20.1, 20.2, 20.3, 20.4, 20.5, 16.5_

  - [ ]* 1.4 Write property tests for HA Config (Properties 21, 22)
    - **Property 21: HA config environment variable parsing** — valid combos reflect exact values, invalid falls back to defaults
    - **Property 22: HA config dependency validation** — missing companion URLs throw with variable name
    - Create `src/ha/__tests__/config.property.test.ts`
    - **Validates: Requirements 20.1, 20.2, 20.3, 20.4**

  - [x] 1.5 Implement Memory Transport
    - Create `src/ha/bus/transports/memory.ts` with `MemoryTransport` namespace
    - Synchronous local delivery to subscribers, `isConnected()` always true
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.8_

  - [x] 1.6 Implement Transport Factory
    - Create `src/ha/bus/transport-factory.ts` with `TransportFactory` namespace
    - Read `config.bus.transport` and instantiate memory or redis (redis deferred to Phase 2)
    - Throw on invalid transport value
    - _Requirements: 2.5, 2.6, 2.7_

  - [ ]* 1.7 Write property tests for Bus Transport (Properties 3, 4)
    - **Property 3: Invalid transport value rejection** — any string not "memory"/"redis" throws with the invalid value
    - **Property 4: Memory transport local delivery** — all subscribed handlers invoked, unsubscribed handlers not invoked
    - Create `src/ha/__tests__/bus-transport.property.test.ts`
    - **Validates: Requirements 2.7, 2.8**

  - [x] 1.8 Implement Bus Bridge (local bus ↔ transport)
    - Create `src/ha/bus/bridge.ts` with `BusBridge` namespace
    - Subscribe to `GlobalBus` events → forward to transport
    - Receive remote events from transport → inject into `GlobalBus`
    - Implement FIFO deduplication set (max 1000 entries)
    - Self-filtering by nodeId
    - Skip transport when disconnected, still deliver locally
    - _Requirements: 2.9, 2.10, 2.11, 2.12, 2.13_

  - [ ]* 1.9 Write property tests for Bus Bridge (Properties 5, 6, 7, 8, 9)
    - **Property 5: Bus-to-transport forwarding** — events forwarded with same type/properties when connected
    - **Property 6: Remote event injection** — remote events delivered to local subscribers
    - **Property 7: Self-event filtering** — events with local nodeId not delivered
    - **Property 8: Deduplication set bounded size and duplicate rejection** — set ≤ 1000, duplicates discarded
    - **Property 9: Disconnected transport bypass** — transport.publish not called when disconnected
    - Create `src/ha/__tests__/bus-bridge.property.test.ts`
    - **Validates: Requirements 2.9, 2.10, 2.11, 2.12, 2.13**

  - [x] 1.10 Implement Lock Backend interface and Memory Lock Backend
    - Create `src/ha/lock/backend.ts` with `LockBackend` namespace (interface + LockHandle)
    - Create `src/ha/lock/backends/memory.ts` with `MemoryLockBackend` namespace
    - Implement read/write lock with TTL auto-release and renew
    - Support `Symbol.dispose` for `using` syntax
    - Writer priority over readers
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.10, 4.11_

  - [ ]* 1.11 Write property tests for Lock Backend (Properties 10, 11)
    - **Property 10: Lock TTL auto-release** — after TTL elapses without renewal, lock is released
    - **Property 11: Read-write lock mutual exclusion** — write lock blocks all, read locks allow concurrent reads but block writes
    - Create `src/ha/__tests__/lock-backend.property.test.ts`
    - **Validates: Requirements 4.3, 4.10, 4.11**

  - [x] 1.12 Implement Lock Factory
    - Create `src/ha/lock/factory.ts` with `LockFactory` namespace
    - Select memory/redis/mysql based on config, throw on invalid
    - _Requirements: 4.6, 4.7, 4.8, 4.9_

  - [x] 1.13 Implement Storage Adapter interface and File Storage Adapter
    - Create `src/ha/storage/adapter.ts` with `StorageAdapter` namespace (interface + ConcurrencyConflictError)
    - Create `src/ha/storage/adapters/file.ts` with `FileStorageAdapter` namespace
    - Key array → file path with `.json` extension
    - Optimistic concurrency via version field
    - Maintain backward-compatible file paths and JSON schema
    - _Requirements: 7.1, 7.2, 7.5, 7.6, 7.7, 7.8, 7.9, 16.4_

  - [ ]* 1.14 Write property tests for Storage Adapter (Properties 12, 13, 14, 15, 23)
    - **Property 12: Storage write-read round trip** — write V then read returns deeply equal V with correct version
    - **Property 13: Storage version conflict detection** — mismatched expectedVersion raises ConcurrencyConflictError
    - **Property 14: Storage missing key returns undefined** — never-written key returns undefined
    - **Property 15: Storage list prefix filtering** — list(P) returns exactly keys matching prefix
    - **Property 23: File storage backward compatibility** — file paths match `{baseDir}/{key[0]}/.../{key[n]}.json`
    - Create `src/ha/__tests__/storage-adapter.property.test.ts`
    - **Validates: Requirements 7.2, 7.5, 7.6, 7.7, 7.8, 7.9, 16.4**

  - [x] 1.15 Implement Storage Factory
    - Create `src/ha/storage/factory.ts` with `StorageFactory` namespace
    - Select file/mysql based on config
    - _Requirements: 7.3, 7.4_

- [x] 2. Checkpoint — Phase 1 complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 3. Phase 2 — External backends (Redis + MySQL)
  - [x] 3.1 Implement Redis Transport
    - Create `src/ha/bus/transports/redis.ts` with `RedisTransport` namespace
    - Dynamic `import("ioredis")` — only loaded when redis transport configured
    - Two separate Redis connections (pub + sub)
    - Channel: `opencode:bus:{region}`
    - Self-filtering by nodeId, deduplication set (1000 entries)
    - Exponential backoff reconnection (500ms → 30s, max 10 attempts)
    - Auto re-subscribe on reconnection
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10_

  - [x] 3.2 Implement Redis Lock Backend
    - Create `src/ha/lock/backends/redis.ts` with `RedisLockBackend` namespace
    - Dynamic `import("ioredis")`
    - `SET key token NX PX ttlMs` for acquisition (16 random bytes, hex token)
    - Lua scripts for release (verify token → DEL) and renew (verify token → PEXPIRE)
    - Retry: 50 attempts, 50-250ms random jitter
    - Read locks with `:read:{token}` suffix + counter key
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7_

  - [x] 3.3 Implement MySQL Lock Backend
    - Create `src/ha/lock/backends/mysql.ts` with `MysqlLockBackend` namespace
    - Dynamic `import("mysql2/promise")`
    - `GET_LOCK(key, timeout)` / `RELEASE_LOCK(key)`
    - SHA-256 hash keys > 64 chars
    - `renew()` is no-op returning true (MySQL locks don't expire while connection lives)
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_

  - [x] 3.4 Implement MySQL Storage Adapter
    - Create `src/ha/storage/adapters/mysql.ts` with `MysqlStorageAdapter` namespace
    - Dynamic `import("mysql2/promise")`
    - Table: `opencode_kv` (VARCHAR(512) PK, JSON value, INT version, BIGINT timestamps)
    - Auto-create table on init
    - Optimistic concurrency: `WHERE version = expectedVersion`
    - `SELECT ... FOR UPDATE` for `update()` operations
    - Connection pooling: min 2, max 10, waitForConnections
    - Read replica routing when configured
    - Connection timeout: 10 seconds
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9_

  - [ ]* 3.5 Write integration tests for Redis Transport
    - Test connection, pub/sub delivery, reconnection, channel naming
    - Create `src/ha/__tests__/redis-transport.integration.test.ts`
    - Skip in CI without Redis infrastructure
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_

  - [ ]* 3.6 Write integration tests for MySQL Storage and Lock
    - Test connection pooling, transactions, read replicas, GET_LOCK/RELEASE_LOCK
    - Create `src/ha/__tests__/mysql-storage.integration.test.ts`
    - Create `src/ha/__tests__/mysql-lock.integration.test.ts`
    - Skip in CI without MySQL infrastructure
    - _Requirements: 8.1, 8.4, 8.5, 8.7, 6.1, 6.2, 6.4, 6.5_

- [x] 4. Checkpoint — Phase 2 complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 5. Phase 3 — Server enhancements
  - [x] 5.1 Implement Circuit Breaker
    - Create `src/ha/circuit-breaker/circuit-breaker.ts` with `CircuitBreaker` namespace
    - Three states: closed → open → half-open
    - Sliding window failure counting
    - Per-provider instance registry (Map by providerId)
    - Half-open: single probe, others rejected
    - State transitions emit events via GlobalBus
    - Passthrough when disabled
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11_

  - [ ]* 5.2 Write property tests for Circuit Breaker (Properties 16, 17)
    - **Property 16: Circuit breaker state machine correctness** — closed/open/half-open transitions follow rules
    - **Property 17: Circuit breaker per-provider isolation** — failures on one provider don't affect another
    - Create `src/ha/__tests__/circuit-breaker.property.test.ts`
    - **Validates: Requirements 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9**

  - [x] 5.3 Implement Rate Limiter middleware
    - Create `src/ha/server/middleware/rate-limit.ts` with `RateLimiter` namespace
    - Sliding window algorithm per client IP
    - Returns null if allowed, Response(429) with Retry-After if exceeded
    - In-memory Map of IP → timestamp array (cleaned on access)
    - No-op when disabled
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_

  - [ ]* 5.4 Write property tests for Rate Limiter (Property 18)
    - **Property 18: Rate limiter sliding window enforcement** — exactly RPM requests allowed, remainder get 429 with valid Retry-After
    - Create `src/ha/__tests__/rate-limiter.property.test.ts`
    - **Validates: Requirements 12.1, 12.2, 12.3**

  - [x] 5.5 Implement Inflight Tracker middleware
    - Create `src/ha/server/middleware/inflight.ts` with `InflightTracker` namespace
    - Atomic counter, increment returns false when draining
    - `drain()` returns Promise resolving when count reaches 0
    - Counter never below 0
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6_

  - [ ]* 5.6 Write property tests for Inflight Tracker (Property 19)
    - **Property 19: Inflight tracker counter invariants** — count ≥ 0, draining rejects increment, drain-complete signaled at zero
    - Create `src/ha/__tests__/inflight-tracker.property.test.ts`
    - **Validates: Requirements 13.1, 13.2, 13.4, 13.5, 13.6**

  - [x] 5.7 Implement Correlation ID middleware
    - Create `src/ha/server/middleware/correlation.ts` with `CorrelationId` namespace
    - Read X-Correlation-ID header, validate (1-256 printable ASCII)
    - Generate UUID v4 if missing/invalid
    - Attach to request context and response headers
    - _Requirements: 14.1, 14.2, 14.3, 14.4_

  - [ ]* 5.8 Write property tests for Correlation ID (Property 20)
    - **Property 20: Correlation ID validation and propagation** — valid IDs propagated unchanged, invalid/missing generates new UUID v4
    - Create `src/ha/__tests__/correlation-id.property.test.ts`
    - **Validates: Requirements 14.1, 14.2, 14.3, 14.4**

  - [x] 5.9 Implement Metrics middleware
    - Create `src/ha/server/middleware/metrics.ts` with `Metrics` namespace
    - Record request count, latency (ms), status code
    - Export via OTLP/HTTP to configured endpoint
    - Buffer up to 2048 data points when endpoint unreachable (FIFO eviction)
    - No-op when disabled
    - _Requirements: 15.1, 15.2, 15.3, 15.4_

  - [x] 5.10 Implement Health Endpoints
    - Create `src/ha/server/health.ts` with `HealthEndpoints` namespace
    - `/health`: 200 with nodeId, region, uptime (always alive)
    - `/ready`: 200 if transport connected AND not draining, 503 otherwise with reason
    - 500ms timeout guard
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_

  - [x] 5.11 Implement Graceful Shutdown
    - Create `src/ha/server/shutdown.ts` with `GracefulShutdown` namespace
    - SIGTERM/SIGINT → mark draining → grace period → reject new → wait inflight → disconnect transport → exit
    - Second signal → immediate exit 1
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7_

  - [x] 5.12 Wire server middleware and health endpoints into HTTP server
    - Add health/ready route registration in server (≤20 lines, marked `// [HA-START]` / `// [HA-END]`)
    - Wire rate-limit, inflight, correlation middleware into request pipeline
    - Wire graceful shutdown signal handlers
    - _Requirements: 19.2, 19.4_

- [x] 6. Checkpoint — Phase 3 complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Phase 4 — Deployment and documentation
  - [x] 7.1 Create Kubernetes deployment manifests
    - Create `deploy/k8s/deployment.yaml` — 2 replicas, rolling update (maxUnavailable=0, maxSurge=1), liveness on /health, readiness on /ready
    - Create `deploy/k8s/hpa.yaml` — 2-10 replicas, CPU target 70%
    - Create `deploy/k8s/pdb.yaml` — minAvailable=1
    - Create `deploy/k8s/service.yaml` — ClusterIP Service
    - Create `deploy/k8s/configmap.yaml` — environment variable configuration
    - Create `deploy/k8s/secret.yaml` — secret template for Redis/MySQL URLs
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5_

  - [x] 7.2 Create Dockerfile
    - Multi-stage build with Bun runtime
    - Distroless final stage, target <150MB
    - _Requirements: 17.6_

  - [x] 7.3 Create UPSTREAM-TOUCHPOINTS.md
    - Create `src/ha/UPSTREAM-TOUCHPOINTS.md` documenting all upstream file modifications
    - Document nature of each change and re-application instructions after upstream merge
    - _Requirements: 19.7_

- [x] 8. Final checkpoint
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. Phase 5 — Integration (wire HA into existing systems)
  - [x] 9.1 Start BusBridge in HaServerSetup.init()
    - Add `BusBridge.start(transport)` call in `src/ha/server/setup.ts` init()
    - Add `BusBridge.stop()` in graceful shutdown sequence
    - This enables cross-node event synchronization via Redis Pub/Sub
    - _Requirements: 2.9, 2.10, 2.11_

  - [x] 9.2 Replace Storage.Service file layer with HA StorageAdapter
    - Create `src/ha/storage/effect-layer.ts` — an Effect Layer that implements `Storage.Service` interface using `StorageAdapter`
    - When `OPENCODE_STORAGE_ADAPTER=file`: delegate to existing `AppFileSystem` (no change in behavior)
    - When `OPENCODE_STORAGE_ADAPTER=mysql`: delegate to `MysqlStorageAdapter`
    - Wire into the Effect Layer composition so `Storage.Service` consumers transparently use the HA adapter
    - Upstream touchpoint: `src/storage/storage.ts` — replace `defaultLayer` export with conditional HA layer (~10 lines, marked)
    - _Requirements: 7.3, 7.4, 8.1, 16.1, 16.4_

  - [x] 9.3 Add distributed lock around SyncEvent.run()
    - Create `src/ha/sync/lock-wrapper.ts` — wraps `SyncEvent.run()` with `LockBackend.acquireWrite(aggregateID)` before executing
    - When `OPENCODE_LOCK_BACKEND=memory`: uses existing in-process lock (same behavior as SQLite IMMEDIATE)
    - When `OPENCODE_LOCK_BACKEND=redis/mysql`: acquires distributed lock before transaction
    - Upstream touchpoint: `src/sync/index.ts` — wrap the `process()` function's transaction with HA lock (~15 lines, marked)
    - _Requirements: 4.1, 4.2, 5.1, 6.1_

  - [x] 9.4 Wire Circuit Breaker into provider calls
    - Create `src/ha/provider/provider-wrapper.ts` — wraps provider `doGenerate`/`doStream` calls with `CircuitBreaker.execute()`
    - When `OPENCODE_CIRCUIT_BREAKER_ENABLED=false`: passthrough (no change)
    - When enabled: per-provider circuit breaking on failures
    - Upstream touchpoint: provider call site (~10 lines, marked)
    - _Requirements: 9.1, 9.2, 9.3, 9.4_

  - [x] 9.5 Update UPSTREAM-TOUCHPOINTS.md with new integration points
    - Document all new upstream file modifications from 9.2, 9.3, 9.4
    - _Requirements: 19.7_

- [x] 10. Final integration checkpoint
  - Run all tests, verify default mode (no env vars) behaves identically to pre-HA
  - Verify `/health` and `/ready` endpoints respond correctly
  - Verify bus bridge starts and stops cleanly

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Checkpoints ensure incremental validation at phase boundaries
- Property tests validate universal correctness properties from the design document
- Integration tests (3.5, 3.6) require external infrastructure and are skipped in CI
- All new code goes in `src/ha/`, `src/node/`, and `deploy/k8s/` per upstream merge compatibility (Requirement 19)
- Dynamic imports for `ioredis` and `mysql2` keep default dependency footprint unchanged
- Tests run from `packages/opencode` directory using `bun test`

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.3", "1.5", "1.10", "1.13"] },
    { "id": 1, "tasks": ["1.2", "1.4", "1.6", "1.11", "1.14", "1.12", "1.15"] },
    { "id": 2, "tasks": ["1.7", "1.8"] },
    { "id": 3, "tasks": ["1.9"] },
    { "id": 4, "tasks": ["3.1", "3.2", "3.3", "3.4"] },
    { "id": 5, "tasks": ["3.5", "3.6"] },
    { "id": 6, "tasks": ["5.1", "5.3", "5.5", "5.7", "5.9"] },
    { "id": 7, "tasks": ["5.2", "5.4", "5.6", "5.8", "5.10", "5.11"] },
    { "id": 8, "tasks": ["5.12"] },
    { "id": 9, "tasks": ["7.1", "7.2", "7.3"] }
  ]
}
```
