# Requirements Document

## Introduction

This feature adds MySQL as an alternative persistence backend for all opencode core tables (currently 12+ tables using SQLite via Drizzle ORM). When the `OPENCODE_STORAGE_MYSQL_URL` environment variable is set, the system replaces the SQLite Drizzle adapter with a MySQL Drizzle adapter so all tables are stored in MySQL, enabling true multi-node data sharing. When the env var is absent, the system continues using SQLite unchanged. The existing `opencode_kv` table in MySQL (used by the HA Storage.Service layer) remains untouched.

## Glossary

- **Database_Module**: The `src/storage/db.ts` module that provides `use()`, `transaction()`, `effect()`, and `Client` helpers for all database access
- **Adapter_Layer**: The platform-specific database initialization module (currently `src/storage/db.bun.ts` for SQLite) that returns a configured Drizzle instance
- **Schema_Definition**: A Drizzle table definition file (e.g., `session.sql.ts`) that declares column types and constraints for a single domain table
- **Projector**: A function registered with SyncEvent that receives a database transaction and writes domain state changes to tables
- **MySQL_Adapter**: The new adapter module that initializes a mysql2 connection pool and returns a Drizzle MySQL instance
- **Dual_Schema**: The approach of maintaining both `sqliteTable` and `mysqlTable` definitions for each domain table, selected at runtime based on configuration
- **Connection_Pool**: The mysql2 pool of reusable connections configured via `OPENCODE_STORAGE_MYSQL_URL`
- **Migration_System**: The mechanism that applies DDL changes (CREATE TABLE, ALTER TABLE) to the database on startup
- **KV_Table**: The existing `opencode_kv` MySQL table used by the HA Storage.Service layer for key-value persistence
- **Codegen_Script**: The `script/generate-mysql-schema.ts` script that reads SQLite schema files and automatically generates MySQL equivalents

## Requirements

### Requirement 1: Environment-Based Backend Selection

**User Story:** As a platform operator, I want the system to automatically select MySQL or SQLite based on environment configuration, so that I can deploy multi-node without code changes.

#### Acceptance Criteria

1. WHEN `OPENCODE_STORAGE_MYSQL_URL` is set, THE Database_Module SHALL initialize the MySQL_Adapter and use it for all database operations
2. WHEN `OPENCODE_STORAGE_MYSQL_URL` is not set, THE Database_Module SHALL initialize the SQLite adapter and use it for all database operations (unchanged behavior)
3. THE Database_Module SHALL determine the backend exactly once during initialization and use that backend for the lifetime of the process
4. WHEN `OPENCODE_STORAGE_MYSQL_URL` is set but the connection cannot be established, THE Database_Module SHALL throw a descriptive error during initialization

### Requirement 2: MySQL Adapter Initialization

**User Story:** As a platform operator, I want the MySQL adapter to configure a connection pool with sensible defaults, so that the system handles concurrent access reliably.

#### Acceptance Criteria

1. WHEN the MySQL_Adapter is initialized, THE MySQL_Adapter SHALL create a mysql2 connection pool using the URL from `OPENCODE_STORAGE_MYSQL_URL`
2. THE MySQL_Adapter SHALL configure the connection pool with a maximum of 10 connections, a connection timeout of 10 seconds, and `waitForConnections` enabled
3. THE MySQL_Adapter SHALL dynamically import the `mysql2` package so it is only loaded when MySQL is configured
4. THE MySQL_Adapter SHALL return a Drizzle MySQL instance that exposes the same query builder API as the SQLite Drizzle instance
5. WHEN a read replica URL is provided via `OPENCODE_STORAGE_READ_REPLICA_URL`, THE MySQL_Adapter SHALL configure a separate read pool for read-only queries

### Requirement 3: Dual Schema Definitions

**User Story:** As a developer, I want both SQLite and MySQL schema definitions for each table, so that the Drizzle query builder works correctly regardless of backend.

#### Acceptance Criteria

1. FOR ALL existing SQLite schema definitions, THE Dual_Schema SHALL provide an equivalent MySQL schema definition using `mysqlTable` from `drizzle-orm/mysql-core`
2. WHEN a schema uses `text({ mode: "json" })` in SQLite, THE Dual_Schema SHALL use `json()` column type in the MySQL equivalent
3. WHEN a schema uses `integer()` for timestamps in SQLite, THE Dual_Schema SHALL use `bigint({ mode: "number" })` in the MySQL equivalent
4. WHEN a schema uses `text()` for string columns in SQLite, THE Dual_Schema SHALL use `varchar(length)` or `text()` in the MySQL equivalent based on whether the column is indexed or a primary key (varchar for indexed/PK, text for large unindexed data)
5. THE Dual_Schema SHALL preserve all foreign key relationships, indexes, composite primary keys, and `onDelete` cascade behavior from the SQLite definitions
6. THE Dual_Schema SHALL export a unified table reference that resolves to the correct backend-specific table at runtime

### Requirement 4: Unified Database API

**User Story:** As a developer, I want the `Database.use()`, `Database.transaction()`, and `Database.effect()` APIs to work identically regardless of backend, so that projectors and read code require no changes.

#### Acceptance Criteria

