import { type SQLiteBunDatabase } from "drizzle-orm/bun-sqlite"
import { migrate } from "drizzle-orm/bun-sqlite/migrator"
import { type SQLiteTransaction } from "drizzle-orm/sqlite-core"
export * from "drizzle-orm"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { LocalContext } from "@/util/local-context"
import { Global } from "@opencode-ai/core/global"
import * as Log from "@opencode-ai/core/util/log"
import { NamedError } from "@opencode-ai/core/util/error"
import path from "path"
import { readFileSync, readdirSync, existsSync } from "fs"
import { Flag } from "@opencode-ai/core/flag/flag"
import { InstallationChannel } from "@opencode-ai/core/installation/version"
import { EffectBridge } from "@/effect/bridge"
import { init } from "#db"
import { lazy } from "@/util/lazy"
import { Effect, Schema } from "effect"
import type { MySql2Database } from "drizzle-orm/mysql2"

// Internal type for MySQL — not exposed in public TxOrDb to keep downstream code simple
type AnyDb = SQLiteBunDatabase | MySql2Database

declare const OPENCODE_MIGRATIONS: { sql: string; timestamp: number; name: string }[] | undefined

export type Backend = "sqlite" | "mysql"

export const backend: Backend = process.env.OPENCODE_STORAGE_MYSQL_URL ? "mysql" : "sqlite"

export const NotFoundError = NamedError.create("NotFoundError", {
  message: Schema.String,
})

const log = Log.create({ service: "db" })

type DatabaseFlags = Pick<RuntimeFlags.Info, "disableChannelDb" | "skipMigrations">

const readRuntimeFlags = () =>
  Effect.runSync(RuntimeFlags.Service.useSync((flags) => flags).pipe(Effect.provide(RuntimeFlags.defaultLayer)))

export function getChannelPath(flags: Pick<DatabaseFlags, "disableChannelDb"> = readRuntimeFlags()) {
  if (["latest", "beta", "prod"].includes(InstallationChannel) || flags.disableChannelDb)
    return path.join(Global.Path.data, "opencode.db")
  const safe = InstallationChannel.replace(/[^a-zA-Z0-9._-]/g, "-")
  return path.join(Global.Path.data, `opencode-${safe}.db`)
}

export const getPath = (flags?: Pick<DatabaseFlags, "disableChannelDb">) => {
  if (Flag.OPENCODE_DB) {
    if (Flag.OPENCODE_DB === ":memory:" || path.isAbsolute(Flag.OPENCODE_DB)) return Flag.OPENCODE_DB
    return path.join(Global.Path.data, Flag.OPENCODE_DB)
  }
  return getChannelPath(flags)
}

export type Transaction = SQLiteTransaction<"sync", void>

type Client = ReturnType<typeof init>

type Journal = { sql: string; timestamp: number; name: string }[]

// Drizzle's migrate overloads trigger expensive variance checks here; narrow to the journal overload we actually use.
const migrateFromJournal = migrate as unknown as (db: SQLiteBunDatabase, entries: Journal) => void

function applyMigrations(db: SQLiteBunDatabase, entries: Journal) {
  migrateFromJournal(db, entries)
}

function time(tag: string) {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(tag)
  if (!match) return 0
  return Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6]),
  )
}

function migrations(dir: string): Journal {
  const dirs = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)

  const sql = dirs
    .map((name) => {
      const file = path.join(dir, name, "migration.sql")
      if (!existsSync(file)) return
      return {
        sql: readFileSync(file, "utf-8"),
        timestamp: time(name),
        name,
      }
    })
    .filter(Boolean) as Journal

  return sql.sort((a, b) => a.timestamp - b.timestamp)
}

let client: Client | undefined
let loaded = false

export const Client = Object.assign(
  (flags: DatabaseFlags = readRuntimeFlags()): Client => {
    if (backend === "mysql") return undefined as unknown as Client
    if (loaded) return client as Client

    const dbPath = getPath(flags)
    log.info("opening database", { path: dbPath })

    const db = init(dbPath)

    db.run("PRAGMA journal_mode = WAL")
    db.run("PRAGMA synchronous = NORMAL")
    db.run("PRAGMA busy_timeout = 5000")
    db.run("PRAGMA cache_size = -64000")
    db.run("PRAGMA foreign_keys = ON")
    db.run("PRAGMA wal_checkpoint(PASSIVE)")

    // Apply schema migrations
    const entries =
      typeof OPENCODE_MIGRATIONS !== "undefined"
        ? OPENCODE_MIGRATIONS
        : migrations(path.join(import.meta.dirname, "../../migration"))
    if (entries.length > 0) {
      log.info("applying migrations", {
        count: entries.length,
        mode: typeof OPENCODE_MIGRATIONS !== "undefined" ? "bundled" : "dev",
      })
      if (flags.skipMigrations) {
        for (const item of entries) {
          item.sql = "select 1;"
        }
      }
      applyMigrations(db, entries)
    }

    client = db
    loaded = true
    return db
  },
  {
    reset: () => {
      loaded = false
      client = undefined
    },
    loaded: () => loaded,
  },
)

let mysqlDb: MySql2Database | undefined

