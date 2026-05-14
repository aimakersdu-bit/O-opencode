# Requirements Document

## Introduction

This feature transforms opencode from a single-machine tool into a horizontally scalable stateless service for private multi-user deployment. External middleware (Redis for event bus and distributed locking, MySQL for shared storage) enables state sharing across multiple nodes behind a load balancer. All new components default to in-memory/file backends, preserving the existing single-machine developer experience unchanged. Only explicit environment variable configuration activates external backends.

## Glossary

- **Node**: A single opencode process instance running behind a load balancer
- **Node_Identity**: A unique identifier (UUID) and region label assigned to each Node at startup
- **Bus_Transport**: The pluggable layer responsible for delivering bus events between Nodes
- **Memory_Transport**: The default Bus_Transport implementation using in-process pub/sub (no external dependencies)
- **Redis_Transport**: A Bus_Transport implementation using Redis Pub/Sub for cross-node event delivery
- **Distributed_Lock**: A locking mechanism that coordinates access to shared resources across multiple Nodes
- **Lock_Backend**: The pluggable layer implementing Distributed_Lock acquisition and release
- **Memory_Lock_Backend**: The default Lock_Backend using in-process read/write locks
- **Redis_Lock_Backend**: A Lock_Backend using Redis SET NX with Lua scripts (Redlock-style)
- **MySQL_Lock_Backend**: A Lock_Backend using MySQL GET_LOCK/RELEASE_LOCK functions
- **Storage_Adapter**: The pluggable layer for persisting session, message, and application state
- **File_Storage_Adapter**: The default Storage_Adapter using the local filesystem (current behavior)
- **MySQL_Storage_Adapter**: A Storage_Adapter using MySQL tables with optimistic concurrency control
- **Circuit_Breaker**: A per-provider fault isolation mechanism with closed, open, and half-open states
- **Health_Endpoint**: An HTTP endpoint reporting Node liveness (/health) and readiness (/ready)
- **Graceful_Shutdown**: The process of draining in-flight requests and disconnecting transports before Node termination
- **Rate_Limiter**: A sliding-window mechanism limiting requests per time window per client
- **Inflight_Tracker**: A counter tracking active in-progress requests for drain coordination
- **Correlation_ID**: A unique identifier propagated through a request lifecycle for distributed tracing
- **HPA**: Kubernetes Horizontal Pod Autoscaler
- **PDB**: Kubernetes Pod Disruption Budget
- **ConcurrencyConflictError**: An error raised when an optimistic concurrency version check fails on write

## Requirements

### Requirement 1: Node Identity

**User Story:** As a platform operator, I want each opencode process to have a unique identity and region label, so that events and locks can be attributed to specific nodes in a multi-node deployment.

#### Acceptance Criteria

1. WHEN a Node starts, THE Node_Identity SHALL generate a unique process identifier (UUID v4)
2. WHEN the environment variable OPENCODE_REGION is set to a non-empty string, THE Node_Identity SHALL use its value (trimmed of leading and trailing whitespace, maximum 128 characters) as the region label
3. IF the environment variable OPENCODE_REGION is not set or is set to an empty string, THEN THE Node_Identity SHALL use "default" as the region label
4. THE Node_Identity SHALL expose the node identifier and region label as read-only values available to other components throughout the process lifetime
5. WHEN the Node_Identity has been initialized, THE Node_Identity SHALL return the same node identifier and region label on every subsequent access for the duration of the process

### Requirement 2: Bus Transport Interface and Memory Implementation

**User Story:** As a developer, I want the event bus to use a pluggable transport layer, so that events can be delivered locally in single-node mode or across nodes via Redis.

#### Acceptance Criteria

