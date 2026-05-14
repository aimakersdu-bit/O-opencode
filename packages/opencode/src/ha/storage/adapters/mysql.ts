import { StorageAdapter } from "../adapter"

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS opencode_kv (
  \`key\` VARCHAR(512) NOT NULL PRIMARY KEY,
  \`value\` JSON NOT NULL,
  \`version\` INT UNSIGNED NOT NULL DEFAULT 1,
  \`created_at\` BIGINT NOT NULL,
  \`updated_at\` BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`

export namespace MysqlStorageAdapter {
  export async function create(config: {
    mysqlUrl: string
    readReplicaUrl?: string
  }): Promise<StorageAdapter.Adapter> {
    const mysql = await import("mysql2/promise")

    const primaryPool = mysql.createPool({
      uri: config.mysqlUrl,
      waitForConnections: true,
      connectionLimit: 10,
      connectTimeout: 10000,
    })

    const replicaPool = config.readReplicaUrl
      ? mysql.createPool({
          uri: config.readReplicaUrl,
          waitForConnections: true,
          connectionLimit: 10,
          connectTimeout: 10000,
        })
      : undefined

    // Verify connectivity and auto-create table
    try {
      await primaryPool.query(CREATE_TABLE_SQL)
    } catch (err) {
      await primaryPool.end().catch(() => {})
      if (replicaPool) await replicaPool.end().catch(() => {})
      throw new Error(
        `MySQL storage adapter failed to initialize: ${err instanceof Error ? err.message : String(err)}`,
      )
    }

    function serializeKey(key: string[]): string {
      return JSON.stringify(key)
    }

    function readPool() {
      return replicaPool ?? primaryPool
    }

    const read = async <T>(
      key: string[],
      opts?: { expectedVersion?: number },
    ): Promise<StorageAdapter.Entry<T> | undefined> => {
      const serialized = serializeKey(key)
      const [rows] = await readPool().query(
        "SELECT `value`, `version` FROM opencode_kv WHERE `key` = ?",
        [serialized],
      )
      const results = rows as Array<{ value: string; version: number }>
      if (results.length === 0) return undefined

      const row = results[0]
      const version = row.version
      const value = typeof row.value === "string" ? JSON.parse(row.value) : row.value

      if (opts?.expectedVersion !== undefined && opts.expectedVersion !== version) {
        throw new StorageAdapter.ConcurrencyConflictError(key, opts.expectedVersion, version)
      }

      return { key, value: value as T, version }
    }

    const write = async <T>(
      key: string[],
      value: T,
      opts?: { expectedVersion?: number },
    ): Promise<StorageAdapter.Entry<T>> => {
      const serialized = serializeKey(key)
      const now = Date.now()
      const jsonValue = JSON.stringify(value)

      if (opts?.expectedVersion !== undefined) {
        // Check current version first
        const [rows] = await primaryPool.query(
          "SELECT `version` FROM opencode_kv WHERE `key` = ?",
          [serialized],
        )
        const results = rows as Array<{ version: number }>

        if (results.length === 0) {
          throw new StorageAdapter.ConcurrencyConflictError(key, opts.expectedVersion, 0)
        }

        const currentVersion = results[0].version
        if (currentVersion !== opts.expectedVersion) {
          throw new StorageAdapter.ConcurrencyConflictError(key, opts.expectedVersion, currentVersion)
        }

        // Version matches, do the update
        const [updateResult] = await primaryPool.query(
          "UPDATE opencode_kv SET `value` = ?, `version` = `version` + 1, `updated_at` = ? WHERE `key` = ? AND `version` = ?",
          [jsonValue, now, serialized, opts.expectedVersion],
        )
        const affected = (updateResult as { affectedRows: number }).affectedRows
        if (affected === 0) {
          // Race condition — re-read to get actual version
          const [recheck] = await primaryPool.query(
            "SELECT `version` FROM opencode_kv WHERE `key` = ?",
            [serialized],
          )
          const recheckResults = recheck as Array<{ version: number }>
          const actual = recheckResults.length > 0 ? recheckResults[0].version : 0
          throw new StorageAdapter.ConcurrencyConflictError(key, opts.expectedVersion, actual)
        }

        return { key, value, version: opts.expectedVersion + 1 }
      }

      // No expectedVersion — upsert
      const [existing] = await primaryPool.query(
        "SELECT `version` FROM opencode_kv WHERE `key` = ?",
        [serialized],
      )
      const existingResults = existing as Array<{ version: number }>

      if (existingResults.length === 0) {
        await primaryPool.query(
          "INSERT INTO opencode_kv (`key`, `value`, `version`, `created_at`, `updated_at`) VALUES (?, ?, 1, ?, ?)",
          [serialized, jsonValue, now, now],
        )
        return { key, value, version: 1 }
      }

      const nextVersion = existingResults[0].version + 1
      await primaryPool.query(
        "UPDATE opencode_kv SET `value` = ?, `version` = ?, `updated_at` = ? WHERE `key` = ?",
        [jsonValue, nextVersion, now, serialized],
      )
      return { key, value, version: nextVersion }
    }

    const update = async <T>(
      key: string[],
      fn: (draft: T) => T | void,
      opts?: { expectedVersion?: number },
    ): Promise<StorageAdapter.Entry<T>> => {
      const serialized = serializeKey(key)
      const conn = await primaryPool.getConnection()
      try {
        await conn.beginTransaction()

        const [rows] = await conn.query(
          "SELECT `value`, `version` FROM opencode_kv WHERE `key` = ? FOR UPDATE",
          [serialized],
        )
        const results = rows as Array<{ value: string; version: number }>

        if (results.length === 0) {
          await conn.rollback()
          throw new StorageAdapter.ConcurrencyConflictError(key, opts?.expectedVersion ?? 1, 0)
        }

        const row = results[0]
        const currentVersion = row.version
        const currentValue = typeof row.value === "string" ? JSON.parse(row.value) : row.value

        if (opts?.expectedVersion !== undefined && opts.expectedVersion !== currentVersion) {
          await conn.rollback()
          throw new StorageAdapter.ConcurrencyConflictError(key, opts.expectedVersion, currentVersion)
        }

        const result = fn(currentValue as T)
        const updatedValue = result === undefined ? currentValue : result
        const nextVersion = currentVersion + 1
        const now = Date.now()

        await conn.query(
          "UPDATE opencode_kv SET `value` = ?, `version` = ?, `updated_at` = ? WHERE `key` = ?",
          [JSON.stringify(updatedValue), nextVersion, now, serialized],
        )

        await conn.commit()
        return { key, value: updatedValue as T, version: nextVersion }
      } catch (err) {
        await conn.rollback().catch(() => {})
        throw err
      } finally {
        conn.release()
      }
    }

    const remove = async (key: string[]): Promise<void> => {
      const serialized = serializeKey(key)
      await primaryPool.query("DELETE FROM opencode_kv WHERE `key` = ?", [serialized])
    }

    const list = async (prefix?: string[]): Promise<string[][]> => {
      if (!prefix || prefix.length === 0) {
        const [rows] = await readPool().query("SELECT `key` FROM opencode_kv")
        return (rows as Array<{ key: string }>).map((row) => JSON.parse(row.key) as string[])
      }

      const prefixJson = JSON.stringify(prefix)
      // Match keys that start with the prefix array elements
      // e.g. prefix ["a","b"] should match ["a","b","c"] → serialized starts with '["a","b",'
      const likePattern = prefixJson.slice(0, -1) + ",%"
      const [rows] = await readPool().query(
        "SELECT `key` FROM opencode_kv WHERE `key` LIKE ? OR `key` = ?",
        [likePattern, prefixJson],
      )
      return (rows as Array<{ key: string }>).map((row) => JSON.parse(row.key) as string[])
    }

    return { read, write, update, remove, list }
  }
}
