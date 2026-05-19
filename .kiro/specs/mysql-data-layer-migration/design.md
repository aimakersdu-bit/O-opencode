# Design Document: MySQL Data Layer Migration

## Overview

This design replaces the SQLite-only persistence layer with a backend-agnostic data layer that selects MySQL or SQLite at startup based on the `OPENCODE_STORAGE_MYSQL_URL` environment variable. The existing `Database.use()`, `Database.transaction()`, and `Database.effect()` APIs remain unchanged — projectors and read code require zero modifications.

The approach:
1. A codegen script reads all `*.sql.ts` files and automatically generates MySQL equivalents (`*.mysql.sql.ts`)
2. Export unified table references that resolve to the active backend's schema at runtime
3. Modify `src/storage/db.ts` to delegate to either the existing SQLite adapter or a new MySQL adapter
4. Provide a MySQL-specific migration system that creates tables on first startup
5. Keep the existing `opencode_kv` table and its `MysqlStorageAdapter` connection pool completely separate

**Key constraint**: The `#db` package.json import map (`"bun": "./src/storage/db.bun.ts"`) continues to resolve the SQLite adapter. The MySQL adapter is loaded conditionally inside `db.ts` when the env var is present.

## Architecture

```mermaid
graph TD
    subgraph "Application Layer"
        P[Projectors / Read Code]
    end

    subgraph "Database Module (src/storage/db.ts)"
        USE["use()"]
        TX["transaction()"]
        EFF["effect()"]
        SEL{{"OPENCODE_STORAGE_MYSQL_URL?"}}
    end

    subgraph "SQLite Path"
        SQLITE_INIT["#db (db.bun.ts)"]
        SQLITE_DRZ["drizzle/bun-sqlite"]
        SQLITE_FILE["opencode.db"]
    end

    subgraph "MySQL Path"
        MYSQL_INIT["src/ha/db/db.mysql.ts"]
        MYSQL_DRZ["drizzle/mysql2"]
        MYSQL_POOL["mysql2 pool"]
        MYSQL_DB[("MySQL Server")]
    end

    subgraph "Schema Layer"
        S_SQLITE["*.sql.ts (sqliteTable)"]
        S_CODEGEN["script/generate-mysql-schema.ts"]
        S_MYSQL["generated/*.mysql.sql.ts"]
        S_UNIFIED["schema/index.ts (runtime resolver)"]
    end

    P --> USE
    P --> TX
    P --> EFF
    USE --> SEL
    TX --> SEL
    SEL -->|absent| SQLITE_INIT
    SEL -->|present| MYSQL_INIT
    SQLITE_INIT --> SQLITE_DRZ --> SQLITE_FILE
    MYSQL_INIT --> MYSQL_DRZ --> MYSQL_POOL --> MYSQL_DB

    P --> S_UNIFIED
    S_UNIFIED --> S_SQLITE
    S_UNIFIED --> S_MYSQL
    S_CODEGEN -->|generates| S_MYSQL
    S_SQLITE -->|input to| S_CODEGEN
```

### Design Decisions

1. **Conditional dynamic import over package.json import map**: The `#db` alias stays as-is for SQLite. MySQL is loaded via `await import("./ha/db/db.mysql")` inside `db.ts` when the env var is detected. This avoids touching the upstream `package.json` imports and keeps mysql2 out of the SQLite bundle path.

2. **Codegen over manual dual schemas**: A script (`script/generate-mysql-schema.ts`) reads all `*.sql.ts` files using TypeScript AST parsing, and generates `*.mysql.sql.ts` equivalents automatically. This means upstream schema changes only require re-running the codegen script — zero manual MySQL schema maintenance. The generated files live in `src/ha/db/generated/` and are committed to git so the build doesn't depend on the script at runtime.

3. **Async initialization with lazy singleton**: The `Client` lazy must become async-capable since `mysql2/promise` pool creation and initial connectivity check are async. We wrap the lazy in a `Promise<Client>` that resolves once on first access.

4. **Transaction semantics**: SQLite uses synchronous `db.transaction()` with `behavior: "immediate"`. MySQL uses `connection.beginTransaction()` / `commit()` / `rollback()`. The `Database.transaction()` API becomes async-aware internally but the callback signature stays synchronous for projectors (MySQL adapter awaits the connection acquisition, then runs the sync callback within the transaction).