1. THE Bus_Transport SHALL define a publish method that accepts an event with type (string), properties (arbitrary payload), eventId (unique string identifier), and nodeId (originating node identifier) fields and returns a Promise resolving when the event has been handed off to the transport
2. THE Bus_Transport SHALL define a subscribe method accepting a handler callback that is invoked with each incoming remote event
3. THE Bus_Transport SHALL define an unsubscribe method that stops receiving remote events and releases any underlying connections, resolving a Promise upon completion
4. THE Bus_Transport SHALL define an isConnected method returning a boolean indicating whether the transport is currently able to publish and receive events
5. WHEN OPENCODE_BUS_TRANSPORT is not set or set to "memory", THE Bus_Transport factory SHALL instantiate the Memory_Transport
6. WHEN OPENCODE_BUS_TRANSPORT is set to "redis", THE Bus_Transport factory SHALL instantiate the Redis_Transport
7. IF OPENCODE_BUS_TRANSPORT is set to a value other than "memory" or "redis", THEN THE Bus_Transport factory SHALL throw an error indicating the unsupported transport value and prevent any transport from being instantiated
8. WHEN the Memory_Transport receives a publish call, THE Memory_Transport SHALL deliver the event synchronously to local subscribers only without persisting or forwarding to external systems
9. WHEN the Bus publishes an event, THE Bus SHALL forward the event to the configured Bus_Transport for cross-node delivery
10. WHEN the Bus_Transport receives a remote event, THE Bus SHALL inject the event into the local pub/sub system so that local subscribers receive it
11. WHEN the Bus_Transport receives a remote event whose nodeId matches the local node's identifier, THE Bus SHALL discard the event without delivering it to local subscribers
12. THE Bus SHALL maintain a FIFO-evicting deduplication set holding a maximum of 1000 event IDs, discarding the oldest entry when the limit is reached, and SHALL drop any incoming remote event whose eventId already exists in the set
13. IF the Bus_Transport is not connected when the Bus attempts to publish, THEN THE Bus SHALL skip transport forwarding and deliver the event to local subscribers only

### Requirement 3: Redis Transport

**User Story:** As a platform operator, I want to configure Redis as the event bus transport, so that multiple opencode nodes can synchronize events in real time.

#### Acceptance Criteria

1. WHEN OPENCODE_BUS_TRANSPORT is set to "redis", THE Redis_Transport SHALL connect to the Redis instance specified by OPENCODE_REDIS_URL within 5 seconds
2. THE Redis_Transport SHALL maintain two separate Redis connections: one for publishing and one for subscribing (Redis Pub/Sub requirement)
3. THE Redis_Transport SHALL publish events to a region-scoped channel formatted as "opencode:bus:{region}"
4. THE Redis_Transport SHALL subscribe to the region-scoped channel to receive events from other Nodes in the same region
5. WHEN any Redis connection (publisher or subscriber) is lost, THE Redis_Transport SHALL report isConnected as false
6. WHEN the Redis connection is restored, THE Redis_Transport SHALL automatically re-subscribe to the channel
7. IF the Redis_Transport fails to connect on startup, THEN THE Redis_Transport SHALL retry with exponential backoff starting at 500ms, capped at 30 seconds, for a maximum of 10 attempts, and log each failure
8. WHEN the Redis_Transport receives an event that originated from the same Node, THE Redis_Transport SHALL discard the event without delivering it to local subscribers
9. IF OPENCODE_REDIS_URL is not set or is not a valid Redis connection string when OPENCODE_BUS_TRANSPORT is "redis", THEN THE Redis_Transport SHALL fail to initialize and report an error message indicating the missing or invalid URL
10. THE Redis_Transport SHALL maintain a bounded deduplication set of the most recent 1000 event IDs and discard any received event whose ID already exists in the set

### Requirement 4: Distributed Lock Interface and Memory Implementation

**User Story:** As a developer, I want a pluggable distributed lock with read/write separation, so that shared resources can be safely coordinated across nodes.

#### Acceptance Criteria

