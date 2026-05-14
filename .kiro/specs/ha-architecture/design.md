# Design Document: HA Architecture

## Overview

This design transforms opencode from a single-machine tool into a horizontally scalable stateless service. The architecture introduces pluggable backends for event delivery (Bus Transport), distributed locking (Lock Backend), and shared storage (Storage Adapter), all defaulting to in-memory/file implementations that preserve the existing single-machine developer experience unchanged.

External middleware (Redis for event bus and distributed locking, MySQL for shared storage) enables state sharing across multiple nodes behind a load balancer. The design strictly adheres to upstream merge compatibility by placing all new HA modules in dedicated directories and using Effect Layer composition to inject behavior without modifying upstream internals.

### Key Design Decisions

1. **Effect Layer composition over monkey-patching**: New HA services are provided as Effect Layers that wrap or compose with existing services, never modifying their internal logic.
2. **Namespace-based modules**: Each HA component uses TypeScript namespaces (matching the existing codebase pattern) for clean exports.
3. **Dynamic imports for optional dependencies**: `ioredis` and `mysql2` are loaded only when their respective backends are configured, keeping the default dependency footprint unchanged.
4. **Factory pattern with environment-driven selection**: Each pluggable component has a factory that reads `OPENCODE_*` environment variables and instantiates the appropriate backend.
5. **Adapter pattern for upstream integration**: The Bus, Storage, and Lock systems use adapter interfaces that the HA layer implements, injected via Effect's dependency injection.

## Architecture

```mermaid
graph TB
    subgraph "Load Balancer"
        LB[L4/L7 Load Balancer]
    end

    subgraph "Node A"
        A_Server[HTTP Server]
        A_MW[Middleware Stack]
        A_Bus[Bus + Transport]
        A_Lock[Lock Backend]
        A_Storage[Storage Adapter]
        A_CB[Circuit Breaker]
        A_Health[Health/Ready]
        A_Shutdown[Graceful Shutdown]
    end

    subgraph "Node B"
        B_Server[HTTP Server]
        B_MW[Middleware Stack]
        B_Bus[Bus + Transport]
        B_Lock[Lock Backend]
        B_Storage[Storage Adapter]
    end

    subgraph "External Infrastructure"
        Redis[(Redis<br/>Bus + Lock)]
        MySQL[(MySQL<br/>Storage + Lock)]
    end

    LB --> A_Server
    LB --> B_Server
    A_Server --> A_MW
    A_MW --> A_Bus
    A_Bus --> Redis
    B_Bus --> Redis
    A_Lock --> Redis
    A_Lock --> MySQL
    A_Storage --> MySQL
    B_Storage --> MySQL
    B_Lock --> Redis
    B_Lock --> MySQL
```

### Request Flow

```mermaid
sequenceDiagram
    participant Client
    participant LB as Load Balancer
    participant MW as Middleware Stack
    participant Handler as Request Handler
    participant Bus as Bus Transport
    participant Redis

    Client->>LB: HTTP Request
    LB->>MW: Route to Node
    MW->>MW: Correlation ID
    MW->>MW: Rate Limit Check
    MW->>MW: Inflight Tracker ++
    MW->>Handler: Process Request
    Handler->>Bus: Publish Event
    Bus->>Redis: Forward to Transport
    Redis-->>Bus: Deliver to other Nodes
    Handler-->>MW: Response
    MW->>MW: Inflight Tracker --
    MW->>MW: Metrics Record
    MW-->>Client: HTTP Response
```

### Directory Structure

All new HA modules reside in dedicated directories that do not exist in upstream:

