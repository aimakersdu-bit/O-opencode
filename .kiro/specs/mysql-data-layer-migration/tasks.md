# Implementation Plan: MySQL Data Layer Migration

## Overview

Migrate the opencode persistence layer from SQLite-only to a backend-agnostic system that selects MySQL or SQLite at startup based on `OPENCODE_STORAGE_MYSQL_URL`. The implementation uses a codegen script to automatically generate MySQL schema definitions from the existing SQLite schemas, a MySQL adapter with connection pooling, a migration system, and modifies `src/storage/db.ts` to delegate to the correct backend. All existing SQLite behavior remains unchanged.

## Tasks

- [x] 1. Create codegen script and generate MySQL schema definitions
  - [x] 1.1 Create codegen script for MySQL schema generation
    - Create `script/generate-mysql-schema.ts`
    - Parse all `src/**/*.sql.ts` files (excluding `*.mysql.sql.ts`, `src/ha/db/generated/`, and `node_modules`)
    - Use TypeScript compiler API or regex-based parsing to find `sqliteTable(...)` calls
    - Map SQLite column types to MySQL equivalents:
      - `text().primaryKey()` → `varchar({ length: 36 }).primaryKey()`
      - `text()` (indexed/FK) → `varchar({ length: 255 })`
      - `text()` (unindexed) → `text()`
      - `text({ mode: "json" })` → `json()`
      - `integer()` with `time_` prefix → `bigint({ mode: "number" })`
      - `integer()` (counters) → `int()`
      - `integer({ mode: "boolean" })` → `boolean()`
    - Preserve all indexes, foreign keys, composite primary keys, and `onDelete` behavior
    - Generate `src/ha/db/generated/*.mysql.sql.ts` files
    - Generate barrel `src/ha/db/generated/index.ts`
    - Script must be idempotent — running it twice produces identical output
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 11.1, 11.2, 11.3, 11.4_

  - [x] 1.2 Run codegen and verify output
    - Execute `bun run script/generate-mysql-schema.ts`
    - Verify all 15 tables have MySQL equivalents generated in `src/ha/db/generated/`
    - Verify type mappings are correct (spot-check PKs → varchar, timestamps → bigint, json → json)
    - Verify indexes, FKs, and constraints are preserved
    - Verify barrel `index.ts` re-exports all table definitions
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 11.1, 11.5_

  - [x] 1.3 Create CI check for codegen freshness
    - Add a workflow step that runs `bun run script/generate-mysql-schema.ts` and verifies `git diff --exit-code src/ha/db/generated/`
    - This catches cases where upstream changed a schema but codegen wasn't re-run
    - _Requirements: 3.6, 11.5_

  - [x] 1.4 Write property test for schema type mapping correctness
    - **Property 2: Schema type mapping correctness**
    - Enumerate all columns across all 15 tables, verify `text({ mode: "json" })` maps to `json()`, `integer()` timestamps map to `bigint({ mode: "number" })`, indexed/PK `text()` maps to `varchar(length)`
    - **Validates: Requirements 3.2, 3.3, 3.4, 11.2**

  - [x] 1.5 Write property test for schema structural equivalence
    - **Property 3: Schema structural equivalence**
    - For each SQLite table with FKs, indexes, composite PKs, or `onDelete` cascade, verify the codegen-generated MySQL equivalent declares matching constraints
    - **Validates: Requirements 3.5, 3.6, 11.3**

  - [x] 1.6 Write property test for codegen idempotence
    - **Property 9: Codegen idempotence**
    - Run the codegen script twice on the same input, verify byte-identical output files
    - **Validates: Requirements 11.4**

