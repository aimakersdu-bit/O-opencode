import { describe, expect, test, beforeAll, afterAll } from "bun:test"
import { Database } from "@/storage/db"
import { ProjectTable } from "@/project/project.sql"
import { SessionTable, SessionMessageTable } from "@/session/session.sql"
import { eq } from "drizzle-orm"

const mysqlUrl = process.env.OPENCODE_STORAGE_MYSQL_URL

describe("MySQL Async Query Tracking and Message Cache", () => {
  if (!mysqlUrl) {
    test.skip("Skipping MySQL tests because OPENCODE_STORAGE_MYSQL_URL is not set", () => {})
    return
  }

  beforeAll(async () => {
    await Database.MysqlClient()
  })

  afterAll(async () => {
    await Database.close()
  })

  test("Database.getSessionMessages and setSessionMessages store and retrieve arrays", () => {
    const testMessages = [{ id: "msg-1", type: "assistant", data: {} }]
    Database.transaction(() => {
      Database.setSessionMessages(testMessages)
      expect(Database.getSessionMessages()).toBe(testMessages)
    })
  })

  test("Transaction awaits pending async queries executed inside the transaction", async () => {
    // 1. Create a project and session first to satisfy foreign key constraints
    await Database.transaction(async (tx) => {
      await tx
        .insert(ProjectTable)
        .values({
          id: "test-project-1" as any,
          worktree: "test-worktree",
          sandboxes: [],
          time_created: Date.now(),
          time_updated: Date.now(),
        })
        .run()

      await tx
        .insert(SessionTable)
        .values({
          id: "test-session-1" as any,
          project_id: "test-project-1" as any,
          slug: "test-slug",
          directory: "test-dir",
          version: "1.0",
          title: "Test Session",
          time_created: Date.now(),
          time_updated: Date.now(),
        })
        .run()
    })

    // 2. Run the message query tracking test
    await Database.transaction(async (tx) => {
      // Execute an insert query
      const insertPromise = tx
        .insert(SessionMessageTable)
        .values({
          id: "test-query-tracking-1" as any,
          session_id: "test-session-1" as any,
          type: "assistant",
          time_created: Date.now(),
          data: { content: [] },
        } as any)
        .run()

      expect(insertPromise).toBeInstanceOf(Promise)
    })

    // 3. After transaction commits, the query must have executed successfully, so we can select it
    await Database.transaction(async (tx) => {
      const selectPromise = tx
        .select()
        .from(SessionMessageTable)
        .where(eq(SessionMessageTable.id, "test-query-tracking-1" as any))
        .get()

      expect(selectPromise).toBeInstanceOf(Promise)
      const row = await selectPromise
      expect(row).toBeDefined()
      expect(row?.id as string).toBe("test-query-tracking-1")
    })

    // 4. Clean up
    await Database.transaction(async (tx) => {
      await tx
        .delete(ProjectTable)
        .where(eq(ProjectTable.id, "test-project-1" as any))
        .run()
    })
  })
})