export const MysqlClient = lazy(async () => {
  const { MysqlDb } = await import("../ha/db/db.mysql")
  const db = await MysqlDb.init({
    url: process.env.OPENCODE_STORAGE_MYSQL_URL!,
    readReplicaUrl: process.env.OPENCODE_STORAGE_READ_REPLICA_URL,
  })
  const { MysqlMigrate } = await import("../ha/db/migrate")
  await MysqlMigrate.apply(db)
  mysqlDb = db
  return db
})

export async function close() {
  if (backend === "mysql") {
    const { MysqlDb } = await import("../ha/db/db.mysql")
    await MysqlDb.close()
    mysqlDb = undefined
    MysqlClient.reset()
    return
  }
  if (!Client.loaded()) return
    ; (Client() as any).$client.close()
  Client.reset()
}

export type TxOrDb = Transaction | Client

export function createDrizzleProxy(target: any): any {
  if (!target || typeof target !== 'object') return target;

  return new Proxy(target, {
    get(target, prop, receiver) {
      if (prop === 'get') {
        return () => {
          if (typeof target.then === 'function') {
            const p = target.then((res: any) => (Array.isArray(res) ? res[0] : res));
            try {
              ctx.use().pendingQueries?.push(p);
            } catch {}
            return p;
          }
        };
      }
      if (prop === 'all') {
        return () => {
          if (typeof target.then === 'function') {
            const p = target.then((res: any) => (Array.isArray(res) ? res : [res]));
            try {
              ctx.use().pendingQueries?.push(p);
            } catch {}
            return p;
          }
        };
      }
      if (prop === 'run') {
        return () => {
          if (typeof target.then === 'function') {
            const p = target.then((res: any) => res);
            try {
              ctx.use().pendingQueries?.push(p);
            } catch {}
            return p;
          }
        };
      }

      const value = Reflect.get(target, prop, receiver);
      if (typeof value === 'function') {
        return function (...args: any[]) {
          const result = value.apply(target, args);
          return createDrizzleProxy(result);
        };
      }
      return value;
    }
  });
}

const ctx = LocalContext.create<{
  tx: TxOrDb
  effects: (() => void | Promise<void>)[]
  pendingQueries?: Promise<any>[]
  sessionMessages?: any[]
}>("database")

export function getSessionMessages(): any[] | undefined {
  try {
    return ctx.use().sessionMessages
  } catch {
    return undefined
  }
}

export function setSessionMessages(messages: any[]) {
  try {
    ctx.use().sessionMessages = messages
  } catch {}
}

export function use<T>(callback: (trx: TxOrDb) => T): T {
  try {
    return callback(ctx.use().tx)
  } catch (err) {
    if (err instanceof LocalContext.NotFound) {
      if (backend === "mysql") {
        if (!mysqlDb) throw new Error("MySQL client not initialized. Await MysqlClient() before calling use().")
        const effects: (() => void | Promise<void>)[] = []
        const pendingQueries: Promise<any>[] = []
        const proxiedDb = createDrizzleProxy(mysqlDb)
        const result = ctx.provide({ effects, tx: proxiedDb as unknown as TxOrDb, pendingQueries }, () => callback(proxiedDb as unknown as TxOrDb))

        if (result instanceof Promise) {
          return result.then(async (val) => {
            while (pendingQueries.length > 0) {
              const queries = [...pendingQueries]
              pendingQueries.length = 0
              await Promise.all(queries)
            }
            for (const effect of effects) await effect()
            return val
          }) as unknown as T
        }

        for (const effect of effects) effect()
        return result
      }
      const effects: (() => void | Promise<void>)[] = []
      const result = ctx.provide({ effects, tx: Client() }, () => callback(Client()))
      for (const effect of effects) effect()
      return result
    }
    throw err
  }
}

export function effect(fn: () => any | Promise<any>) {
  const bound = EffectBridge.bind(fn)
  try {
    ctx.use().effects.push(bound)
  } catch {
    bound()
  }
}

type NotPromise<T> = T extends Promise<any> ? never : T

export function transaction<T>(
  callback: (tx: TxOrDb) => T | Promise<T>,
  options?: {
    behavior?: "deferred" | "immediate" | "exclusive"
  },
): T | Promise<T> {
  // Nested transaction detection: reuse existing context
  try {
    return callback(ctx.use().tx)
  } catch (err) {
    if (!(err instanceof LocalContext.NotFound)) throw err
  }

  if (backend === "mysql") {
    if (!mysqlDb) throw new Error("MySQL client not initialized. Await MysqlClient() before calling use().")
    const effects: (() => void | Promise<void>)[] = []
    const pendingQueries: Promise<any>[] = []
    const db = mysqlDb
    const result = db.transaction(async (tx) => {
      const proxiedTx = createDrizzleProxy(tx)
      const res = ctx.provide({ tx: proxiedTx as unknown as TxOrDb, effects, pendingQueries }, () => callback(proxiedTx as unknown as TxOrDb))
      
      while (pendingQueries.length > 0) {
        const queries = [...pendingQueries]
        pendingQueries.length = 0
        await Promise.all(queries)
      }
      
      return res
    }).then(async (value) => {
      for (const effect of effects) await effect()
      return value
    })
    return result
  }

  const effects: (() => void | Promise<void>)[] = []
  const txCallback = EffectBridge.bind((tx: TxOrDb) => ctx.provide({ tx, effects }, () => callback(tx)))
  const result = Client().transaction(txCallback as any, { behavior: options?.behavior }) as T | Promise<T>
  for (const effect of effects) effect()
  return result
}

export * as Database from "./db"