## Components and Interfaces

### 1. Codegen Script (`script/generate-mysql-schema.ts`)

```typescript
// script/generate-mysql-schema.ts
// Run: bun run script/generate-mysql-schema.ts
// When: after pulling upstream changes that modify any *.sql.ts file

// Input:  glob src/**/*.sql.ts (excluding *.mysql.sql.ts, generated/, node_modules)
// Output: src/ha/db/generated/*.mysql.sql.ts + src/ha/db/generated/index.ts
```

The script uses TypeScript compiler API or regex-based parsing to:
- Find all `sqliteTable(...)` calls in source schema files
- Map column types according to the type mapping table (see Data Models)
- Preserve indexes, foreign keys, composite primary keys, and `onDelete` behavior
- Output `mysqlTable(...)` equivalents in `src/ha/db/generated/`
- Generate a barrel `index.ts` that re-exports all generated tables

Properties:
- **Idempotent**: running the script multiple times produces identical output
- **Deterministic**: same input always produces same output (sorted, stable formatting)
- **No runtime dependency**: generated files are committed to git; the build never runs the script

### 2. MySQL Adapter (`src/ha/db/db.mysql.ts`)

```typescript
export namespace MysqlDb {
  export interface Config {
    readonly url: string
    readonly readReplicaUrl?: string
    readonly connectionLimit?: number
    readonly connectTimeout?: number
  }

  /** Creates and returns a Drizzle MySQL instance with pool */
  export async function init(config: Config): Promise<MySql2Database>

  /** Drains the pool and closes all connections */
  export async function close(): Promise<void>
}
```

Responsibilities:
- Dynamic `import("mysql2/promise")` — only loaded when MySQL is configured
- Creates primary pool (limit 10, timeout 10s, `waitForConnections: true`)
- Optionally creates read replica pool
- Verifies connectivity by executing `SELECT 1` on init
- Wraps pool in `drizzle(pool)` from `drizzle-orm/mysql2`
- Exposes `close()` for graceful shutdown

### 3. Modified Database Module (`src/storage/db.ts`)

The module gains a backend discriminator:

```typescript
// New: backend type union
export type Backend = "sqlite" | "mysql"

// New: resolved at module load time
export const backend: Backend = process.env.OPENCODE_STORAGE_MYSQL_URL ? "mysql" : "sqlite"

// Client becomes a union type
export type Client = SQLiteBunDatabase | MySql2Database

// Existing lazy changes to async init for MySQL
export const Client = lazy(async () => {
  if (backend === "mysql") {
    const { MysqlDb } = await import("./ha/db/db.mysql")
    return MysqlDb.init({
      url: process.env.OPENCODE_STORAGE_MYSQL_URL!,
      readReplicaUrl: process.env.OPENCODE_STORAGE_READ_REPLICA_URL,
    })
  }
  // SQLite path unchanged
  const db = init(Path)
  // ... PRAGMAs, migrations ...
  return db
})
```

**Transaction API for MySQL**:

```typescript
export function transaction<T>(
  callback: (tx: TxOrDb) => NotPromise<T>,
  options?: { behavior?: "deferred" | "immediate" | "exclusive" },
): NotPromise<T> {
  // If already inside a transaction context, reuse it (nesting)
  const existing = ctx.tryUse()
  if (existing) return callback(existing.tx)

  if (backend === "sqlite") {
    // Existing synchronous SQLite transaction logic
    const effects: (() => void | Promise<void>)[] = []
    const txCallback = InstanceState.bind((tx: TxOrDb) =>
      ctx.provide({ tx, effects }, () => callback(tx))
    )
    const result = Client().transaction(txCallback, { behavior: options?.behavior })
    for (const effect of effects) effect()
    return result as NotPromise<T>
  }

  // MySQL: synchronous callback within pre-acquired transaction
  const effects: (() => void | Promise<void>)[] = []
  const result = mysqlTransaction((tx) =>
    ctx.provide({ tx, effects }, () => callback(tx))
  )
  for (const effect of effects) effect()
  return result as NotPromise<T>
}
```