- [x] 2. Create schema resolver and unified table references
  - [x] 2.1 Create SQLite schema barrel export
    - Create `src/storage/schema/sqlite.ts` that re-exports all existing `sqliteTable` definitions from their current locations (`session.sql.ts`, `account.sql.ts`, `project.sql.ts`, `workspace.sql.ts`, `share.sql.ts`, `event.sql.ts`, `data-migration.sql.ts`)
    - _Requirements: 3.6, 7.1_

  - [x] 2.2 Create runtime schema resolver
    - Create `src/storage/schema/index.ts` that checks `OPENCODE_STORAGE_MYSQL_URL` and uses top-level await to import either `./sqlite` or the codegen-generated barrel from `src/ha/db/generated`
    - Export unified table references (`SessionTable`, `MessageTable`, etc.) that resolve to the active backend
    - _Requirements: 3.6, 10.3_

- [x] 3. Checkpoint - Verify schema definitions compile
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Implement MySQL adapter
  - [x] 4.1 Create MySQL adapter module
    - Create `src/ha/db/db.mysql.ts` with `MysqlDb` namespace
    - Implement `init(config)`: dynamically import `mysql2/promise`, create pool (limit 10, timeout 10s, `waitForConnections: true`), verify connectivity with `SELECT 1`, wrap in `drizzle(pool)` from `drizzle-orm/mysql2`
    - Implement `close()`: call `pool.end()` to drain connections
    - Optionally create read replica pool when `readReplicaUrl` is provided
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 9.1, 9.3, 9.4_

  - [x] 4.2 Write unit tests for MySQL adapter
    - Test pool configuration values (limit 10, timeout 10s)
    - Test that `close()` drains the pool
    - Test that read replica pool is created when URL provided
    - Test that `mysql2` is only imported when MySQL is configured
    - _Requirements: 2.2, 2.3, 2.5, 9.1_

- [x] 5. Implement MySQL migration system
  - [x] 5.1 Create initial MySQL migration SQL
    - Create `src/ha/db/migrations/0001_initial/migration.sql` with CREATE TABLE statements for all 15 tables
    - Use correct MySQL types matching the codegen-generated schema definitions (varchar, bigint, json, int, boolean, text)
    - Include all indexes, foreign keys, composite primary keys, and ON DELETE behavior
    - Explicitly exclude any reference to `opencode_kv`
    - _Requirements: 6.1, 6.5, 8.1, 8.2_

  - [x] 5.2 Create migration journal and runner
    - Create `src/ha/db/migrations/meta/_journal.json` in Drizzle MySQL migration journal format
    - Create `src/ha/db/migrate.ts` with `MysqlMigrate.apply(db)` using `drizzle-orm/mysql2/migrator`
    - _Requirements: 6.2, 6.3, 6.4_

  - [x] 5.3 Write property test for migration ordering
    - **Property 6: Migration ordering**
    - Generate random sets of timestamped migration files, verify they are applied in strictly ascending timestamp order
    - **Validates: Requirements 6.3**

  - [x] 5.4 Write property test for no opencode_kv reference
    - **Property 7: Migration scripts never reference opencode_kv**
    - Read all migration SQL files in `src/ha/db/migrations/`, verify none contain `opencode_kv` in any DDL/DML statement
    - **Validates: Requirements 8.1, 8.2**

- [x] 6. Modify Database Module for backend selection
  - [x] 6.1 Add backend discriminator and MySQL path to `src/storage/db.ts`
    - Add `backend` const that reads `OPENCODE_STORAGE_MYSQL_URL` once at module load
    - Modify `Client` lazy to conditionally `await import("./ha/db/db.mysql")` and call `MysqlDb.init()` when MySQL is configured
    - Call `MysqlMigrate.apply(db)` after MySQL init to run pending migrations
    - Keep existing SQLite path completely unchanged (PRAGMAs, migrations, etc.)
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 7.1, 7.2, 7.3, 7.4_

  - [x] 6.2 Implement MySQL transaction semantics
    - Modify `transaction()` to handle MySQL backend: acquire connection, `beginTransaction()`, run callback, `commit()`, or `rollback()` on error
    - Preserve nested transaction detection (reuse existing context)
    - Preserve `effects` execution after commit
    - Keep SQLite transaction path unchanged
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_

  - [x] 6.3 Update `use()` and `close()` for MySQL backend
    - Modify `use()` to work with MySQL Drizzle instance when MySQL backend is active
    - Modify `close()` to call `MysqlDb.close()` when MySQL backend is active
    - _Requirements: 4.1, 4.3, 9.1, 9.2_

  - [x] 6.4 Write property test for backend selection determinism
    - **Property 1: Backend selection is deterministic**
    - Generate random strings (empty, whitespace, valid URLs, undefined) for env var, verify MySQL selected when non-empty string, SQLite otherwise
    - **Validates: Requirements 1.1, 1.2, 1.3**

  - [x] 6.5 Write property test for transaction rollback
    - **Property 4: Transaction rollback on error**
    - Generate random insert data, throw random errors mid-transaction on MySQL backend, verify no partial writes persisted and original error re-thrown
    - **Validates: Requirements 4.4**

  - [x] 6.6 Write property test for connection release on error
    - **Property 8: Connection release on error**
    - Generate random queries that fail, verify pool connection count remains stable after errors
    - **Validates: Requirements 9.3**

