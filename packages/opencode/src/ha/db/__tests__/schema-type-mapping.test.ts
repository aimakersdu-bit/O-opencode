import { describe, expect, test } from "bun:test"
import * as fc from "fast-check"
import { getTableColumns } from "drizzle-orm"
import { getTableConfig as getSqliteTableConfig } from "drizzle-orm/sqlite-core"
import { getTableConfig as getMysqlTableConfig } from "drizzle-orm/mysql-core"

// SQLite source schemas
import {
  SessionTable as SqliteSession,
  MessageTable as SqliteMessage,
  PartTable as SqlitePart,
  TodoTable as SqliteTodo,
  SessionMessageTable as SqliteSessionMessage,
  PermissionTable as SqlitePermission,
} from "../../../session/session.sql"
import {
  AccountTable as SqliteAccount,
  AccountStateTable as SqliteAccountState,
  ControlAccountTable as SqliteControlAccount,
} from "../../../account/account.sql"
import { ProjectTable as SqliteProject } from "../../../project/project.sql"
import { WorkspaceTable as SqliteWorkspace } from "../../../control-plane/workspace.sql"
import { SessionShareTable as SqliteSessionShare } from "../../../share/share.sql"
import { EventSequenceTable as SqliteEventSequence, EventTable as SqliteEvent } from "../../../sync/event.sql"
import { DataMigrationTable as SqliteDataMigration } from "../../../data-migration.sql"

// MySQL generated schemas
import {
  SessionTable as MysqlSession,
  MessageTable as MysqlMessage,
  PartTable as MysqlPart,
  TodoTable as MysqlTodo,
  SessionMessageTable as MysqlSessionMessage,
  PermissionTable as MysqlPermission,
} from "../generated/session.mysql.sql"
import {
  AccountTable as MysqlAccount,
  AccountStateTable as MysqlAccountState,
  ControlAccountTable as MysqlControlAccount,
} from "../generated/account.mysql.sql"
import { ProjectTable as MysqlProject } from "../generated/project.mysql.sql"
import { WorkspaceTable as MysqlWorkspace } from "../generated/workspace.mysql.sql"
import { SessionShareTable as MysqlSessionShare } from "../generated/share.mysql.sql"
import { EventSequenceTable as MysqlEventSequence, EventTable as MysqlEvent } from "../generated/event.mysql.sql"
import { DataMigrationTable as MysqlDataMigration } from "../generated/data-migration.mysql.sql"

/**
 * Feature: mysql-data-layer-migration, Property 2: Schema type mapping correctness
 * Validates: Requirements 3.2, 3.3, 3.4, 11.2
 */
