import * as Log from "@opencode-ai/core/util/log"
import type { MySql2Database } from "drizzle-orm/mysql2"

const log = Log.create({ service: "db-mysql" })

let primaryPool: import("mysql2/promise").Pool | undefined
let replicaPool: import("mysql2/promise").Pool | undefined

export namespace MysqlDb {
  export interface Config {
    readonly url: string
    readonly readReplicaUrl?: string
    readonly connectionLimit?: number
    readonly connectTimeout?: number
  }

  export async function init(config: Config): Promise<MySql2Database> {
    const mysql = await import("mysql2/promise")
    const { drizzle } = await import("drizzle-orm/mysql2")

    const limit = config.connectionLimit ?? 10
    const timeout = config.connectTimeout ?? 10000

    log.info("creating mysql pool", { connectionLimit: limit, connectTimeout: timeout })

    primaryPool = mysql.createPool({
      uri: config.url,
      waitForConnections: true,
      connectionLimit: limit,
      connectTimeout: timeout,
      enableKeepAlive: true,
      jsonStrings: true,
    })

    // Verify connectivity
    await primaryPool.query("SELECT 1")
    log.info("mysql connectivity verified")

    if (config.readReplicaUrl) {
      replicaPool = mysql.createPool({
        uri: config.readReplicaUrl,
        waitForConnections: true,
        connectionLimit: limit,
        connectTimeout: timeout,
        enableKeepAlive: true,
        jsonStrings: true,
      })
      await replicaPool.query("SELECT 1")
      log.info("mysql read replica connectivity verified")
    }

    return drizzle({ client: primaryPool })
  }

  export async function close(): Promise<void> {
    if (replicaPool) {
      await replicaPool.end()
      replicaPool = undefined
      log.info("mysql read replica pool closed")
    }
    if (primaryPool) {
      await primaryPool.end()
      primaryPool = undefined
      log.info("mysql primary pool closed")
    }
  }
}
