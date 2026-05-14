import type { HaConfig } from "../config"
import type { LockBackend } from "./backend"
import { MemoryLockBackend } from "./backends/memory"

export namespace LockFactory {
  export async function create(config: HaConfig.Config): Promise<LockBackend.Backend> {
    if (config.lock.backend === "memory") return MemoryLockBackend.create({ ttlMs: config.lock.ttlMs })
    if (config.lock.backend === "redis") {
      const { RedisLockBackend } = await import("./backends/redis")
      return RedisLockBackend.create({ redisUrl: config.bus.redisUrl!, ttlMs: config.lock.ttlMs })
    }
    if (config.lock.backend === "mysql") {
      const { MysqlLockBackend } = await import("./backends/mysql")
      return MysqlLockBackend.create({ mysqlUrl: config.storage.mysqlUrl!, ttlMs: config.lock.ttlMs })
    }
    throw new Error(`Unsupported lock backend: "${config.lock.backend}"`)
  }
}