1. THE Lock_Backend SHALL define an acquireRead method that accepts a lock key and returns a LockHandle providing a release function, a renew function, and Symbol.dispose support for shared read access
2. THE Lock_Backend SHALL define an acquireWrite method that accepts a lock key and returns a LockHandle providing a release function, a renew function, and Symbol.dispose support for exclusive write access
3. THE Lock_Backend SHALL accept a TTL option in milliseconds (defaulting to 30000ms via OPENCODE_LOCK_TTL_MS) and SHALL automatically release the lock when the TTL elapses without renewal
4. IF the renew method is called after the lock TTL has already expired, THEN THE Lock_Backend SHALL return a failure indication without extending the lock
5. THE Lock_Backend SHALL support Symbol.dispose for automatic lock release via the "using" syntax
6. WHEN OPENCODE_LOCK_BACKEND is not set or set to "memory", THE Lock factory SHALL instantiate the Memory_Lock_Backend
7. WHEN OPENCODE_LOCK_BACKEND is set to "redis", THE Lock factory SHALL instantiate the Redis_Lock_Backend
8. WHEN OPENCODE_LOCK_BACKEND is set to "mysql", THE Lock factory SHALL instantiate the MySQL_Lock_Backend
9. IF OPENCODE_LOCK_BACKEND is set to an unrecognized value, THEN THE Lock factory SHALL throw an error indicating the unsupported backend name
10. WHEN the Memory_Lock_Backend acquires a write lock, THE Memory_Lock_Backend SHALL block other write and read acquisitions on the same key until released, prioritizing waiting writers over waiting readers to prevent writer starvation
11. WHEN the Memory_Lock_Backend acquires a read lock, THE Memory_Lock_Backend SHALL allow concurrent read acquisitions but block write acquisitions on the same key until all read locks are released

### Requirement 5: Redis Lock Backend

**User Story:** As a platform operator, I want Redis-based distributed locking, so that multiple nodes can safely coordinate access to shared resources.

#### Acceptance Criteria

1. WHEN acquiring a lock, THE Redis_Lock_Backend SHALL use SET with NX and PX flags to atomically set the lock key with a TTL, using a cryptographically random token (minimum 16 bytes, hex-encoded) as the lock value to establish ownership
2. WHEN releasing a lock, THE Redis_Lock_Backend SHALL use a Lua script to verify that the stored lock value matches the caller's ownership token before deletion, and SHALL take no action if the values do not match
3. WHEN renewing a lock, THE Redis_Lock_Backend SHALL use a Lua script to atomically reset the TTL to the full configured lock duration (OPENCODE_LOCK_TTL_MS) only if the caller's ownership token still matches the stored lock value
4. IF lock acquisition fails, THEN THE Redis_Lock_Backend SHALL retry up to 50 times with a randomized jitter delay between 50ms and 250ms between each attempt
5. WHEN the lock TTL expires without renewal, THE Redis_Lock_Backend SHALL consider the lock released (automatic expiry via Redis key eviction)
6. THE Redis_Lock_Backend SHALL use the OPENCODE_LOCK_TTL_MS environment variable (default 30000ms) as the lock TTL, accepting integer values between 1000 and 300000 inclusive
7. IF the Redis connection is unavailable during lock acquisition, release, or renewal, THEN THE Redis_Lock_Backend SHALL propagate the connection error to the caller without retrying the connection internally

### Requirement 6: MySQL Lock Backend

**User Story:** As a platform operator, I want MySQL-based distributed locking as an alternative to Redis, so that deployments without Redis can still coordinate across nodes.

#### Acceptance Criteria

1. WHEN acquiring a lock, THE MySQL_Lock_Backend SHALL use the MySQL GET_LOCK function with the lock key and a timeout in seconds derived from OPENCODE_LOCK_TTL_MS (default 30000ms)
2. WHEN releasing a lock, THE MySQL_Lock_Backend SHALL use the MySQL RELEASE_LOCK function with the same lock key used during acquisition
3. THE MySQL_Lock_Backend SHALL connect using the OPENCODE_STORAGE_MYSQL_URL environment variable
4. IF GET_LOCK returns 0 (timeout), THEN THE MySQL_Lock_Backend SHALL report acquisition failure to the caller
5. IF GET_LOCK returns NULL (internal error), THEN THE MySQL_Lock_Backend SHALL report acquisition failure to the caller
6. IF the MySQL connection is unavailable or the OPENCODE_STORAGE_MYSQL_URL environment variable is not set, THEN THE MySQL_Lock_Backend SHALL report an error on lock acquisition or release attempts
7. THE MySQL_Lock_Backend SHALL truncate or hash lock keys exceeding 64 characters to comply with the MySQL GET_LOCK key length limit; IF the key preprocessing step fails, THEN THE MySQL_Lock_Backend SHALL abort the lock operation immediately