- [x] 7. Checkpoint - Verify backend selection and adapter compile
  - Ensure all tests pass, ask the user if questions arise.

- [x] 8. Implement upsert compatibility
  - [x] 8.1 Create upsert helper for backend-agnostic conflict resolution
    - Create helper in `src/storage/upsert.ts` or inline in `db.ts` that provides a unified upsert pattern
    - For MySQL: use `.onDuplicateKeyUpdate({ set })` on the MySQL table references
    - For SQLite: continue using `.onConflictDoUpdate({ target, set })`
    - Ensure projectors can use the correct method based on the active table type
    - _Requirements: 5.1, 5.2, 5.3_

  - [x] 8.2 Write property test for upsert idempotence
    - **Property 5: Upsert idempotence**
    - Generate random row data, insert twice with same PK, verify single row with values from the second call's `set` clause
    - **Validates: Requirements 5.1, 5.3**

- [x] 9. Wire everything together and verify integration
  - [x] 9.1 Update imports in projectors to use schema resolver
    - Update projector files that import directly from `*.sql.ts` to import from the new `src/storage/schema/index.ts` barrel
    - Verify all existing projector code compiles without changes to logic
    - _Requirements: 3.6, 4.1, 7.1_

  - [x] 9.2 Ensure connection pool separation from KV table
    - Verify `src/ha/db/db.mysql.ts` creates its own pool separate from the existing `MysqlStorageAdapter` pool in `src/ha/storage/`
    - Ensure no shared connection state between the two pools
    - _Requirements: 8.3_

  - [x] 9.3 Write integration tests for MySQL data layer
    - Test full migration run creates all 15 tables
    - Test projector write path (insert + upsert) through `Database.transaction()`
    - Test read path through `Database.use()` with Drizzle query builder
    - Test `close()` drains pool
    - _Requirements: 4.1, 4.2, 4.3, 6.1, 9.1_

- [x] 10. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Checkpoints ensure incremental validation
- Property tests validate universal correctness properties from the design document
- Unit tests validate specific examples and edge cases
- The codegen script (`script/generate-mysql-schema.ts`) replaces manual schema creation — upstream schema changes only require re-running the script
- Generated MySQL schema files live in `src/ha/db/generated/` and are committed to git
- Schema resolver in `src/storage/schema/` bridges the two backends
- The existing `opencode_kv` table and `MysqlStorageAdapter` are never touched
- Run `bun typecheck` from `packages/opencode` to verify compilation
- Run `bun test` from `packages/opencode` to execute tests

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.1"] },
    { "id": 2, "tasks": ["1.4", "1.5", "1.6", "2.2"] },
    { "id": 3, "tasks": ["4.1", "5.1"] },
    { "id": 4, "tasks": ["4.2", "5.2"] },
    { "id": 5, "tasks": ["5.3", "5.4", "6.1"] },
    { "id": 6, "tasks": ["6.2", "6.3"] },
    { "id": 7, "tasks": ["6.4", "6.5", "6.6", "8.1"] },
    { "id": 8, "tasks": ["8.2", "9.1", "9.2"] },
    { "id": 9, "tasks": ["9.3"] }
  ]
}
```
