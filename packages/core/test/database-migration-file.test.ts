import { describe, expect, test } from "bun:test"
import fs from "fs"
import path from "path"
import { tmpdir } from "./fixture/tmpdir"
import { migrateAndResolveDatabasePath } from "../src/database/database"

describe("migrateAndResolveDatabasePath", () => {
  test("returns target path directly when directory is empty", async () => {
    await using tmp = await tmpdir()
    const result = migrateAndResolveDatabasePath(tmp.path, "opencode-baixin.db")
    expect(result).toBe(path.join(tmp.path, "opencode-baixin.db"))
    expect(fs.existsSync(result)).toBe(false)
  })

  test("migrates single historical database to target", async () => {
    await using tmp = await tmpdir()
    const oldDb = path.join(tmp.path, "opencode-model-platform-attributes.db")
    fs.writeFileSync(oldDb, "model-platform-data")

    const result = migrateAndResolveDatabasePath(tmp.path, "opencode-baixin.db")
    const target = path.join(tmp.path, "opencode-baixin.db")

    expect(result).toBe(target)
    expect(fs.existsSync(target)).toBe(true)
    expect(fs.readFileSync(target, "utf-8")).toBe("model-platform-data")
  })

  test("picks the latest database by modification time (mtime)", async () => {
    await using tmp = await tmpdir()
    const now = Date.now() / 1000

    // Oldest database: Feature-zc-260728.db (1000s ago)
    const oldDb1 = path.join(tmp.path, "opencode-Feature-zc-260728.db")
    fs.writeFileSync(oldDb1, "old-feature-data")
    fs.utimesSync(oldDb1, now - 1000, now - 1000)

    // Intermediate database: publish-updates.db (500s ago)
    const oldDb2 = path.join(tmp.path, "opencode-publish-updates.db")
    fs.writeFileSync(oldDb2, "publish-updates-data")
    fs.utimesSync(oldDb2, now - 500, now - 500)

    // Latest database: model-platform-attributes.db (now)
    const latestDb = path.join(tmp.path, "opencode-model-platform-attributes.db")
    fs.writeFileSync(latestDb, "latest-model-platform-data")
    fs.utimesSync(latestDb, now, now)

    const result = migrateAndResolveDatabasePath(tmp.path, "opencode-baixin.db")
    const target = path.join(tmp.path, "opencode-baixin.db")

    expect(result).toBe(target)
    expect(fs.existsSync(target)).toBe(true)
    expect(fs.readFileSync(target, "utf-8")).toBe("latest-model-platform-data")
  })

  test("copies accompanying -wal and -shm files when migrating", async () => {
    await using tmp = await tmpdir()
    const sourceDb = path.join(tmp.path, "opencode-branch.db")
    const sourceWal = path.join(tmp.path, "opencode-branch.db-wal")
    const sourceShm = path.join(tmp.path, "opencode-branch.db-shm")

    fs.writeFileSync(sourceDb, "db-main")
    fs.writeFileSync(sourceWal, "wal-journal")
    fs.writeFileSync(sourceShm, "shm-index")

    const result = migrateAndResolveDatabasePath(tmp.path, "opencode-baixin.db")
    const target = path.join(tmp.path, "opencode-baixin.db")
    const targetWal = path.join(tmp.path, "opencode-baixin.db-wal")
    const targetShm = path.join(tmp.path, "opencode-baixin.db-shm")

    expect(result).toBe(target)
    expect(fs.existsSync(target)).toBe(true)
    expect(fs.readFileSync(target, "utf-8")).toBe("db-main")
    expect(fs.existsSync(targetWal)).toBe(true)
    expect(fs.readFileSync(targetWal, "utf-8")).toBe("wal-journal")
    expect(fs.existsSync(targetShm)).toBe(true)
    expect(fs.readFileSync(targetShm, "utf-8")).toBe("shm-index")
  })

  test("skips migration when opencode-baixin.db is already the newest", async () => {
    await using tmp = await tmpdir()
    const now = Date.now() / 1000

    // An older historical database
    const oldDb = path.join(tmp.path, "opencode-old.db")
    fs.writeFileSync(oldDb, "old-data")
    fs.utimesSync(oldDb, now - 500, now - 500)

    // The target database is already present and newer
    const target = path.join(tmp.path, "opencode-baixin.db")
    fs.writeFileSync(target, "baixin-current-data")
    fs.utimesSync(target, now, now)

    const beforeMtime = fs.statSync(target).mtimeMs
    const result = migrateAndResolveDatabasePath(tmp.path, "opencode-baixin.db")

    expect(result).toBe(target)
    expect(fs.readFileSync(target, "utf-8")).toBe("baixin-current-data")
    expect(fs.statSync(target).mtimeMs).toBe(beforeMtime)
  })

  test("ignores unrelated non-opencode db files and directories", async () => {
    await using tmp = await tmpdir()
    // Unrelated files
    fs.writeFileSync(path.join(tmp.path, "Thumbs.db"), "thumbs")
    fs.writeFileSync(path.join(tmp.path, "unrelated.db"), "other")
    fs.mkdirSync(path.join(tmp.path, "log"))
    fs.mkdirSync(path.join(tmp.path, "repos"))

    const result = migrateAndResolveDatabasePath(tmp.path, "opencode-baixin.db")
    const target = path.join(tmp.path, "opencode-baixin.db")

    expect(result).toBe(target)
    expect(fs.existsSync(target)).toBe(false)
  })
})