```
packages/opencode/src/
├── ha/                          # HA orchestration & config
│   ├── config.ts                # Centralized HA configuration
│   ├── bus/
│   │   ├── transport.ts         # Transport interface (already exists)
│   │   ├── transport-factory.ts # Factory for memory/redis selection
│   │   └── transports/
│   │       ├── memory.ts        # In-process pub/sub (default)
│   │       └── redis.ts         # Redis Pub/Sub transport
│   ├── lock/
│   │   ├── backend.ts           # Lock backend interface
│   │   ├── factory.ts           # Factory for memory/redis/mysql
│   │   └── backends/
│   │       ├── memory.ts        # In-process RW lock (default)
│   │       ├── redis.ts         # Redis SET NX + Lua
│   │       └── mysql.ts         # GET_LOCK/RELEASE_LOCK
│   ├── storage/
│   │   ├── adapter.ts           # Storage adapter interface
│   │   ├── factory.ts           # Factory for file/mysql
│   │   └── adapters/
│   │       ├── file.ts          # Local filesystem (default)
│   │       └── mysql.ts         # MySQL shared storage
│   ├── circuit-breaker/
│   │   └── circuit-breaker.ts   # Per-provider fault isolation
│   ├── server/
│   │   ├── health.ts            # /health and /ready endpoints
│   │   ├── shutdown.ts          # Graceful shutdown coordinator
│   │   └── middleware/
│   │       ├── rate-limit.ts    # Sliding window rate limiter
│   │       ├── inflight.ts      # In-flight request tracker
│   │       ├── correlation.ts   # Correlation ID propagation
│   │       └── metrics.ts       # OTLP metrics collection
│   └── UPSTREAM-TOUCHPOINTS.md  # Documents all upstream modifications
├── node/
│   └── identity.ts              # Node identity (already exists)
└── deploy/
    └── k8s/
        ├── deployment.yaml
        ├── hpa.yaml
        ├── pdb.yaml
        ├── service.yaml
        ├── configmap.yaml
        └── secret.yaml
```

## Components and Interfaces

### 1. Node Identity (`src/node/identity.ts`)

Already implemented. Provides a process-scoped UUID v4 and region label.

```typescript
export namespace NodeIdentity {
  function nodeId(): string      // UUID v4, generated once at module load
  function nodeRegion(): string  // OPENCODE_REGION or "default"
}
```

**Integration**: Read-only, no upstream modifications needed. Other HA components import directly.

### 2. HA Configuration (`src/ha/config.ts`)

Centralized configuration module that reads all HA environment variables, validates them, and exposes a frozen read-only object.

```typescript
export namespace HaConfig {
  interface Config {
    readonly bus: { transport: "memory" | "redis"; redisUrl?: string }
    readonly lock: { backend: "memory" | "redis" | "mysql"; ttlMs: number }
    readonly storage: { adapter: "file" | "mysql"; mysqlUrl?: string; readReplicaUrl?: string }
    readonly circuitBreaker: { enabled: boolean; threshold: number; windowMs: number; recoveryMs: number }
    readonly rateLimit: { enabled: boolean; rpm: number }
    readonly shutdown: { graceSeconds: number; timeoutSeconds: number }
    readonly metrics: { enabled: boolean; otelEndpoint?: string }
    readonly region: string
  }

  function load(): Config  // Throws on invalid required combinations
  function get(): Config   // Returns cached config (call load() first)
}
```

**Validation rules**:
- `OPENCODE_BUS_TRANSPORT=redis` requires `OPENCODE_REDIS_URL`
- `OPENCODE_STORAGE_ADAPTER=mysql` requires `OPENCODE_STORAGE_MYSQL_URL`
- `OPENCODE_LOCK_BACKEND=redis` requires `OPENCODE_REDIS_URL`
- `OPENCODE_LOCK_BACKEND=mysql` requires `OPENCODE_STORAGE_MYSQL_URL`
- Invalid enum values log a warning and fall back to defaults
- Out-of-range numerics log a warning and fall back to defaults

### 3. Bus Transport Interface (`src/ha/bus/transport.ts`)

Already defined. The transport interface abstracts cross-node event delivery:

```typescript
export namespace BusTransport {
  interface Event {
    type: string
    properties: unknown
    eventId: string
    nodeId: string
  }

  interface Transport {
    publish(event: Event): Promise<void>
    subscribe(handler: (event: Event) => void): void
    unsubscribe(): Promise<void>
    isConnected(): boolean
  }
}
```

### 4. Memory Transport (`src/ha/bus/transports/memory.ts`)

Default transport. Delivers events synchronously to local subscribers only.

```typescript
export namespace MemoryTransport {
  function create(): BusTransport.Transport
}
```

