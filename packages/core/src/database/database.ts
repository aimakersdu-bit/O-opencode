export * as Database from "./database"

import { EffectDrizzleSqlite } from "@opencode-ai/effect-drizzle-sqlite"
import { layer as sqliteLayer } from "#sqlite"
import { Context, Effect, Layer } from "effect"
import { Global } from "../global"
import { Flag } from "../flag/flag"
import { isAbsolute, join } from "path"
import fs from "fs"
import { DatabaseMigration } from "./migration"
import { InstallationChannel } from "../installation/version"
import { makeGlobalNode } from "../effect/app-node"

const makeDatabase = EffectDrizzleSqlite.makeWithDefaults()
type DatabaseShape = Effect.Success<typeof makeDatabase>

export interface Interface {
  db: DatabaseShape
}

export class Service extends Context.Service<Service, Interface>()("@opencode/v2/storage/Database") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = yield* makeDatabase

    yield* db.run("PRAGMA journal_mode = WAL")
    yield* db.run("PRAGMA synchronous = NORMAL")
    yield* db.run("PRAGMA busy_timeout = 5000")
    yield* db.run("PRAGMA cache_size = -64000")
    yield* db.run("PRAGMA foreign_keys = ON")
    yield* db.run("PRAGMA wal_checkpoint(PASSIVE)")
    yield* DatabaseMigration.apply(db)

    return { db }
  }).pipe(Effect.orDie),
)

export function layerFromPath(filename: string) {
  return layer.pipe(Layer.provide(sqliteLayer({ filename })))
}

export function migrateAndResolveDatabasePath(dataDir: string, targetFilename = "opencode-baixin.db") {
  const targetPath = join(dataDir, targetFilename)

  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true })
      return targetPath
    }

    const entries = fs.readdirSync(dataDir)
    const dbFiles = entries
      .filter((file) => /^opencode.*\.db$/i.test(file) && !/\.db-(wal|shm)$/i.test(file))
      .map((file) => {
        const fullPath = join(dataDir, file)
        try {
          const stat = fs.statSync(fullPath)
          return { name: file, fullPath, mtimeMs: stat.mtimeMs, isFile: stat.isFile() }
        } catch {
          return null
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null && item.isFile)

    if (dbFiles.length === 0) {
      return targetPath
    }

    dbFiles.sort((a, b) => b.mtimeMs - a.mtimeMs)
    const latest = dbFiles[0]

    if (latest.name === targetFilename) {
      return targetPath
    }

    fs.copyFileSync(latest.fullPath, targetPath)

    const sourceWal = `${latest.fullPath}-wal`
    const sourceShm = `${latest.fullPath}-shm`
    const targetWal = `${targetPath}-wal`
    const targetShm = `${targetPath}-shm`

    if (fs.existsSync(sourceWal)) {
      try {
        fs.copyFileSync(sourceWal, targetWal)
      } catch {}
    }
    if (fs.existsSync(sourceShm)) {
      try {
        fs.copyFileSync(sourceShm, targetShm)
      } catch {}
    }
  } catch (error) {
    console.error("[Database] Failed during database auto-migration:", error)
  }

  return targetPath
}

export function path() {
  if (Flag.OPENCODE_DB) {
    if (Flag.OPENCODE_DB === ":memory:" || isAbsolute(Flag.OPENCODE_DB)) return Flag.OPENCODE_DB
    return join(Global.Path.data, Flag.OPENCODE_DB)
  }
  return migrateAndResolveDatabasePath(Global.Path.data, "opencode-baixin.db")
}

export const node = makeGlobalNode({ service: Service, layer: layerFromPath(path()), deps: [] })