### Requirement 7: Storage Adapter Interface and File Implementation

**User Story:** As a developer, I want a pluggable storage adapter, so that session and application state can be persisted locally or in a shared database.

#### Acceptance Criteria

1. THE Storage_Adapter SHALL define read, write, update, remove, and list operations on key-value entries, where keys are string arrays and values are JSON-serializable objects
2. THE Storage_Adapter SHALL support optimistic concurrency control via an integer version field on each entry, initialized to 1 on first write and incremented by 1 on each successful update
3. WHEN OPENCODE_STORAGE_ADAPTER is not set or set to "file", THE Storage factory SHALL instantiate the File_Storage_Adapter
4. WHEN OPENCODE_STORAGE_ADAPTER is set to "mysql", THE Storage factory SHALL instantiate the MySQL_Storage_Adapter
5. THE File_Storage_Adapter SHALL persist each entry as a single JSON file on the local filesystem, using the key array joined by the path separator as the relative file path with a ".json" extension
6. WHEN a write or update operation includes an expectedVersion that does not match the stored version, THE Storage_Adapter SHALL raise a ConcurrencyConflictError and leave the stored entry unchanged
7. WHEN a read operation targets a key that does not exist, THE Storage_Adapter SHALL return undefined without raising an error
8. THE Storage_Adapter list operation SHALL accept an optional prefix filter (as a string array) and return only keys whose leading segments match that prefix
9. WHEN a read operation includes an expectedVersion parameter and the stored version does not match, THE Storage_Adapter SHALL raise a ConcurrencyConflictError

### Requirement 8: MySQL Storage Adapter

**User Story:** As a platform operator, I want MySQL-backed shared storage, so that multiple nodes can read and write the same session and application state.

#### Acceptance Criteria

1. THE MySQL_Storage_Adapter SHALL connect using the OPENCODE_STORAGE_MYSQL_URL environment variable with a connection timeout of 10 seconds
2. THE MySQL_Storage_Adapter SHALL store entries in a table with a VARCHAR(512) primary key, a JSON value column, and an integer version column
3. THE MySQL_Storage_Adapter SHALL set the version column to 1 on initial write and increment it by 1 on each subsequent write to the same key
4. WHEN an update operation is performed, THE MySQL_Storage_Adapter SHALL use SELECT ... FOR UPDATE within a transaction to guarantee row-level locking before modifying the entry
5. IF OPENCODE_STORAGE_READ_REPLICA_URL is set, THEN THE MySQL_Storage_Adapter SHALL route read operations to the replica connection and write/update operations (including read-then-write transactions) to the primary connection
6. IF a write specifies an expectedVersion that does not match the current version, THEN THE MySQL_Storage_Adapter SHALL reject the write and raise a ConcurrencyConflictError without modifying the stored entry
7. THE MySQL_Storage_Adapter SHALL use connection pooling with waitForConnections enabled, a minimum of 2 connections, and a maximum of 10 connections per pool
8. IF OPENCODE_STORAGE_MYSQL_URL is not set or the connection cannot be established within the timeout, THEN THE MySQL_Storage_Adapter SHALL fail to initialize with an error indicating the connection failure reason
9. IF a read operation targets a key that does not exist, THEN THE MySQL_Storage_Adapter SHALL return undefined without raising an error

### Requirement 9: Circuit Breaker

**User Story:** As a platform operator, I want per-provider circuit breaking, so that a failing upstream provider does not cascade failures to the entire system.

#### Acceptance Criteria

