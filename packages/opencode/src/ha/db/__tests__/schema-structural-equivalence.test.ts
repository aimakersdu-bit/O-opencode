import { describe, expect, test } from "bun:test"
import * as fc from "fast-check"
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
 * Feature: mysql-data-layer-migration, Property 3: Schema structural equivalence
 * Validates: Requirements 3.5, 3.6, 11.3
 *
 * For each SQLite table with FKs, indexes, composite PKs, or onDelete cascade,
 * verify the codegen-generated MySQL equivalent declares matching constraints.
 */
describe("Property 3: Schema structural equivalence", () => {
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

  // Build structural info for each table pair
  interface IndexInfo {
    name: string
    columns: string[]
  }

  interface ForeignKeyInfo {
    columns: string[]
    targetTable: string
    targetColumns: string[]
    onDelete: string | undefined
  }

  interface CompositeKeyInfo {
    columns: string[]
  }

  interface TableStructure {
    tableName: string
    indexes: IndexInfo[]
    foreignKeys: ForeignKeyInfo[]
    compositePrimaryKeys: CompositeKeyInfo[]
  }

  function getSqliteStructure(table: any): TableStructure {
    const config = getSqliteTableConfig(table)
    return {
      tableName: config.name,
      indexes: config.indexes.map((idx) => ({
        name: idx.config.name!,
        columns: idx.config.columns.map((col: any) => col.name),
      })),
      foreignKeys: config.foreignKeys.map((fk) => ({
        columns: fk.reference().columns.map((col: any) => col.name),
        targetTable: (fk.reference().foreignTable as any)[Symbol.for("drizzle:Name")] ?? getMysqlTableName(fk.reference().foreignTable),
        targetColumns: fk.reference().foreignColumns.map((col: any) => col.name),
        onDelete: fk.onDelete,
      })),
      compositePrimaryKeys: config.primaryKeys.map((pk) => ({
        columns: pk.columns.map((col: any) => col.name),
      })),
    }
  }

  function getMysqlTableName(table: any): string {
    const config = getMysqlTableConfig(table)
    return config.name
  }

  function getMysqlStructure(table: any): TableStructure {
    const config = getMysqlTableConfig(table)
    return {
      tableName: config.name,
      indexes: config.indexes.map((idx) => ({
        name: idx.config.name!,
        columns: idx.config.columns.map((col: any) => col.name),
      })),
      foreignKeys: config.foreignKeys.map((fk) => ({
        columns: fk.reference().columns.map((col: any) => col.name),
        targetTable: (fk.reference().foreignTable as any)[Symbol.for("drizzle:Name")] ?? getMysqlTableName(fk.reference().foreignTable),
        targetColumns: fk.reference().foreignColumns.map((col: any) => col.name),
        onDelete: fk.onDelete,
      })),
      compositePrimaryKeys: config.primaryKeys.map((pk) => ({
        columns: pk.columns.map((col: any) => col.name),
      })),
    }
  }

  // Tables that have structural constraints (FKs, indexes, composite PKs)
  const tablesWithStructure = tablePairs.filter((pair) => {
    const sqliteStruct = getSqliteStructure(pair.sqlite)
    return (
      sqliteStruct.indexes.length > 0 ||
      sqliteStruct.foreignKeys.length > 0 ||
      sqliteStruct.compositePrimaryKeys.length > 0
    )
  })

  test("tables with indexes have matching index count and column references", () => {
    const tablesWithIndexes = tablesWithStructure.filter(
      (pair) => getSqliteStructure(pair.sqlite).indexes.length > 0,
    )

    expect(tablesWithIndexes.length).toBeGreaterThan(0)

    fc.assert(
      fc.property(
        fc.constantFrom(...tablesWithIndexes),
        (pair) => {
          const sqliteStruct = getSqliteStructure(pair.sqlite)
          const mysqlStruct = getMysqlStructure(pair.mysql)

          // Same number of indexes
          expect(mysqlStruct.indexes.length).toBe(sqliteStruct.indexes.length)

          // Each SQLite index has a matching MySQL index with same name and columns
          for (const sqliteIdx of sqliteStruct.indexes) {
            const mysqlIdx = mysqlStruct.indexes.find((idx) => idx.name === sqliteIdx.name)
            expect(mysqlIdx).toBeDefined()
            expect(mysqlIdx!.columns).toEqual(sqliteIdx.columns)
          }
        },
      ),
      { numRuns: Math.min(100, tablesWithIndexes.length * 10) },
    )
  })

  test("tables with foreign keys have matching FK relationships and onDelete behavior", () => {
    const tablesWithFKs = tablesWithStructure.filter(
      (pair) => getSqliteStructure(pair.sqlite).foreignKeys.length > 0,
    )

    expect(tablesWithFKs.length).toBeGreaterThan(0)

    fc.assert(
      fc.property(
        fc.constantFrom(...tablesWithFKs),
        (pair) => {
          const sqliteStruct = getSqliteStructure(pair.sqlite)
          const mysqlStruct = getMysqlStructure(pair.mysql)

          // Same number of foreign keys
          expect(mysqlStruct.foreignKeys.length).toBe(sqliteStruct.foreignKeys.length)

          // Each SQLite FK has a matching MySQL FK
          for (const sqliteFk of sqliteStruct.foreignKeys) {
            const mysqlFk = mysqlStruct.foreignKeys.find(
              (fk) =>
                fk.columns.join(",") === sqliteFk.columns.join(",") &&
                fk.targetTable === sqliteFk.targetTable,
            )
            expect(mysqlFk).toBeDefined()
            // Same target columns
            expect(mysqlFk!.targetColumns).toEqual(sqliteFk.targetColumns)
            // Same onDelete behavior
            expect(mysqlFk!.onDelete).toBe(sqliteFk.onDelete)
          }
        },
      ),
      { numRuns: Math.min(100, tablesWithFKs.length * 10) },
    )
  })

  test("tables with composite primary keys have matching PK columns", () => {
    const tablesWithCompositePKs = tablesWithStructure.filter(
      (pair) => getSqliteStructure(pair.sqlite).compositePrimaryKeys.length > 0,
    )

    expect(tablesWithCompositePKs.length).toBeGreaterThan(0)

    fc.assert(
      fc.property(
        fc.constantFrom(...tablesWithCompositePKs),
        (pair) => {
          const sqliteStruct = getSqliteStructure(pair.sqlite)
          const mysqlStruct = getMysqlStructure(pair.mysql)

          // Same number of composite PKs
          expect(mysqlStruct.compositePrimaryKeys.length).toBe(sqliteStruct.compositePrimaryKeys.length)

          // Each composite PK has matching columns
          for (let i = 0; i < sqliteStruct.compositePrimaryKeys.length; i++) {
            const sqlitePk = sqliteStruct.compositePrimaryKeys[i]
            const mysqlPk = mysqlStruct.compositePrimaryKeys.find(
              (pk) => pk.columns.length === sqlitePk.columns.length &&
                pk.columns.every((col) => sqlitePk.columns.includes(col)),
            )
            expect(mysqlPk).toBeDefined()
            expect(mysqlPk!.columns.sort()).toEqual(sqlitePk.columns.sort())
          }
        },
      ),
      { numRuns: Math.min(100, tablesWithCompositePKs.length * 10) },
    )
  })

  test("random selection across all tables with constraints verifies structural equivalence", () => {
    /**
     * Validates: Requirements 3.5, 3.6
     *
     * This test randomly selects table pairs and verifies all structural
     * constraints (indexes, FKs, composite PKs) are preserved in the MySQL equivalent.
     */
    fc.assert(
      fc.property(
        fc.constantFrom(...tablesWithStructure),
        (pair) => {
          const sqliteStruct = getSqliteStructure(pair.sqlite)
          const mysqlStruct = getMysqlStructure(pair.mysql)

          // Table names match
          expect(mysqlStruct.tableName).toBe(sqliteStruct.tableName)

          // Index count matches
          expect(mysqlStruct.indexes.length).toBe(sqliteStruct.indexes.length)

          // FK count matches
          expect(mysqlStruct.foreignKeys.length).toBe(sqliteStruct.foreignKeys.length)

          // Composite PK count matches
          expect(mysqlStruct.compositePrimaryKeys.length).toBe(sqliteStruct.compositePrimaryKeys.length)

          // All indexes have matching names and columns
          for (const sqliteIdx of sqliteStruct.indexes) {
            const mysqlIdx = mysqlStruct.indexes.find((idx) => idx.name === sqliteIdx.name)
            expect(mysqlIdx).toBeDefined()
            expect(mysqlIdx!.columns).toEqual(sqliteIdx.columns)
          }

          // All FKs have matching target and onDelete
          for (const sqliteFk of sqliteStruct.foreignKeys) {
            const mysqlFk = mysqlStruct.foreignKeys.find(
              (fk) =>
                fk.columns.join(",") === sqliteFk.columns.join(",") &&
                fk.targetTable === sqliteFk.targetTable,
            )
            expect(mysqlFk).toBeDefined()
            expect(mysqlFk!.targetColumns).toEqual(sqliteFk.targetColumns)
            expect(mysqlFk!.onDelete).toBe(sqliteFk.onDelete)
          }

          // All composite PKs have matching columns
          for (const sqlitePk of sqliteStruct.compositePrimaryKeys) {
            const mysqlPk = mysqlStruct.compositePrimaryKeys.find(
              (pk) => pk.columns.length === sqlitePk.columns.length &&
                pk.columns.every((col) => sqlitePk.columns.includes(col)),
            )
            expect(mysqlPk).toBeDefined()
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})
