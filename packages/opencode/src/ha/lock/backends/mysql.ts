import * as crypto from "crypto"
import * as Log from "@opencode-ai/core/util/log"
import type { LockBackend } from "../backend"

const log = Log.create({ service: "mysql-lock" })

const MAX_KEY_LENGTH = 64

function preprocessKey(key: string): string {
  if (key.length <= MAX_KEY_LENGTH) return key
  return crypto.createHash("sha256").update(key).digest("hex")
}

export namespace MysqlLockBackend {
  export function create(config: { mysqlUrl: string; ttlMs: number }): LockBackend.Backend {
    let poolPromise: Promise<import("mysql2/promise").Pool> | undefined

    async function getPool() {
      if (!poolPromise) {
        poolPromise = (async () => {
          const mysql = await import("mysql2/promise")
          return mysql.createPool(config.mysqlUrl)
        })()
      }
      return poolPromise
    }

    async function acquireLock(key: string): Promise<LockBackend.LockHandle> {
      const lockKey = preprocessKey(key)
      const timeoutSeconds = Math.ceil(config.ttlMs / 1000)
      const pool = await getPool()
      const [rows] = await pool.query("SELECT GET_LOCK(?, ?) AS result", [lockKey, timeoutSeconds])
      const result = (rows as Array<{ result: number | null }>)[0].result

      if (result === 0) throw new Error("Lock acquisition timed out")
      if (result === null) throw new Error("Lock acquisition failed (internal error)")

      let released = false

      const release = async () => {
        if (released) return
        released = true
        const p = await getPool()
        await p.query("SELECT RELEASE_LOCK(?) AS result", [lockKey])
      }

      return {
        release,
        async renew() {
          return true
        },
        [Symbol.dispose]() {
          if (released) return
          released = true
          getPool()
            .then((p) => p.query("SELECT RELEASE_LOCK(?) AS result", [lockKey]))
            .catch((err) => {
              log.warn(`Fire-and-forget release failed for key "${key}": ${err}`)
            })
        },
      }
    }

    return {
      async acquireRead(key) {
        return acquireLock(key)
      },
      async acquireWrite(key) {
        return acquireLock(key)
      },
    }
  }
}