- `publish()` invokes the handler synchronously
- `isConnected()` always returns `true`
- `unsubscribe()` resolves immediately

### 5. Redis Transport (`src/ha/bus/transports/redis.ts`)

Multi-node transport using Redis Pub/Sub with dynamic `ioredis` import.

```typescript
export namespace RedisTransport {
  function create(config: { redisUrl: string; region: string; nodeId: string }): Promise<BusTransport.Transport>
}
```

**Key behaviors**:
- Two separate Redis connections (pub + sub, required by Redis Pub/Sub)
- Channel: `opencode:bus:{region}`
- Self-filtering: discards events where `nodeId` matches local node
- Deduplication: bounded set of 1000 most recent event IDs (FIFO eviction)
- Reconnection: exponential backoff 500ms → 30s, max 10 attempts on startup
- Auto re-subscribe on reconnection

### 6. Transport Factory (`src/ha/bus/transport-factory.ts`)

```typescript
export namespace TransportFactory {
  function create(config: HaConfig.Config): Promise<BusTransport.Transport>
}
```

Reads `config.bus.transport` and instantiates the appropriate implementation.

### 7. Bus Integration Layer

The Bus integration hooks into the existing `GlobalBus` EventEmitter (in `src/bus/global.ts`) without modifying the upstream Bus service. A new HA module listens to `GlobalBus` events and forwards them to the transport, and injects remote events back into `GlobalBus`.

```typescript
// src/ha/bus/bridge.ts
export namespace BusBridge {
  function start(transport: BusTransport.Transport): void
  function stop(): Promise<void>
}
```

**Integration approach** (minimal upstream touch):
- Subscribe to `GlobalBus.on("event", ...)` to capture local publishes → forward to transport
- When transport delivers a remote event → emit into `GlobalBus` so existing subscribers receive it
- Deduplication set (1000 entries, FIFO) prevents re-processing of events we published
- Self-filtering by `nodeId` as secondary guard

This requires **zero modifications** to `src/bus/index.ts`. The bridge operates at the `GlobalBus` level which is a plain EventEmitter.

### 8. Lock Backend Interface (`src/ha/lock/backend.ts`)

```typescript
export namespace LockBackend {
  interface LockHandle extends Disposable {
    release(): Promise<void>
    renew(): Promise<boolean>
    [Symbol.dispose](): void
  }

  interface Backend {
    acquireRead(key: string, opts?: { ttlMs?: number }): Promise<LockHandle>
    acquireWrite(key: string, opts?: { ttlMs?: number }): Promise<LockHandle>
  }
}
```

### 9. Memory Lock Backend (`src/ha/lock/backends/memory.ts`)

Wraps the existing `src/util/lock.ts` read/write lock with TTL and renew support:

```typescript
export namespace MemoryLockBackend {
  function create(opts?: { ttlMs?: number }): LockBackend.Backend
}
```

- Delegates to existing `Lock.read(key)` / `Lock.write(key)` for actual locking
- Adds TTL via `setTimeout` that auto-releases
- `renew()` resets the TTL timer; returns `false` if already expired
- Writer priority over readers (existing behavior in `src/util/lock.ts`)

### 10. Redis Lock Backend (`src/ha/lock/backends/redis.ts`)

```typescript
export namespace RedisLockBackend {
  function create(config: { redisUrl: string; ttlMs: number }): LockBackend.Backend
}
```

- `SET key token NX PX ttlMs` for acquisition (token = 16 random bytes, hex)
- Lua script for release: verify token before DEL
- Lua script for renew: verify token before PEXPIRE
- Retry: 50 attempts, 50-250ms random jitter between attempts
- Read locks use a separate key suffix (`:read:{token}`) with a counter key
- Write locks use the base key

### 11. MySQL Lock Backend (`src/ha/lock/backends/mysql.ts`)

```typescript
export namespace MysqlLockBackend {
  function create(config: { mysqlUrl: string; ttlMs: number }): LockBackend.Backend
}
```