1. THE Circuit_Breaker SHALL maintain three states: closed (normal), open (rejecting), and half-open (probing)
2. WHILE the Circuit_Breaker is in the closed state, THE Circuit_Breaker SHALL forward all requests to the provider and count failures within a sliding window of 60 seconds (OPENCODE_CIRCUIT_BREAKER_WINDOW_MS, default 60000ms), where a failure is defined as any provider response that returns a non-2xx status code or a request that exceeds the provider timeout without a response
3. WHEN the failure count within the sliding window exceeds the threshold (OPENCODE_CIRCUIT_BREAKER_THRESHOLD, default 5) as determined by direct numerical comparison (failure_count >= threshold), THE Circuit_Breaker SHALL transition from closed to open
4. WHILE the Circuit_Breaker is in the open state, THE Circuit_Breaker SHALL reject all requests immediately without calling the provider and return an error indication to the caller specifying that the provider is unavailable due to circuit breaker activation
5. WHEN the recovery timeout elapses (OPENCODE_CIRCUIT_BREAKER_RECOVERY_MS, default 30000ms), THE Circuit_Breaker SHALL transition from open to half-open
6. WHILE the Circuit_Breaker is in the half-open state, THE Circuit_Breaker SHALL allow a single probe request through to the provider and reject all other concurrent requests with an error indication until the probe completes
7. WHEN the probe request succeeds in half-open state, THE Circuit_Breaker SHALL transition to closed and reset the failure count to zero
8. WHEN the probe request fails in half-open state, THE Circuit_Breaker SHALL transition back to open and restart the recovery timeout
9. THE Circuit_Breaker SHALL maintain a separate instance per provider identifier
10. WHEN OPENCODE_CIRCUIT_BREAKER_ENABLED is not set or set to "false", THE Circuit_Breaker SHALL pass all requests through without state tracking
11. WHEN the Circuit_Breaker transitions between states, THE Circuit_Breaker SHALL emit an event containing the provider identifier, the previous state, and the new state

### Requirement 10: Health Check Endpoints

**User Story:** As a platform operator, I want health and readiness endpoints, so that Kubernetes and load balancers can determine node availability.

#### Acceptance Criteria

1. THE Health_Endpoint SHALL expose a GET /health endpoint returning HTTP 200 with a JSON body when the Node process is alive, responding within 500 milliseconds
2. THE Health_Endpoint SHALL expose a GET /ready endpoint returning HTTP 200 with a JSON body when the Node is ready to accept traffic, where ready is defined as: the Bus_Transport is connected and the Node is not in shutdown mode
3. WHEN the Bus_Transport is disconnected, THE Health_Endpoint SHALL return HTTP 503 on the /ready endpoint with a JSON body indicating the reason for unavailability
4. WHEN the Node is in shutdown mode (draining), THE Health_Endpoint SHALL return HTTP 503 on the /ready endpoint with a JSON body indicating the reason for unavailability
5. THE Health_Endpoint SHALL include the Node_Identity node ID and region as fields in the /health response JSON body
6. IF the /health endpoint fails to respond within 500 milliseconds, THEN that endpoint SHALL return HTTP 503; IF the /ready endpoint fails to respond within 500 milliseconds, THEN that endpoint SHALL return HTTP 503

### Requirement 11: Graceful Shutdown

**User Story:** As a platform operator, I want graceful shutdown behavior, so that in-flight requests complete before the node terminates during rolling updates.

#### Acceptance Criteria