### 4. Schema Resolver (`src/storage/schema/index.ts`)

```typescript
// src/storage/schema/index.ts
export const tables = process.env.OPENCODE_STORAGE_MYSQL_URL
  ? await import("../../ha/db/generated")
  : await import("./sqlite")
```

Projectors import from this barrel instead of directly from `*.sql.ts` files.

### 5. Codegen Script Design

**Input**: `glob src/**/*.sql.ts` (excluding `*.mysql.sql.ts`, `src/ha/db/generated/`, and `node_modules`)

**Output**: `src/ha/db/generated/*.mysql.sql.ts` + `src/ha/db/generated/index.ts`

**Type Mapping Rules** (applied by the codegen script):

| SQLite Source | MySQL Generated | Condition |
|---|---|---|
| `text().primaryKey()` | `varchar({ length: 36 }).primaryKey()` | Column is a primary key |
| `text()` (indexed or FK) | `varchar({ length: 255 })` | Column appears in an index or FK |
| `text()` (unindexed) | `text()` | Large unindexed text data |
| `text({ mode: "json" })` | `json()` | JSON mode specified |
| `integer()` (timestamp) | `bigint({ mode: "number" })` | Column name contains `time_` prefix |
| `integer()` (counter) | `int()` | Numeric counters (e.g., `summary_additions`) |
| `integer({ mode: "boolean" })` | `boolean()` | Boolean mode specified |

**Heuristics for distinguishing timestamp vs counter integers**:
- Columns named `time_*` → `bigint({ mode: "number" })`
- Columns named `summary_*`, `position`, or other counters → `int()`

**Preservation rules**:
- All `index(...)` declarations are preserved with identical names and column references
- All `.references(() => Table.col, { onDelete: "..." })` are preserved
- All `primaryKey({ columns: [...] })` composite PKs are preserved
- All `.$type<>()` annotations are preserved on generated columns
- All `.$default()` and `.$onUpdate()` are preserved (with MySQL-compatible implementations)

**Script behavior**:
- Reads each source file, extracts table definitions
- Groups output by source file name (e.g., `session.sql.ts` → `session.mysql.sql.ts`)
- Generates proper import statements for `drizzle-orm/mysql-core`
- Generates cross-file references (e.g., FK from SessionTable to ProjectTable)
- Writes barrel `index.ts` that re-exports all tables from all generated files

**CI check**: A workflow step runs `bun run script/generate-mysql-schema.ts` and verifies `git diff --exit-code src/ha/db/generated/` — if there's a diff, the check fails, indicating someone changed a schema without re-running codegen.

### 6. MySQL Schema Files (Generated)

The codegen script produces files like:

```typescript
// src/ha/db/generated/session.mysql.sql.ts (AUTO-GENERATED — do not edit manually)
import { mysqlTable, varchar, bigint, json, int, text, index, primaryKey } from "drizzle-orm/mysql-core"
import { ProjectTable } from "./project.mysql.sql"

export const SessionTable = mysqlTable(
  "session",
  {
    id: varchar({ length: 36 }).$type<SessionID>().primaryKey(),
    project_id: varchar({ length: 36 })
      .$type<ProjectID>()
      .notNull()
      .references(() => ProjectTable.id, { onDelete: "cascade" }),
    workspace_id: varchar({ length: 36 }).$type<WorkspaceID>(),
    parent_id: varchar({ length: 36 }).$type<SessionID>(),
    slug: varchar({ length: 255 }).notNull(),
    directory: text().notNull(),
    path: text(),
    title: varchar({ length: 512 }).notNull(),
    version: varchar({ length: 32 }).notNull(),
    share_url: text(),
    summary_additions: int(),
    summary_deletions: int(),
    summary_files: int(),
    summary_diffs: json().$type<Snapshot.FileDiff[]>(),
    revert: json(),
    permission: json(),
    agent: varchar({ length: 255 }),
    model: json(),
    time_created: bigint({ mode: "number" }).notNull(),
    time_updated: bigint({ mode: "number" }).notNull(),
    time_compacting: bigint({ mode: "number" }),
    time_archived: bigint({ mode: "number" }),
  },
  (table) => [
    index("session_project_idx").on(table.project_id),
    index("session_workspace_idx").on(table.workspace_id),
    index("session_parent_idx").on(table.parent_id),
  ],
)
```