describe("Property 2: Schema type mapping correctness", () => {
  // All table pairs: [sqlite, mysql, tableName]
  const tablePairs = [
    { sqlite: SqliteSession, mysql: MysqlSession, name: "session" },
    { sqlite: SqliteMessage, mysql: MysqlMessage, name: "message" },
    { sqlite: SqlitePart, mysql: MysqlPart, name: "part" },
    { sqlite: SqliteTodo, mysql: MysqlTodo, name: "todo" },
    { sqlite: SqliteSessionMessage, mysql: MysqlSessionMessage, name: "session_message" },
    { sqlite: SqlitePermission, mysql: MysqlPermission, name: "permission" },
    { sqlite: SqliteAccount, mysql: MysqlAccount, name: "account" },
    { sqlite: SqliteAccountState, mysql: MysqlAccountState, name: "account_state" },
    { sqlite: SqliteControlAccount, mysql: MysqlControlAccount, name: "control_account" },
    { sqlite: SqliteProject, mysql: MysqlProject, name: "project" },
    { sqlite: SqliteWorkspace, mysql: MysqlWorkspace, name: "workspace" },
    { sqlite: SqliteSessionShare, mysql: MysqlSessionShare, name: "session_share" },
    { sqlite: SqliteEventSequence, mysql: MysqlEventSequence, name: "event_sequence" },
    { sqlite: SqliteEvent, mysql: MysqlEvent, name: "event" },
    { sqlite: SqliteDataMigration, mysql: MysqlDataMigration, name: "data_migration" },
  ] as const

  interface ColumnMapping {
    tableName: string
    columnName: string
    sqliteColumnType: string
    mysqlColumnType: string
    isPrimaryKey: boolean
    isIndexed: boolean
    isForeignKey: boolean
  }

  function getColumnMappings(): ColumnMapping[] {
    const mappings: ColumnMapping[] = []

    for (const pair of tablePairs) {
      const sqliteCols = getTableColumns(pair.sqlite)
      const mysqlCols = getTableColumns(pair.mysql)
      const sqliteConfig = getSqliteTableConfig(pair.sqlite as any)
      const mysqlConfig = getMysqlTableConfig(pair.mysql as any)

      // Determine which columns are indexed in the MySQL schema
      const indexedColumns = new Set<string>()
      for (const idx of mysqlConfig.indexes) {
        for (const col of idx.config.columns) {
          if ("name" in col) indexedColumns.add(col.name)
        }
      }

      // Determine primary key columns
      const pkColumns = new Set<string>()
      for (const [colName, col] of Object.entries(mysqlCols)) {
        if ((col as any).primary) pkColumns.add(colName)
      }
      if (mysqlConfig.primaryKeys) {
        for (const pk of mysqlConfig.primaryKeys) {
          for (const col of pk.columns) {
            pkColumns.add(col.name)
          }
        }
      }

      // Determine FK columns from SQLite config
      const fkColumns = new Set<string>()
      for (const fk of sqliteConfig.foreignKeys) {
        for (const col of fk.reference().columns) {
          fkColumns.add((col as any).name)
        }
      }

      for (const [colName, sqliteCol] of Object.entries(sqliteCols)) {
        const mysqlCol = (mysqlCols as any)[colName]
        if (!mysqlCol) continue

        mappings.push({
          tableName: pair.name,
          columnName: colName,
          sqliteColumnType: (sqliteCol as any).columnType as string,
          mysqlColumnType: (mysqlCol as any).columnType as string,
          isPrimaryKey: pkColumns.has(colName),
          isIndexed: indexedColumns.has(colName),
          isForeignKey: fkColumns.has(colName),
        })
      }
    }

    return mappings
  }

  const allMappings = getColumnMappings()

  test("text({ mode: 'json' }) maps to json()", () => {
    // In drizzle-orm, text({ mode: "json" }) has columnType "SQLiteTextJson"
    const jsonColumns = allMappings.filter((m) => m.sqliteColumnType === "SQLiteTextJson")

    expect(jsonColumns.length).toBeGreaterThan(0)

    fc.assert(
      fc.property(
        fc.constantFrom(...jsonColumns),
        (mapping) => {
          expect(mapping.mysqlColumnType).toBe("MySqlJson")
        },
      ),
      { numRuns: Math.min(100, jsonColumns.length * 10) },
    )
  })

  test("integer() timestamps (time_ prefix) map to bigint({ mode: 'number' })", () => {
    const timestampColumns = allMappings.filter(
      (m) => m.sqliteColumnType === "SQLiteInteger" && m.columnName.startsWith("time_"),
    )

    expect(timestampColumns.length).toBeGreaterThan(0)

    // bigint({ mode: "number" }) has columnType "MySqlBigInt53"
    fc.assert(
      fc.property(
        fc.constantFrom(...timestampColumns),
        (mapping) => {
          expect(mapping.mysqlColumnType).toBe("MySqlBigInt53")
        },
      ),
      { numRuns: Math.min(100, timestampColumns.length * 10) },
    )
  })

  test("text() that is PK, indexed, or FK maps to varchar(length)", () => {
    const varcharColumns = allMappings.filter(
      (m) =>
        m.sqliteColumnType === "SQLiteText" &&
        (m.isPrimaryKey || m.isIndexed || m.isForeignKey),
    )

    expect(varcharColumns.length).toBeGreaterThan(0)

    fc.assert(
      fc.property(
        fc.constantFrom(...varcharColumns),
        (mapping) => {
          expect(mapping.mysqlColumnType).toBe("MySqlVarChar")
        },
      ),
      { numRuns: Math.min(100, varcharColumns.length * 10) },
    )
  })

  test("text() unindexed (non-json, non-PK, non-indexed, non-FK) maps to text()", () => {
    const unindexedTextColumns = allMappings.filter(
      (m) =>
        m.sqliteColumnType === "SQLiteText" &&
        !m.isPrimaryKey &&
        !m.isIndexed &&
        !m.isForeignKey,
    )

    expect(unindexedTextColumns.length).toBeGreaterThan(0)

    fc.assert(
      fc.property(
        fc.constantFrom(...unindexedTextColumns),
        (mapping) => {
          expect(mapping.mysqlColumnType).toBe("MySqlText")
        },
      ),
      { numRuns: Math.min(100, unindexedTextColumns.length * 10) },
    )
  })

  test("integer({ mode: 'boolean' }) maps to boolean()", () => {
    // In drizzle-orm, integer({ mode: "boolean" }) has columnType "SQLiteBoolean"
    const booleanColumns = allMappings.filter((m) => m.sqliteColumnType === "SQLiteBoolean")

    expect(booleanColumns.length).toBeGreaterThan(0)

    fc.assert(
      fc.property(
        fc.constantFrom(...booleanColumns),
        (mapping) => {
          expect(mapping.mysqlColumnType).toBe("MySqlBoolean")
        },
      ),
      { numRuns: Math.min(100, booleanColumns.length * 10) },
    )
  })

  test("integer() counters (non-timestamp, non-boolean) map to int()", () => {
    const counterColumns = allMappings.filter(
      (m) =>
        m.sqliteColumnType === "SQLiteInteger" &&
        !m.columnName.startsWith("time_"),
    )

    expect(counterColumns.length).toBeGreaterThan(0)

    fc.assert(
      fc.property(
        fc.constantFrom(...counterColumns),
        (mapping) => {
          expect(mapping.mysqlColumnType).toBe("MySqlInt")
        },
      ),
      { numRuns: Math.min(100, counterColumns.length * 10) },
    )
  })

  test("random selection of columns across all tables verifies type mapping rules", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...allMappings),
        (mapping) => {
          if (mapping.sqliteColumnType === "SQLiteTextJson") {
            // Rule: text({ mode: "json" }) → json()
            expect(mapping.mysqlColumnType).toBe("MySqlJson")
          } else if (mapping.sqliteColumnType === "SQLiteBoolean") {
            // Rule: integer({ mode: "boolean" }) → boolean()
            expect(mapping.mysqlColumnType).toBe("MySqlBoolean")
          } else if (
            mapping.sqliteColumnType === "SQLiteInteger" &&
            mapping.columnName.startsWith("time_")
          ) {
            // Rule: integer() with time_ prefix → bigint({ mode: "number" })
            expect(mapping.mysqlColumnType).toBe("MySqlBigInt53")
          } else if (
            mapping.sqliteColumnType === "SQLiteText" &&
            (mapping.isPrimaryKey || mapping.isIndexed || mapping.isForeignKey)
          ) {
            // Rule: text() PK, indexed, or FK → varchar(length)
            expect(mapping.mysqlColumnType).toBe("MySqlVarChar")
          } else if (
            mapping.sqliteColumnType === "SQLiteText" &&
            !mapping.isPrimaryKey &&
            !mapping.isIndexed &&
            !mapping.isForeignKey
          ) {
            // Rule: text() unindexed → text()
            expect(mapping.mysqlColumnType).toBe("MySqlText")
          } else if (
            mapping.sqliteColumnType === "SQLiteInteger" &&
            !mapping.columnName.startsWith("time_")
          ) {
            // Rule: integer() counters → int()
            expect(mapping.mysqlColumnType).toBe("MySqlInt")
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})