- `SELECT GET_LOCK(key, timeout_seconds)` for acquisition
- `SELECT RELEASE_LOCK(key)` for release
- Keys > 64 chars are SHA-256 hashed (hex, 64 chars)
- `renew()` is a no-op returning `true` (MySQL locks don't expire while connection lives)
- Connection loss = lock release (MySQL behavior)

### 12. Lock Factory (`src/ha/lock/factory.ts`)

```typescript
export namespace LockFactory {
  function create(config: HaConfig.Config): Promise<LockBackend.Backend>
}
```

### 13. Storage Adapter Interface (`src/ha/storage/adapter.ts`)

```typescript
export namespace StorageAdapter {
  interface Entry<T = unknown> {
    key: string[]
    value: T
    version: number
  }

  interface Adapter {
    read<T>(key: string[]): Promise<Entry<T> | undefined>
    write<T>(key: string[], value: T, opts?: { expectedVersion?: number }): Promise<Entry<T>>
    update<T>(key: string[], fn: (draft: T) => T | void, opts?: { expectedVersion?: number }): Promise<Entry<T>>
    remove(key: string[]): Promise<void>
    list(prefix?: string[]): Promise<string[][]>
  }

  class ConcurrencyConflictError extends Error {
    readonly key: string[]
    readonly expectedVersion: number
    readonly actualVersion: number
  }
}
```

### 14. File Storage Adapter (`src/ha/storage/adapters/file.ts`)

Default adapter that persists entries as JSON files on the local filesystem, maintaining full backward compatibility with the existing storage format.

```typescript
export namespace FileStorageAdapter {
  function create(opts: { baseDir: string }): StorageAdapter.Adapter
}
```

- Key array joined by path separator + `.json` extension
- Version stored as `__version` field in the JSON (or in a sibling `.meta` approach)
- Maintains same file paths and JSON schema as pre-HA version
- Uses the existing `src/util/lock.ts` for local concurrency control

### 15. MySQL Storage Adapter (`src/ha/storage/adapters/mysql.ts`)

```typescript
export namespace MysqlStorageAdapter {
  function create(config: {
    mysqlUrl: string
    readReplicaUrl?: string
  }): Promise<StorageAdapter.Adapter>
}
```

- Table: `opencode_kv` with `key VARCHAR(512) PRIMARY KEY`, `value JSON`, `version INT`
- Key array serialized as JSON string for the primary key
- Optimistic concurrency: `WHERE version = expectedVersion` on updates
- `SELECT ... FOR UPDATE` within transactions for `update()` operations
- Connection pooling: min 2, max 10, `waitForConnections: true`
- Read replica routing: reads go to replica, writes to primary
- Connection timeout: 10 seconds

### 16. Storage Factory (`src/ha/storage/factory.ts`)

```typescript
export namespace StorageFactory {
  function create(config: HaConfig.Config): Promise<StorageAdapter.Adapter>
}
```

### 17. Circuit Breaker (`src/ha/circuit-breaker/circuit-breaker.ts`)

```typescript
export namespace CircuitBreaker {
  type State = "closed" | "open" | "half-open"

  interface Options {
    threshold: number      // failures before opening (default 5)
    windowMs: number       // sliding window duration (default 60000)
    recoveryMs: number     // time in open before half-open (default 30000)
  }

  interface Breaker {
    execute<T>(fn: () => Promise<T>): Promise<T>
    state(): State
    reset(): void
  }

  function create(providerId: string, opts?: Options): Breaker
  function get(providerId: string): Breaker | undefined
}
```

- Per-provider instance registry (Map by providerId)
- Sliding window: array of failure timestamps, filtered to window on each check
- State transitions emit events via `GlobalBus`
- Half-open: single probe request, all others rejected
- When disabled (`OPENCODE_CIRCUIT_BREAKER_ENABLED=false`): passthrough, no state tracking

### 18. Health Endpoints (`src/ha/server/health.ts`)

```typescript
export namespace HealthEndpoints {
  interface HealthResponse {
    status: "ok"
    nodeId: string
    region: string
    uptime: number
  }

  interface ReadyResponse {
    status: "ready" | "not_ready"
    reason?: string
  }

  function healthHandler(req: Request): Response
  function readyHandler(req: Request): Response
}
```

- `/health`: Always 200 if process is alive. Includes nodeId, region, uptime.
- `/ready`: 200 if transport connected AND not in shutdown mode. 503 otherwise with reason.
- Both respond within 500ms (timeout guard).

**Integration**: Registered as additional routes in the HTTP server. Requires a small upstream touchpoint (≤5 lines) in the route registration to mount `/health` and `/ready`, marked with `// [HA-START]` / `// [HA-END]`.

### 19. Graceful Shutdown (`src/ha/server/shutdown.ts`)

```typescript
export namespace GracefulShutdown {
  interface Options {
    graceSeconds: number    // Initial grace period (default 30)
    timeoutSeconds: number  // Max drain wait (default 60)
  }

  function install(opts: Options, deps: {
    inflight: InflightTracker.Tracker
    transport: BusTransport.Transport
  }): void
}
```

**Shutdown sequence**:
1. SIGTERM/SIGINT → mark as draining, start grace period
2. Grace period elapses → reject new requests (503)
3. Wait for inflight counter to reach 0 (or timeout)
4. Disconnect transport
5. Exit 0 (or exit 1 on failure/timeout)
6. Second signal → immediate exit 1

### 20. Rate Limiter (`src/ha/server/middleware/rate-limit.ts`)

```typescript
export namespace RateLimiter {
  interface Options {
    rpm: number  // requests per minute (default 60)
  }

  function create(opts: Options): (req: Request) => Response | null
}
```

- Sliding window algorithm per client IP
- Returns `null` if allowed, `Response(429)` with `Retry-After` header if exceeded
- In-memory Map of IP → timestamp array (cleaned on access)

### 21. Inflight Tracker (`src/ha/server/middleware/inflight.ts`)

```typescript
export namespace InflightTracker {
  interface Tracker {
    increment(): boolean  // false if draining
    decrement(): void
    count(): number
    drain(): Promise<void>  // resolves when count reaches 0
    isDraining(): boolean
  }

  function create(): Tracker
}
```

- Atomic counter (single-threaded JS, so simple increment/decrement)
- `drain()` returns a Promise that resolves when counter hits 0
- Emits `drain-complete` signal for shutdown coordination
- Counter never goes below 0 (guarded)

### 22. Correlation ID (`src/ha/server/middleware/correlation.ts`)

```typescript
export namespace CorrelationId {
  function middleware(req: Request): { id: string; response: (res: Response) => Response }
}
```

- Reads `X-Correlation-ID` header
- If missing/empty/invalid (>256 chars or non-printable): generates UUID v4
- Attaches to request context and response headers

### 23. Metrics (`src/ha/server/middleware/metrics.ts`)

```typescript
export namespace Metrics {
  interface Options {
    otelEndpoint: string
  }

  function create(opts: Options): {
    record(req: Request, res: Response, latencyMs: number): void
    flush(): Promise<void>
  }
}
```

- Records: request count, latency (ms), status code
- Exports via OTLP/HTTP to configured endpoint
- Buffer up to 2048 data points when endpoint unreachable (FIFO eviction)
- No-op when `OPENCODE_METRICS_ENABLED=false`

### 24. Kubernetes Deployment

Manifests in `deploy/k8s/`:

- **Deployment**: 2 replicas, rolling update (maxUnavailable=0, maxSurge=1), liveness on `/health`, readiness on `/ready`
- **HPA**: 2-10 replicas, CPU target 70%
- **PDB**: minAvailable=1
- **Dockerfile**: Multi-stage build, Bun runtime, distroless final stage, <150MB

## Data Models

### Bus Transport Event

```typescript
interface TransportEvent {
  type: string        // Event type identifier (e.g., "session.created")
  properties: unknown // Arbitrary JSON payload
  eventId: string     // Unique event ID for deduplication
  nodeId: string      // Originating node UUID
}
```

### Lock Handle

```typescript
interface LockHandle extends Disposable {
  release(): Promise<void>   // Explicit release
  renew(): Promise<boolean>  // Extend TTL; false if expired
  [Symbol.dispose](): void   // Auto-release via `using`
}
```

### Storage Entry

```typescript
interface StorageEntry<T = unknown> {
  key: string[]    // Hierarchical key path
  value: T         // JSON-serializable payload
  version: number  // Optimistic concurrency version (starts at 1)
}
```

### MySQL `opencode_kv` Table Schema

```sql
CREATE TABLE IF NOT EXISTS opencode_kv (
  `key` VARCHAR(512) NOT NULL PRIMARY KEY,
  `value` JSON NOT NULL,
  `version` INT UNSIGNED NOT NULL DEFAULT 1,
  `created_at` BIGINT NOT NULL,
  `updated_at` BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

### Circuit Breaker State

```typescript
interface CircuitBreakerState {
  providerId: string
  state: "closed" | "open" | "half-open"
  failures: number[]       // Timestamps of failures in current window
  lastStateChange: number  // Timestamp of last transition
  probeInFlight: boolean   // True when half-open probe is active
}
```

### HA Configuration Object

```typescript
interface HaConfigData {
  bus: {
    transport: "memory" | "redis"
    redisUrl?: string
  }
  lock: {
    backend: "memory" | "redis" | "mysql"
    ttlMs: number  // 1000-300000, default 30000
  }
  storage: {
    adapter: "file" | "mysql"
    mysqlUrl?: string
    readReplicaUrl?: string
  }
  circuitBreaker: {
    enabled: boolean       // default false
    threshold: number      // default 5
    windowMs: number       // default 60000
    recoveryMs: number     // default 30000
  }
  rateLimit: {
    enabled: boolean  // default false
    rpm: number       // 1-10000, default 60
  }
  shutdown: {
    graceSeconds: number    // 0-300, default 30
    timeoutSeconds: number  // 1-600, default 60
  }
  metrics: {
    enabled: boolean  // default false
    otelEndpoint?: string
  }
  region: string  // default "default"
}
```

### Health/Ready Response Models

```typescript
// GET /health → 200
interface HealthResponse {
  status: "ok"
  nodeId: string
  region: string
  uptime: number  // seconds
}

// GET /ready → 200 | 503
interface ReadyResponse {
  status: "ready" | "not_ready"
  reason?: string  // Present when 503
}
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Node identity stability and uniqueness

*For any* N calls to `NodeIdentity.nodeId()` within a single process, all calls should return the same UUID v4 value. *For any* two separate NodeIdentity instances (simulating separate processes), their IDs should be distinct.

**Validates: Requirements 1.1, 1.5**

### Property 2: Region label trimming and truncation

*For any* non-empty string S set as OPENCODE_REGION, the resulting region label should equal `S.trim().slice(0, 128)`.

**Validates: Requirements 1.2**

### Property 3: Invalid transport value rejection

*For any* string that is not "memory" or "redis", the Bus_Transport factory should throw an error containing the invalid value.

**Validates: Requirements 2.7**

### Property 4: Memory transport local delivery

*For any* event published to the Memory_Transport, all currently subscribed handlers should be invoked with that exact event, and no event should be delivered to handlers that have unsubscribed.

**Validates: Requirements 2.8**

### Property 5: Bus-to-transport forwarding

*For any* event published through the Bus when the transport is connected, the transport's publish method should be called with an event containing the same type and properties.

**Validates: Requirements 2.9**

### Property 6: Remote event injection into local bus

*For any* remote event delivered by the transport (with a different nodeId than local), local bus subscribers should receive the event with matching type and properties.

**Validates: Requirements 2.10**

### Property 7: Self-event filtering

*For any* event received by the bus bridge whose nodeId matches the local node's identifier, the event should NOT be delivered to local subscribers.

**Validates: Requirements 2.11**

### Property 8: Deduplication set bounded size and duplicate rejection

*For any* sequence of N events (N > 1000) with unique eventIds processed by the deduplication set, the set size should never exceed 1000. *For any* event whose eventId already exists in the set, it should be discarded without delivery.

**Validates: Requirements 2.12**

### Property 9: Disconnected transport bypass

*For any* event published when `transport.isConnected()` returns false, the transport's publish method should not be called, but local subscribers should still receive the event.

**Validates: Requirements 2.13**

### Property 10: Lock TTL auto-release

*For any* lock acquired with TTL T milliseconds, after T milliseconds elapse without renewal, the lock should be released (subsequent acquire on the same key should succeed immediately).

**Validates: Requirements 4.3**

### Property 11: Read-write lock mutual exclusion

*For any* key K, if a write lock is held then no other read or write lock can be acquired on K until release. If only read locks are held on K, additional read locks can be acquired concurrently but write locks cannot.

**Validates: Requirements 4.10, 4.11**

### Property 12: Storage write-read round trip

*For any* valid key (string array) and JSON-serializable value V, writing V then reading the same key should return an entry with value deeply equal to V and version equal to 1 (for first write) or previous version + 1 (for subsequent writes).

**Validates: Requirements 7.2, 7.5**

### Property 13: Storage version conflict detection

*For any* stored entry at version V and any expectedVersion E where E ≠ V, a write or read operation specifying expectedVersion E should raise a ConcurrencyConflictError and leave the stored entry unchanged.

**Validates: Requirements 7.6, 7.9**

### Property 14: Storage missing key returns undefined

*For any* key that has never been written, a read operation should return undefined without raising an error.

**Validates: Requirements 7.7**

### Property 15: Storage list prefix filtering

*For any* set of stored keys and any prefix P, `list(P)` should return exactly those keys whose leading segments match P, and no others.

**Validates: Requirements 7.8**

### Property 16: Circuit breaker state machine correctness

*For any* sequence of request outcomes (success/failure) and time advances:
- In closed state: all requests are forwarded; when failure count within the sliding window reaches the threshold, state transitions to open.
- In open state: all requests are rejected; after recovery timeout elapses, state transitions to half-open.
- In half-open state: exactly one probe request is forwarded; if it succeeds → closed (failures reset); if it fails → open.

**Validates: Requirements 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8**

### Property 17: Circuit breaker per-provider isolation

*For any* two distinct provider identifiers, failures recorded against one provider should not affect the state of the other provider's circuit breaker.

**Validates: Requirements 9.9**

### Property 18: Rate limiter sliding window enforcement

*For any* client IP and any sequence of N requests within a 60-second sliding window where N > RPM limit, exactly RPM requests should be allowed and the remainder should receive HTTP 429 with a valid Retry-After header (value > 0 and ≤ 60).

**Validates: Requirements 12.1, 12.2, 12.3**

### Property 19: Inflight tracker counter invariants

*For any* arbitrary interleaving of increment and decrement operations on the inflight tracker: the count should never fall below zero; when draining, increment should return false; when count reaches zero while draining, drain-complete should be signaled.

**Validates: Requirements 13.1, 13.2, 13.4, 13.5, 13.6**

### Property 20: Correlation ID validation and propagation

*For any* request with a valid X-Correlation-ID header (1-256 printable ASCII characters), the middleware should propagate it unchanged in both the request context and response header. *For any* request with missing, empty, whitespace-only, >256 character, or non-printable-character X-Correlation-ID, the middleware should generate a new UUID v4 and use it in both context and response header.

**Validates: Requirements 14.1, 14.2, 14.3, 14.4**

### Property 21: HA config environment variable parsing

*For any* valid combination of HA environment variables within their specified ranges, the loaded config object should reflect those exact values. *For any* invalid value for an enum or numeric field, the config should fall back to the documented default.

**Validates: Requirements 20.1, 20.2, 20.3**

### Property 22: HA config dependency validation

*For any* backend selection that requires a companion URL (redis transport → OPENCODE_REDIS_URL, mysql storage → OPENCODE_STORAGE_MYSQL_URL, redis lock → OPENCODE_REDIS_URL, mysql lock → OPENCODE_STORAGE_MYSQL_URL), if the URL is missing, config loading should throw an error identifying the missing variable name.

**Validates: Requirements 20.4, 16.5**

### Property 23: File storage backward compatibility

*For any* session data written by the File_Storage_Adapter, the file path should match `{baseDir}/{key[0]}/{key[1]}/.../{key[n]}.json` and the JSON content should be directly readable without migration or format conversion.

**Validates: Requirements 16.4**

## Error Handling

### Error Categories

| Error Type | Source | Handling Strategy |
|---|---|---|
| `ConcurrencyConflictError` | Storage Adapter | Propagate to caller for retry logic |
| Redis connection failure | Redis Transport / Lock | Circuit breaker + exponential backoff |
| MySQL connection failure | MySQL Storage / Lock | Fail initialization with descriptive error |
| Invalid config | HaConfig | Fail startup within 5s with missing variable name |
| Lock TTL expired | Lock Backend | `renew()` returns false; caller must re-acquire |
| Rate limit exceeded | Rate Limiter | HTTP 429 + Retry-After header |
| Circuit breaker open | Circuit Breaker | Immediate rejection with provider-unavailable error |
| Transport disconnected | Bus Bridge | Skip transport, deliver locally only |
| Shutdown timeout | Graceful Shutdown | Force exit with code 1 |

### Error Propagation Rules

1. **Infrastructure errors** (Redis/MySQL unavailable): Propagated as-is to the caller. The HA layer does NOT retry internally for lock/storage operations (the caller decides retry strategy).
2. **Configuration errors**: Fail fast at startup. No graceful degradation for missing required URLs.
3. **Concurrency conflicts**: Always propagated. The application layer implements retry-with-backoff.
4. **Transport failures**: Degraded mode (local-only delivery). No error propagated to publishers.
5. **Lock expiry**: Silent release. `renew()` returns `false` to signal the caller lost the lock.

### Graceful Degradation

When external infrastructure becomes unavailable after successful startup:
- **Redis Transport disconnects**: Bus continues with local-only delivery. `/ready` returns 503.
- **MySQL Storage unavailable**: Operations fail with connection errors. Circuit breaker may open.
- **Redis Lock unavailable**: Lock operations fail immediately (no internal retry per Req 5.7).

## Testing Strategy

### Property-Based Testing

This feature is well-suited for property-based testing due to its many pure-logic components with clear input/output behavior and universal invariants.

**Library**: [fast-check](https://github.com/dubzzz/fast-check) (TypeScript PBT library, well-maintained, integrates with Bun test runner)

**Configuration**:
- Minimum 100 iterations per property test
- Each test tagged with: `Feature: ha-architecture, Property {N}: {title}`

**Property tests cover**:
- Node identity stability (Property 1)
- Region label processing (Property 2)
- Factory error handling (Properties 3, 22)
- Bus event delivery and filtering (Properties 4-9)
- Lock semantics (Properties 10-11)
- Storage round-trip and concurrency (Properties 12-15, 23)
- Circuit breaker state machine (Properties 16-17)
- Rate limiter enforcement (Property 18)
- Inflight tracker invariants (Property 19)
- Correlation ID handling (Property 20)
- Config parsing (Properties 21-22)

### Unit Tests (Example-Based)

For specific scenarios and edge cases not covered by properties:
- Factory selection with specific env var values (Requirements 2.5, 2.6, 4.6-4.9, 7.3, 7.4)
- Health endpoint response format (Requirements 10.1-10.5)
- Disabled mode passthrough (Requirements 9.10, 12.4)
- Default config values (Requirement 20.2)
- Startup failure with incomplete config (Requirement 16.5)

### Integration Tests

For external service interactions (not suitable for PBT):
- Redis Transport: connection, pub/sub, reconnection, channel naming (Requirements 3.1-3.10)
- Redis Lock: SET NX, Lua scripts, token verification (Requirements 5.1-5.7)
- MySQL Lock: GET_LOCK/RELEASE_LOCK behavior (Requirements 6.1-6.7)
- MySQL Storage: connection pooling, transactions, read replicas (Requirements 8.1-8.9)
- Graceful Shutdown: signal handling, drain sequence (Requirements 11.1-11.7)
- Metrics export to OTLP endpoint (Requirements 15.1-15.4)

### Smoke Tests

For one-time configuration/setup verification:
- System starts with no HA env vars (Requirement 16.1)
- No outbound connections without config (Requirement 16.3)
- K8s manifest structure validation (Requirements 17.1-17.6)
- File locations match upstream compatibility rules (Requirements 19.1-19.7)

### Test Execution

```bash
# Run from packages/opencode directory
bun test --timeout 30000
```

Tests should be placed in:
- `packages/opencode/src/ha/__tests__/` for HA-specific tests
- Property tests in `*.property.test.ts` files
- Integration tests in `*.integration.test.ts` files (skipped in CI without infrastructure)