1. WHEN a SIGTERM or SIGINT signal is received, THE Graceful_Shutdown SHALL mark the Node as draining and begin an initial grace period (OPENCODE_SHUTDOWN_GRACE_SECONDS, default 30, range 0–300 seconds) during which new requests are still accepted to allow the load balancer to deregister the Node
2. WHEN the initial grace period elapses, THE Graceful_Shutdown SHALL reject new incoming requests with HTTP 503 Service Unavailable
3. WHILE the Node is rejecting new requests, THE Graceful_Shutdown SHALL wait for all in-flight requests tracked by the Inflight_Tracker to complete up to the shutdown timeout (OPENCODE_SHUTDOWN_TIMEOUT_SECONDS, default 60, range 1–600 seconds measured from the end of the grace period)
4. WHEN all in-flight requests complete or the shutdown timeout elapses, THE Graceful_Shutdown SHALL disconnect the Bus_Transport
5. IF the Bus_Transport disconnect fails, THEN THE Graceful_Shutdown SHALL terminate the process immediately with exit code 1; IF the disconnect does not complete within 5 seconds, THEN THE Graceful_Shutdown SHALL terminate the process with exit code 1
6. WHEN the Bus_Transport is successfully disconnected, THE Graceful_Shutdown SHALL terminate the process with exit code 0
7. IF a second SIGTERM or SIGINT is received while shutdown is already in progress, THEN THE Graceful_Shutdown SHALL skip remaining wait periods and terminate the process immediately with exit code 1

### Requirement 12: Rate Limiting

**User Story:** As a platform operator, I want request rate limiting, so that no single client can overwhelm the service.

#### Acceptance Criteria

1. WHILE OPENCODE_RATE_LIMIT_ENABLED is set to "true", THE Rate_Limiter SHALL enforce a maximum number of requests per minute per client, where client is identified by source IP address
2. THE Rate_Limiter SHALL use a sliding window algorithm for counting requests within a 60-second window
3. WHEN a client exceeds the limit (OPENCODE_RATE_LIMIT_RPM, default 60, valid range 1–10000), THE Rate_Limiter SHALL respond with HTTP 429 and a Retry-After header indicating the number of seconds remaining in the current sliding window
4. IF OPENCODE_RATE_LIMIT_ENABLED is not set or set to "false", THEN THE Rate_Limiter SHALL pass all requests through without enforcement
5. IF OPENCODE_RATE_LIMIT_RPM is set to a non-integer or out-of-range value, THEN THE Rate_Limiter SHALL log a warning and use the default value of 60

### Requirement 13: Inflight Request Tracking

**User Story:** As a developer, I want in-flight request tracking, so that graceful shutdown can wait for active requests to complete.

#### Acceptance Criteria

1. WHEN a new request arrives and the Inflight_Tracker is not in draining mode, THE Inflight_Tracker SHALL atomically increment the active request counter
2. WHEN a request completes (response fully sent or handler returns an error), THE Inflight_Tracker SHALL atomically decrement the active request counter
3. THE Inflight_Tracker SHALL expose a synchronous read of the current in-flight request count for use by Graceful_Shutdown and Health_Endpoint
4. WHEN Graceful_Shutdown initiates draining, THE Inflight_Tracker SHALL enter draining mode and reject new requests until the active request counter reaches zero or a configured drain timeout elapses
5. WHEN the active request counter reaches zero while in draining mode, THE Inflight_Tracker SHALL emit a drain-complete signal to notify Graceful_Shutdown that all in-flight requests have finished
6. THE Inflight_Tracker SHALL guarantee the active request counter never falls below zero, even under concurrent increments and decrements

### Requirement 14: Correlation ID

**User Story:** As a platform operator, I want each request to carry a correlation ID, so that distributed traces can be correlated across nodes and logs.

#### Acceptance Criteria

1. WHEN a request arrives without an X-Correlation-ID header or with an empty/whitespace-only X-Correlation-ID header, THE Correlation_ID middleware SHALL generate a UUID v4 identifier (36 characters, format xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx) and attach it to the request context
2. WHEN a request arrives with a non-empty X-Correlation-ID header value of 1 to 256 printable ASCII characters, THE Correlation_ID middleware SHALL propagate the existing value unchanged through the request context
3. THE Correlation_ID middleware SHALL include the correlation ID in all response headers as X-Correlation-ID, regardless of whether the ID was propagated from the request or newly generated
4. IF a request arrives with an X-Correlation-ID header value that exceeds 256 characters or contains non-printable characters, THEN THE Correlation_ID middleware SHALL discard the provided value, generate a new UUID v4 identifier, and attach it to the request context

