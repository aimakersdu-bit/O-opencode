import * as crypto from "crypto"
import * as Log from "@opencode-ai/core/util/log"
import type { LockBackend } from "../backend"

const log = Log.create({ service: "redis-lock" })

const RELEASE_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`

const RENEW_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
end
return 0
`

const MAX_RETRY_ATTEMPTS = 50
const JITTER_MIN_MS = 50
const JITTER_MAX_MS = 250

export namespace RedisLockBackend {
  export function create(config: { redisUrl: string; ttlMs: number }): LockBackend.Backend {
    let clientPromise: Promise<InstanceType<typeof import("ioredis").default>> | undefined

    async function getClient() {
      if (!clientPromise) {
        clientPromise = (async () => {
          const Redis = (await import("ioredis")).default
          const client = new Redis(config.redisUrl, {
            lazyConnect: true,
            maxRetriesPerRequest: null,
            enableReadyCheck: true,
          })
          await client.connect()
          return client
        })()
      }
      return clientPromise
    }

    function generateToken(): string {
      return crypto.randomBytes(16).toString("hex")
    }

    function randomJitter(): number {
      return JITTER_MIN_MS + Math.floor(Math.random() * (JITTER_MAX_MS - JITTER_MIN_MS + 1))
    }

    async function acquireKey(
      client: InstanceType<typeof import("ioredis").default>,
      key: string,
      token: string,
      ttlMs: number,
    ): Promise<boolean> {
      const result = await client.set(key, token, "PX", ttlMs, "NX")
      return result === "OK"
    }

    async function acquireWithRetry(
      client: InstanceType<typeof import("ioredis").default>,
      key: string,
      token: string,
      ttlMs: number,
    ): Promise<boolean> {
      for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
        if (await acquireKey(client, key, token, ttlMs)) return true
        if (attempt < MAX_RETRY_ATTEMPTS - 1) {
          await new Promise((resolve) => setTimeout(resolve, randomJitter()))
        }
      }
      return false
    }

    function createHandle(
      client: InstanceType<typeof import("ioredis").default>,
      key: string,
      token: string,
      ttlMs: number,
    ): LockBackend.LockHandle {
      let released = false

      const release = async () => {
        if (released) return
        released = true
        await client.eval(RELEASE_SCRIPT, 1, key, token)
      }

      return {
        release,
        async renew() {
          if (released) return false
          const result = await client.eval(RENEW_SCRIPT, 1, key, token, String(ttlMs))
          return result === 1
        },
        [Symbol.dispose]() {
          if (released) return
          released = true
          client.eval(RELEASE_SCRIPT, 1, key, token).catch((err) => {
            log.warn(`Fire-and-forget release failed for key "${key}": ${err}`)
          })
        },
      }
    }

    return {
      async acquireRead(key, opts?) {
        const ttlMs = opts?.ttlMs ?? config.ttlMs
        const client = await getClient()
        const writeKey = `lock:${key}`

        // Check if a write lock exists — if so, retry until it's gone or we exhaust attempts
        const token = generateToken()
        const readKey = `lock:${key}:read:${token}`

        for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
          const writeLockExists = await client.exists(writeKey)
          if (!writeLockExists) {
            if (await acquireKey(client, readKey, token, ttlMs)) {
              return createHandle(client, readKey, token, ttlMs)
            }
          }
          if (attempt < MAX_RETRY_ATTEMPTS - 1) {
            await new Promise((resolve) => setTimeout(resolve, randomJitter()))
          }
        }
        throw new Error(`Failed to acquire read lock for "${key}" after ${MAX_RETRY_ATTEMPTS} attempts`)
      },

      async acquireWrite(key, opts?) {
        const ttlMs = opts?.ttlMs ?? config.ttlMs
        const client = await getClient()
        const writeKey = `lock:${key}`
        const token = generateToken()

        const acquired = await acquireWithRetry(client, writeKey, token, ttlMs)
        if (!acquired) {
          throw new Error(`Failed to acquire write lock for "${key}" after ${MAX_RETRY_ATTEMPTS} attempts`)
        }
        return createHandle(client, writeKey, token, ttlMs)
      },
    }
  }
}
