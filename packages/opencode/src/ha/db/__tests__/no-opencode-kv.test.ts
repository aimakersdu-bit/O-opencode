import { describe, expect, test } from "bun:test"
import { Glob } from "bun"
import path from "path"

/**
 * Feature: mysql-data-layer-migration, Property 7: Migration scripts never reference opencode_kv
 * Validates: Requirements 8.1, 8.2
 */
describe("Property 7: Migration scripts never reference opencode_kv", () => {
  const migrationsDir = path.join(import.meta.dirname, "..", "migrations")

  test("no migration SQL file contains opencode_kv", async () => {
    const glob = new Glob("**/*.sql")
    const sqlFiles: string[] = []

    for await (const file of glob.scan({ cwd: migrationsDir, absolute: true })) {
      sqlFiles.push(file)
    }

    // Ensure we actually found migration files to test
    expect(sqlFiles.length).toBeGreaterThan(0)

    for (const filePath of sqlFiles) {
      const content = await Bun.file(filePath).text()
      const relativePath = path.relative(migrationsDir, filePath)

      // Case-insensitive check for opencode_kv in any DDL/DML statement
      expect(content.toLowerCase()).not.toContain("opencode_kv")
    }
  })
})
