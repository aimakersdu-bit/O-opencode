import { describe, expect, test, afterAll } from "bun:test"
import path from "path"

const MYSQL_URL = process.env.OPENCODE_STORAGE_MYSQL_URL

// ─── Tests that always run (no MySQL needed) ────────────────────────────────

describe("MySQL data layer - static checks", () => {
  const migrationsDir = path.join(import.meta.dirname, "../migrations")
  const migrationSqlPath = path.join(migrationsDir, "0001_initial/migration.sql")
  const journalPath = path.join(migrationsDir, "meta/_journal.json")

  const expectedTables = [
    "project",
    "account",
    "data_migration",
    "event_sequence",
    "control_account",
    "account_state",
    "session",
    "workspace",
    "message",
    "session_message",
    "todo",
    "permission",
    "session_share",
    "part",
    "event",
  ]

  test("migration SQL file exists and contains CREATE TABLE for all 15 tables", async () => {
    const file = Bun.file(migrationSqlPath)
    expect(await file.exists()).toBe(true)

    const sql = await file.text()
    for (const table of expectedTables) {
      expect(sql).toContain(`CREATE TABLE \`${table}\``)
    }
  })

  test("migration SQL does not reference opencode_kv", async () => {
    const sql = await Bun.file(migrationSqlPath).text()
    expect(sql).not.toContain("opencode_kv")
  })

  test("migration journal is valid JSON with correct structure", async () => {
    const journal = await Bun.file(journalPath).json()
    expect(journal.version).toBe("7")
    expect(journal.dialect).toBe("mysql")
    expect(Array.isArray(journal.entries)).toBe(true)
    expect(journal.entries.length).toBeGreaterThan(0)

    for (const entry of journal.entries) {
      expect(typeof entry.idx).toBe("number")
      expect(typeof entry.version).toBe("string")
      expect(typeof entry.when).toBe("number")
      expect(typeof entry.tag).toBe("string")
      expect(typeof entry.breakpoints).toBe("boolean")
    }
  })

  test("adapter module exports the expected interface", async () => {
    const mod = await import("../db.mysql")
    expect(mod.MysqlDb).toBeDefined()
    expect(typeof mod.MysqlDb.init).toBe("function")
    expect(typeof mod.MysqlDb.close).toBe("function")
  })

  test("migrate module exports MysqlMigrate.apply", async () => {
    const mod = await import("../migrate")
    expect(mod.MysqlMigrate).toBeDefined()
    expect(typeof mod.MysqlMigrate.apply).toBe("function")
  })
})

// ─── Integration tests that require a live MySQL server ─────────────────────

describe.skipIf(!MYSQL_URL)("MySQL data layer - integration (live server)", () => {
  let db: import("drizzle-orm/mysql2").MySql2Database

  afterAll(async () => {
    const { MysqlDb } = await import("../db.mysql")
    await MysqlDb.close()
  })

  test("MysqlDb.init() connects successfully", async () => {
    const { MysqlDb } = await import("../db.mysql")
    db = await MysqlDb.init({ url: MYSQL_URL! })
    expect(db).toBeDefined()
  })

  test("MysqlMigrate.apply() creates all 15 tables", async () => {
    const { MysqlMigrate } = await import("../migrate")
    await MysqlMigrate.apply(db)

    // Query information_schema to verify tables exist
    const { sql } = await import("drizzle-orm")
    const result = await db.execute(
      sql`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME`,
    )

    const tableNames = (result[0] as unknown as Array<{ TABLE_NAME: string }>).map((r) => r.TABLE_NAME)

    const expectedTables = [
      "account",
      "account_state",
      "control_account",
      "data_migration",
      "event",
      "event_sequence",
      "message",
      "part",
      "permission",
      "project",
      "session",
      "session_message",
      "session_share",
      "todo",
      "workspace",
    ]

    for (const table of expectedTables) {
      expect(tableNames).toContain(table)
    }
  })

  test("insert + upsert through Drizzle query builder (write path)", async () => {
    const { ProjectTable } = await import("../generated/project.mysql.sql")
    const { eq } = await import("drizzle-orm")

    const projectId = `test-proj-${Date.now()}`
    const now = Date.now()

    // Insert a project
    await db.insert(ProjectTable).values({
      id: projectId as any,
      worktree: "/tmp/test",
      sandboxes: [],
      time_created: now,
      time_updated: now,
    })

    // Verify it was inserted
    const rows = await db.select().from(ProjectTable).where(eq(ProjectTable.id, projectId as any))
    expect(rows.length).toBe(1)
    expect(rows[0].worktree).toBe("/tmp/test")

    // Upsert (onDuplicateKeyUpdate) with updated worktree
    await db
      .insert(ProjectTable)
      .values({
        id: projectId as any,
        worktree: "/tmp/updated",
        sandboxes: ["sandbox1"],
        time_created: now,
        time_updated: Date.now(),
      })
      .onDuplicateKeyUpdate({
        set: { worktree: "/tmp/updated", sandboxes: ["sandbox1"], time_updated: Date.now() },
      })

    // Verify upsert updated the row
    const updated = await db.select().from(ProjectTable).where(eq(ProjectTable.id, projectId as any))
    expect(updated.length).toBe(1)
    expect(updated[0].worktree).toBe("/tmp/updated")

    // Cleanup
    await db.delete(ProjectTable).where(eq(ProjectTable.id, projectId as any))
  })

  test("read path with select queries (Database.use pattern)", async () => {
    const { ProjectTable } = await import("../generated/project.mysql.sql")
    const { eq } = await import("drizzle-orm")

    const projectId = `test-read-${Date.now()}`
    const now = Date.now()

    // Insert test data
    await db.insert(ProjectTable).values({
      id: projectId as any,
      worktree: "/tmp/read-test",
      sandboxes: ["a", "b"],
      time_created: now,
      time_updated: now,
    })

    // Read using Drizzle query builder (simulates Database.use() pattern)
    const result = await db.select().from(ProjectTable).where(eq(ProjectTable.id, projectId as any))
    expect(result.length).toBe(1)
    expect(result[0].id).toBe(projectId as any)
    const sandboxes = typeof result[0].sandboxes === "string" ? JSON.parse(result[0].sandboxes) : result[0].sandboxes
    expect(sandboxes).toEqual(["a", "b"])
    expect(result[0].time_created).toBe(now)

    // Cleanup
    await db.delete(ProjectTable).where(eq(ProjectTable.id, projectId as any))
  })

  test("MysqlDb.close() drains pool without error", async () => {
    const { MysqlDb } = await import("../db.mysql")
    // close() should resolve without throwing
    await expect(MysqlDb.close()).resolves.toBeUndefined()
  })
})