### 7. MySQL Migration System (`src/ha/db/migrations/`)

```
src/ha/db/migrations/
├── 0001_initial/
│   └── migration.sql        # CREATE TABLE statements for all 15 tables
├── meta/
│   └── _journal.json        # Drizzle migration journal (MySQL dialect)
```

The migration runner:

```typescript
// src/ha/db/migrate.ts
export namespace MysqlMigrate {
  export async function apply(db: MySql2Database): Promise<void> {
    // Uses drizzle-orm/mysql2/migrator
    await migrate(db, { migrationsFolder: path.join(import.meta.dirname, "migrations") })
  }
}
```

Drizzle's MySQL migrator handles:
- Creating a `__drizzle_migrations` metadata table
- Tracking applied migrations by hash
- Applying pending migrations in order
- The migration SQL explicitly excludes any reference to `opencode_kv`

### 8. `onConflictDoUpdate` Handling

Drizzle ORM's MySQL dialect natively supports `.onDuplicateKeyUpdate()` which is the MySQL equivalent of SQLite's `.onConflictDoUpdate()`. The unified schema approach means projectors use the same Drizzle query builder API — Drizzle generates the correct SQL dialect automatically.

For the schema resolver to work transparently:
- SQLite projectors call `.onConflictDoUpdate({ target, set })`
- MySQL projectors call `.onDuplicateKeyUpdate({ set })`

Since the API differs slightly, we provide a helper:

```typescript
// src/storage/upsert.ts
export function upsert<T extends Table>(db: TxOrDb, table: T) {
  if (backend === "sqlite") {
    return db.insert(table) // .onConflictDoUpdate() available
  }
  return db.insert(table) // .onDuplicateKeyUpdate() available
}
```

**Preferred approach**: Since Drizzle's type system distinguishes SQLite and MySQL tables, and projectors already use the table reference directly, the simplest path is to keep projector code using `.onConflictDoUpdate()` for SQLite tables and `.onDuplicateKeyUpdate()` for MySQL tables. The schema resolver ensures the correct table type is used, so Drizzle's type system guides the correct upsert method.

### 9. Connection Pool Lifecycle

```mermaid
sequenceDiagram
    participant App as Application
    participant DB as Database Module
    participant Pool as mysql2 Pool
    participant MySQL as MySQL Server

    App->>DB: First use()/transaction() call
    DB->>Pool: createPool(url, opts)
    Pool->>MySQL: Establish connections
    MySQL-->>Pool: Connected
    Pool-->>DB: Pool ready
    DB->>Pool: SELECT 1 (health check)
    Pool-->>DB: OK
    Note over DB: Client singleton resolved

    App->>DB: use(callback)
    DB->>Pool: getConnection()
    Pool-->>DB: connection
    DB->>MySQL: Query
    MySQL-->>DB: Result
    DB->>Pool: connection.release()

    App->>DB: close()
    DB->>Pool: pool.end()
    Pool->>MySQL: Close all connections
    Note over Pool: Pool drained
```

## Data Models

### Type Mapping (SQLite → MySQL)

| SQLite Type | MySQL Type | Usage |
|---|---|---|
| `text().primaryKey()` | `varchar({ length: 36 }).primaryKey()` | IDs (UUIDs/ULIDs) |
| `text().notNull()` (indexed) | `varchar({ length: 255 }).notNull()` | Indexed string columns |
| `text().notNull()` (unindexed) | `text().notNull()` | Large text (paths, URLs) |
| `text({ mode: "json" })` | `json()` | JSON data columns |
| `integer()` (timestamps) | `bigint({ mode: "number" })` | Unix ms timestamps |
| `integer()` (counters) | `int()` | Numeric counters |
| `integer({ mode: "boolean" })` | `boolean()` | Boolean flags |

### Table Inventory (15 tables)