### Requirement 15: Metrics Collection

**User Story:** As a platform operator, I want request metrics, so that I can monitor service performance and set up alerting.

#### Acceptance Criteria

1. WHILE OPENCODE_METRICS_ENABLED is set to "true", THE Metrics middleware SHALL record for each HTTP request: a request counter (incremented by 1), response latency measured in milliseconds from request receipt to response flush, and the HTTP response status code
2. WHILE OPENCODE_METRICS_ENABLED is set to "true", THE Metrics middleware SHALL export collected metrics to the configured OPENCODE_OTEL_ENDPOINT using the OpenTelemetry Protocol (OTLP/HTTP)
3. IF OPENCODE_METRICS_ENABLED is not set or is set to "false", THEN THE Metrics middleware SHALL not collect or expose any metrics and SHALL add no measurable latency to request processing
4. IF OPENCODE_METRICS_ENABLED is set to "true" and the configured OPENCODE_OTEL_ENDPOINT is unreachable, THEN THE Metrics middleware SHALL continue processing requests without blocking and SHALL buffer metrics in memory up to a maximum of 2048 data points, discarding oldest entries when the buffer is full; this buffering behavior SHALL apply only during the endpoint unreachability condition

### Requirement 16: Backward Compatibility

**User Story:** As an existing user, I want the single-machine development experience to remain unchanged, so that I do not need external infrastructure to use opencode locally.

#### Acceptance Criteria

1. WHEN none of the HA environment variables (OPENCODE_BUS_TRANSPORT, OPENCODE_REDIS_URL, OPENCODE_LOCK_BACKEND, OPENCODE_LOCK_TTL_MS, OPENCODE_STORAGE_ADAPTER, OPENCODE_STORAGE_MYSQL_URL) are set, THE system SHALL start successfully and operate using only in-process memory and local filesystem resources, producing identical observable outputs (session creation, message storage, event delivery) as the pre-HA implementation
2. THE Memory_Transport, Memory_Lock_Backend, and File_Storage_Adapter SHALL be the default implementations selected when their respective factory functions are invoked without explicit HA environment variable configuration, requiring no network connections or external service availability at runtime
3. THE system SHALL not require Redis or MySQL client connections to start, and SHALL not attempt outbound connections to Redis or MySQL hosts unless the corresponding environment variables (OPENCODE_REDIS_URL, OPENCODE_STORAGE_MYSQL_URL) are explicitly configured
4. THE system SHALL read and write session data using the same file paths and JSON schema as the pre-HA version, so that existing session files stored on the local filesystem remain accessible without migration or manual conversion
5. IF one or more HA environment variables are set with invalid or incomplete values (e.g., OPENCODE_BUS_TRANSPORT=redis without OPENCODE_REDIS_URL), THEN THE system SHALL fail to start within 5 seconds and output an error message indicating which required companion variable is missing

### Requirement 17: Kubernetes Deployment Manifests

**User Story:** As a platform operator, I want production-ready Kubernetes manifests, so that I can deploy opencode as a horizontally scaled service.

#### Acceptance Criteria

1. THE Deployment manifest SHALL configure at least 2 replicas with a rolling update strategy specifying maxUnavailable of 0 and maxSurge of 1
2. THE Deployment manifest SHALL configure a liveness probe on /health and a readiness probe on /ready, each with initialDelaySeconds of 5, periodSeconds of 10, timeoutSeconds of 3, and failureThreshold of 3
3. THE Deployment manifest SHALL define CPU and memory resource requests so that the HPA can compute utilization percentages
4. THE HPA manifest SHALL scale between 2 and 10 replicas based on average CPU utilization threshold of 70%
5. THE PDB manifest SHALL set minAvailable to 1 to ensure at least 1 pod remains available during voluntary disruptions
6. THE Deployment manifest SHALL reference a Dockerfile that produces a container image under 150 MB using the Bun runtime with a distroless or scratch-based final stage

### Requirement 19: Upstream Merge Compatibility

