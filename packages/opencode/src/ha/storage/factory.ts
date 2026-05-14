import type { HaConfig } from "../config"
import type { StorageAdapter } from "./adapter"
import { FileStorageAdapter } from "./adapters/file"
import { MysqlStorageAdapter } from "./adapters/mysql"

export namespace StorageFactory {
  export async function create(config: HaConfig.Config, opts: { baseDir: string }): Promise<StorageAdapter.Adapter> {
    if (config.storage.adapter === "file") return FileStorageAdapter.create({ baseDir: opts.baseDir })
    if (config.storage.adapter === "mysql") {
      if (!config.storage.mysqlUrl) throw new Error("OPENCODE_STORAGE_MYSQL_URL is required for mysql adapter")
      return MysqlStorageAdapter.create({
        mysqlUrl: config.storage.mysqlUrl,
        readReplicaUrl: config.storage.readReplicaUrl,
      })
    }
    throw new Error(`Unsupported storage adapter: "${config.storage.adapter}"`)
  }
}
