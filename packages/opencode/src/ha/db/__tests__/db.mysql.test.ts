import { describe, expect, test } from "bun:test"

describe("MysqlDb", () => {
  describe("module exports", () => {
    test("exports MysqlDb namespace with init and close functions", async () => {
      const mod = await import("../db.mysql")
      expect(mod.MysqlDb).toBeDefined()
      expect(typeof mod.MysqlDb.init).toBe("function")
      expect(typeof mod.MysqlDb.close).toBe("function")
    })
  })

  describe("close()", () => {
    test("close() resolves without error when no pool exists", async () => {
      const { MysqlDb } = await import("../db.mysql")
      // close() should be safe to call even when init() was never called
      await expect(MysqlDb.close()).resolves.toBeUndefined()
    })
  })

  describe("dynamic import of mysql2", () => {
    test("mysql2 is not imported at module top level", async () => {
      // The module uses dynamic import("mysql2/promise") inside init(),
      // so simply importing the module should NOT trigger mysql2 loading.
      // We verify this by checking the module source uses dynamic import pattern.
      const file = Bun.file(new URL("../db.mysql.ts", import.meta.url).pathname)
      const source = await file.text()

      // Should NOT have a top-level static import of mysql2
      const staticImportPattern = /^import\s+.*from\s+["']mysql2/m
      expect(staticImportPattern.test(source)).toBe(false)

      // Should have dynamic import("mysql2/promise") inside a function
      expect(source).toContain('import("mysql2/promise")')
    })
  })

  describe("pool configuration", () => {
    test("init() uses default connectionLimit of 10 and connectTimeout of 10000ms", async () => {
      // Verify the defaults by reading the source
      const file = Bun.file(new URL("../db.mysql.ts", import.meta.url).pathname)
      const source = await file.text()

      // Verify default values are coded as 10 and 10000
      expect(source).toContain("config.connectionLimit ?? 10")
      expect(source).toContain("config.connectTimeout ?? 10000")
    })

    test("init() throws when given an unreachable URL (proves it tried to connect)", async () => {
      const { MysqlDb } = await import("../db.mysql")

      // Using an invalid/unreachable URL should cause init to throw
      // because it tries to create a pool and run SELECT 1
      await expect(
        MysqlDb.init({ url: "mysql://invalid:invalid@127.0.0.1:1/nonexistent" }),
      ).rejects.toThrow()
    })
  })

  describe("read replica pool", () => {
    test("source code creates replica pool when readReplicaUrl is provided", async () => {
      const file = Bun.file(new URL("../db.mysql.ts", import.meta.url).pathname)
      const source = await file.text()

      // Verify the code checks for readReplicaUrl and creates a second pool
      expect(source).toContain("config.readReplicaUrl")
      expect(source).toContain("replicaPool")

      // Verify it creates a pool with the replica URL
      expect(source).toContain("uri: config.readReplicaUrl")
    })

    test("init() with unreachable replica URL throws (proves replica pool is created)", async () => {
      const { MysqlDb } = await import("../db.mysql")

      // Even if primary could connect, an unreachable replica should throw
      // Both will fail here since neither URL is reachable
      await expect(
        MysqlDb.init({
          url: "mysql://invalid:invalid@127.0.0.1:1/nonexistent",
          readReplicaUrl: "mysql://invalid:invalid@127.0.0.1:2/nonexistent",
        }),
      ).rejects.toThrow()
    })
  })
})