1. THE Database_Module SHALL expose `use()`, `transaction()`, and `effect()` functions with the same signatures regardless of the active backend
2. WHEN the MySQL backend is active, THE Database_Module `transaction()` SHALL execute the callback within a MySQL `START TRANSACTION` / `COMMIT` block
3. WHEN the MySQL backend is active, THE Database_Module `use()` SHALL execute the callback with the Drizzle MySQL instance
4. WHEN a transaction callback throws an error on the MySQL backend, THE Database_Module SHALL execute `ROLLBACK` and re-throw the error
5. THE Database_Module SHALL support nested `transaction()` calls by detecting an existing transaction context and reusing it (same behavior as current SQLite implementation)

### Requirement 5: Conflict Resolution (Upserts)

**User Story:** As a developer, I want `onConflictDoUpdate` calls to work on both backends, so that projectors using upsert patterns continue to function.

#### Acceptance Criteria

1. WHEN the MySQL backend is active and a projector calls `onConflictDoUpdate`, THE Database_Module SHALL translate the operation to MySQL `INSERT ... ON DUPLICATE KEY UPDATE` semantics
2. THE Database_Module SHALL support `onConflictDoUpdate` with both `target` (specific columns) and `set` (update values) parameters on the MySQL backend
3. FOR ALL existing projectors that use `onConflictDoUpdate`, THE Dual_Schema SHALL ensure the target columns have appropriate unique constraints in the MySQL schema

### Requirement 6: MySQL Migration System

**User Story:** As a platform operator, I want the MySQL schema to be created automatically on first startup, so that I do not need to run manual DDL scripts.

#### Acceptance Criteria

1. WHEN the MySQL backend is initialized for the first time, THE Migration_System SHALL create all required tables with correct column types, indexes, and constraints
2. THE Migration_System SHALL track which migrations have been applied using a migration metadata table
3. THE Migration_System SHALL apply pending migrations in timestamp order on startup
4. WHEN a migration fails, THE Migration_System SHALL roll back that migration and throw a descriptive error
5. THE Migration_System SHALL support both SQLite and MySQL DDL in separate migration directories or files

### Requirement 7: Backward Compatibility

**User Story:** As an existing user, I want my SQLite-based setup to continue working without any changes, so that the MySQL feature does not break my workflow.

#### Acceptance Criteria

1. WHEN no MySQL-related environment variables are set, THE Database_Module SHALL behave identically to the current SQLite implementation
2. THE Database_Module SHALL preserve all existing SQLite PRAGMA settings (WAL mode, busy_timeout, foreign_keys, cache_size, synchronous) when using the SQLite backend
3. THE Database_Module SHALL preserve the existing `close()` function behavior for the SQLite backend
4. THE Database_Module SHALL preserve the existing migration journal format and application logic for the SQLite backend

### Requirement 8: KV Table Preservation

**User Story:** As a platform operator, I want the existing `opencode_kv` table to remain untouched by the migration system, so that the HA Storage.Service layer continues to function.

#### Acceptance Criteria

1. THE Migration_System SHALL NOT create, alter, or drop the `opencode_kv` table
2. THE Migration_System SHALL NOT include the `opencode_kv` table in any migration scripts
3. WHEN both the KV_Table and the new core tables coexist in the same MySQL database, THE Database_Module SHALL use separate connection handling (the KV_Table continues to use the existing `MysqlStorageAdapter` connection pool)

### Requirement 9: Connection Lifecycle Management

**User Story:** As a platform operator, I want the MySQL connection pool to be properly managed, so that connections are not leaked during shutdown or errors.

#### Acceptance Criteria

1. THE MySQL_Adapter SHALL provide a `close()` function that drains and closes the connection pool
2. WHEN the process receives a shutdown signal, THE Database_Module SHALL call `close()` on the active adapter
3. WHEN a connection is obtained from the pool and an error occurs, THE MySQL_Adapter SHALL release the connection back to the pool
4. THE MySQL_Adapter SHALL configure connection health checks to detect and remove stale connections from the pool

### Requirement 10: Code Placement and Module Structure

**User Story:** As a developer, I want the MySQL data layer code organized for upstream merge compatibility, so that the HA features remain cleanly separated.

#### Acceptance Criteria

1. THE MySQL_Adapter initialization code SHALL reside in `src/ha/` or a new dedicated directory that does not conflict with upstream source files
2. THE Dual_Schema MySQL table definitions SHALL be co-located with or adjacent to their SQLite counterparts for maintainability
3. THE Database_Module SHALL use conditional imports or a resolver pattern to load the correct adapter without introducing hard dependencies on mysql2 in the SQLite path

### Requirement 11: Schema Codegen

**User Story:** As a developer, I want MySQL schema definitions to be automatically generated from SQLite schemas, so that upstream schema changes require only re-running a script instead of manual dual maintenance.

#### Acceptance Criteria

1. THE Codegen_Script SHALL read all `*.sql.ts` files in `src/` (excluding generated output and `node_modules`) and produce MySQL equivalents in `src/ha/db/generated/`
2. THE Codegen_Script SHALL map SQLite column types to MySQL equivalents: `text()` to `varchar(length)` for indexed/PK columns or `text()` for unindexed, `text({ mode: "json" })` to `json()`, `integer()` to `bigint({ mode: "number" })` for timestamp columns or `int()` for counters, `integer({ mode: "boolean" })` to `boolean()`
3. THE Codegen_Script SHALL preserve all foreign key relationships, indexes, composite primary keys, and onDelete cascade behavior
4. THE Codegen_Script SHALL be idempotent — running it multiple times produces identical output
5. THE generated files SHALL be committed to version control so builds do not depend on the Codegen_Script at runtime