| # | Table Name | Schema File | PK Type | Has JSON | Has FK |
|---|---|---|---|---|---|
| 1 | session | session.sql.ts | text (ID) | ✓ | project_id |
| 2 | message | session.sql.ts | text (ID) | ✓ | session_id |
| 3 | part | session.sql.ts | text (ID) | ✓ | message_id, session_id |
| 4 | todo | session.sql.ts | composite | ✗ | session_id |
| 5 | session_message | session.sql.ts | text (ID) | ✓ | session_id |
| 6 | permission | session.sql.ts | text (project_id) | ✓ | project_id |
| 7 | account | account.sql.ts | text (ID) | ✗ | — |
| 8 | account_state | account.sql.ts | integer | ✗ | account_id |
| 9 | control_account | account.sql.ts | composite | ✗ | — |
| 10 | project | project.sql.ts | text (ID) | ✓ | — |
| 11 | workspace | workspace.sql.ts | text (ID) | ✓ | project_id |
| 12 | session_share | share.sql.ts | text (session_id) | ✗ | session_id |
| 13 | event_sequence | event.sql.ts | text | ✗ | — |
| 14 | event | event.sql.ts | text (ID) | ✓ | aggregate_id |
| 15 | data_migration | data-migration.sql.ts | text | ✗ | — |

### Module Structure