**User Story:** As a maintainer, I want HA enhancements to minimize merge conflicts with upstream opencode releases, so that future version upgrades can be applied cleanly with minimal manual resolution.

#### Acceptance Criteria

1. THE HA implementation SHALL place all new modules in dedicated directories (src/ha/, src/bus/transports/, src/lock/backends/, src/storage/adapters/, src/server/middleware/, src/node/) that do not exist in the upstream repository, avoiding modifications to existing upstream source files wherever possible
2. WHEN integration with existing upstream modules is required (e.g., Bus, Storage, Server), THE implementation SHALL use adapter/wrapper patterns or Effect Layer composition to inject HA behavior without modifying the original module's internal logic
3. THE implementation SHALL NOT rename, move, or restructure existing upstream files or directories
4. WHEN modifying an existing upstream file is unavoidable, THE implementation SHALL confine changes to clearly delimited sections (marked with comments such as `// [HA-START]` and `// [HA-END]`) and limit modifications to a maximum of 20 lines per file to minimize merge conflict surface
5. THE HA configuration module SHALL be self-contained and SHALL NOT alter existing configuration files or schemas; it SHALL read its own environment variables independently of the upstream configuration system
6. ALL new dependencies introduced for HA (ioredis, mysql2, etc.) SHALL be added as optional/peer dependencies or dynamically imported only when the corresponding backend is configured, so that upstream dependency updates do not conflict
7. THE implementation SHALL maintain a manifest file (src/ha/UPSTREAM-TOUCHPOINTS.md) documenting every upstream file that was modified, the nature of the change, and instructions for re-applying the change after an upstream merge

### Requirement 20: Configuration Schema

**User Story:** As a platform operator, I want a centralized HA configuration schema, so that all HA components can be configured via environment variables with sensible defaults.

#### Acceptance Criteria

1. THE HA configuration module SHALL read all HA-related settings from environment variables prefixed with OPENCODE_, including at minimum: OPENCODE_BUS_TRANSPORT, OPENCODE_REDIS_URL, OPENCODE_LOCK_BACKEND, OPENCODE_LOCK_TTL_MS, OPENCODE_STORAGE_ADAPTER, OPENCODE_STORAGE_MYSQL_URL, OPENCODE_CIRCUIT_BREAKER_ENABLED, OPENCODE_CIRCUIT_BREAKER_THRESHOLD, OPENCODE_CIRCUIT_BREAKER_RECOVERY_MS, OPENCODE_RATE_LIMIT_ENABLED, OPENCODE_RATE_LIMIT_RPM, OPENCODE_SHUTDOWN_TIMEOUT_SECONDS, OPENCODE_SHUTDOWN_GRACE_SECONDS, OPENCODE_METRICS_ENABLED, and OPENCODE_REGION
2. THE HA configuration module SHALL provide default values for all optional settings: transport=memory, lock backend=memory, storage adapter=file, circuit breaker enabled=false, circuit breaker threshold=5, circuit breaker recovery=30000ms, rate limit enabled=false, rate limit RPM=60, lock TTL=30000ms, shutdown timeout=60 seconds, shutdown grace=30 seconds, and metrics enabled=false
3. IF an environment variable contains a value outside its valid set (memory or redis for OPENCODE_BUS_TRANSPORT; memory, redis, or mysql for OPENCODE_LOCK_BACKEND; file or mysql for OPENCODE_STORAGE_ADAPTER; true or false for boolean flags; positive integer for numeric fields), THEN THE HA configuration module SHALL log a warning message identifying the variable name and invalid value, and fall back to the default value for that setting
4. IF a backend requiring a connection URL is selected (OPENCODE_BUS_TRANSPORT=redis without OPENCODE_REDIS_URL, or OPENCODE_STORAGE_ADAPTER=mysql without OPENCODE_STORAGE_MYSQL_URL), THEN THE HA configuration module SHALL prevent startup with an error message identifying the missing variable
5. WHEN the HA configuration module has finished parsing all environment variables, THE HA configuration module SHALL expose a read-only configuration object accessible to all HA components within the same process