```
packages/opencode/
├── script/
│   └── generate-mysql-schema.ts    # NEW: codegen script
├── src/
│   ├── storage/
│   │   ├── db.ts                   # Modified: backend selection
│   │   ├── db.bun.ts              # Unchanged
│   │   ├── schema.sql.ts          # Unchanged
│   │   └── schema/
│   │       ├── index.ts           # NEW: runtime resolver
│   │       └── sqlite.ts          # NEW: re-exports all sqliteTable refs
│   └── ha/
│       └── db/
│           ├── db.mysql.ts        # NEW: MySQL adapter
│           ├── migrate.ts         # NEW: migration runner
│           ├── generated/         # NEW: codegen output (committed to git)
│           │   ├── session.mysql.sql.ts
│           │   ├── account.mysql.sql.ts
│           │   ├── project.mysql.sql.ts
│           │   ├── workspace.mysql.sql.ts
│           │   ├── share.mysql.sql.ts
│           │   ├── event.mysql.sql.ts
│           │   ├── data-migration.mysql.sql.ts
│           │   └── index.ts       # barrel export
│           └── migrations/
│               ├── 0001_initial/
│               │   └── migration.sql
│               └── meta/
│                   └── _journal.json
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Backend selection is deterministic

*For any* value (or absence) of `OPENCODE_STORAGE_MYSQL_URL`, the Database Module SHALL select MySQL when the variable is a non-empty string, and SQLite otherwise, and this selection SHALL remain constant for the lifetime of the process.

**Validates: Requirements 1.1, 1.2, 1.3**

### Property 2: Schema type mapping correctness

*For any* SQLite table definition, the codegen-generated MySQL table definition SHALL map `text({ mode: "json" })` to `json()`, `integer()` timestamp columns to `bigint({ mode: "number" })`, and indexed/PK `text()` columns to `varchar(length)` while unindexed large text columns remain `text()`.

**Validates: Requirements 3.2, 3.3, 3.4**

### Property 3: Schema structural equivalence

*For any* SQLite table definition with foreign keys, indexes, composite primary keys, or `onDelete` cascade behavior, the codegen-generated MySQL table definition SHALL declare equivalent constraints with matching semantics.

**Validates: Requirements 3.5, 3.6**

### Property 4: Transaction rollback on error

*For any* error thrown inside a `Database.transaction()` callback on the MySQL backend, the transaction SHALL be rolled back (no partial writes persisted) and the original error SHALL be re-thrown to the caller.

**Validates: Requirements 4.4**

### Property 5: Upsert idempotence

*For any* valid row data and table with a unique constraint on the conflict target, calling insert with conflict resolution twice with the same primary key SHALL result in exactly one row in the table with the values from the `set` clause of the second call.

**Validates: Requirements 5.1, 5.3**

### Property 6: Migration ordering

*For any* set of migration files, the Migration System SHALL apply them in strictly ascending timestamp order, and the metadata table SHALL reflect the exact set of applied migrations.

**Validates: Requirements 6.3**

### Property 7: Migration scripts never reference opencode_kv

*For any* migration file in the MySQL migrations directory, the SQL content SHALL NOT contain the string `opencode_kv` in any CREATE, ALTER, DROP, INSERT, UPDATE, or DELETE statement.

**Validates: Requirements 8.1, 8.2**

### Property 8: Connection release on error

*For any* query or transaction that fails with an error on the MySQL backend, the connection SHALL be released back to the pool, and the pool's available connection count SHALL not decrease permanently.

**Validates: Requirements 9.3**

### Property 9: Codegen idempotence

*For any* set of input `*.sql.ts` files, running the codegen script twice in succession SHALL produce byte-identical output files.

**Validates: Requirements 11.4**

## Error Handling

| Scenario | Behavior |
|---|---|
| `OPENCODE_STORAGE_MYSQL_URL` set but unreachable | `MysqlDb.init()` throws `Error("MySQL connection failed: <detail>")` during first `Client` access. Process exits. |
| Connection lost mid-query | mysql2 pool detects broken connection, removes it, and throws. Caller receives the error. Pool creates a replacement connection on next request. |
| Transaction callback throws | MySQL: `ROLLBACK` executed, error re-thrown. SQLite: unchanged behavior (automatic rollback). |
| Pool exhausted (all 10 connections busy) | `waitForConnections: true` causes the request to queue. If `connectTimeout` (10s) expires, throws timeout error. |
| Migration SQL fails | Transaction rolled back for that migration. Error thrown with migration name and SQL error detail. Subsequent migrations not attempted. |
| Stale connection in pool | mysql2's `enableKeepAlive: true` and `idleTimeout` detect stale connections. Pool removes them and creates fresh ones on demand. |
| Codegen script finds no `*.sql.ts` files | Script exits with error message listing the glob pattern and search directory. |
| Codegen script encounters unparseable schema | Script logs a warning for the file and continues processing remaining files. Exit code 1 if any file failed. |

**No try/catch in application code**: Errors propagate naturally. The MySQL adapter uses mysql2's promise API which rejects on failure. The `Database.transaction()` wrapper handles rollback internally using the pool connection's transaction methods.

## Testing Strategy

### Unit Tests (Example-Based)

- Backend selection: verify MySQL selected when env var present, SQLite when absent
- Singleton behavior: verify `Client` resolves to same instance on repeated access
- Dynamic import: verify mysql2 is not loaded when SQLite backend is active
- Nested transactions: verify inner `transaction()` reuses outer context
- `close()`: verify pool is drained on MySQL, SQLite connection closed on SQLite
- Read replica: verify separate pool created when `OPENCODE_STORAGE_READ_REPLICA_URL` is set
- Codegen output: verify generated files match expected structure for a known input

### Property-Based Tests

Property-based testing library: **fast-check** (TypeScript, already compatible with Bun test runner)

Configuration: minimum 100 iterations per property test.

Each property test tagged with: `Feature: mysql-data-layer-migration, Property {N}: {title}`

| Property | Generator Strategy |
|---|---|
| P1: Backend selection | Generate random strings (including empty, whitespace, valid URLs) for env var |
| P2: Schema type mapping | Enumerate all columns across all 15 tables, verify type mapping rules |
| P4: Transaction rollback | Generate random insert data, throw random errors mid-transaction, verify no partial writes |
| P5: Upsert idempotence | Generate random row data, insert twice with same PK, verify single row with correct values |
| P6: Migration ordering | Generate random sets of timestamped migration files, verify application order |
| P7: No opencode_kv reference | Generate/enumerate all migration SQL files, verify absence of opencode_kv |
| P8: Connection release | Generate random queries that fail, verify pool connection count is stable |
| P9: Codegen idempotence | Run codegen twice on same input, verify byte-identical output |

### Integration Tests

- Full migration run against a real MySQL instance (Docker)
- All 15 tables created with correct structure
- Projector write path: insert + upsert through `Database.transaction()`
- Read path: `Database.use()` with Drizzle query builder
- Concurrent access: multiple transactions on same aggregate
- Graceful shutdown: verify pool drains on `close()`

### Smoke Tests

- Pool configuration values match expected defaults (limit 10, timeout 10s)
- SQLite PRAGMAs still applied when using SQLite backend
- Migration directories exist for both backends
- File locations match module structure spec
- Generated files are up-to-date (CI check)
