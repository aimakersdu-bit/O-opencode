import path from "path"
import fs from "fs"
import type { MySql2Database } from "drizzle-orm/mysql2"

declare const OPENCODE_MYSQL_MIGRATIONS:
  | {
      journal: {
        entries: {
          idx: number
          version: string
          when: number
          tag: string
          breakpoints: boolean
        }[]
      }
      migrations: Record<string, string>
    }
  | undefined

export namespace MysqlMigrate {
  export async function apply(db: MySql2Database) {
    let journal: any
    let migrationsMap: Record<string, string> = {}

    if (typeof OPENCODE_MYSQL_MIGRATIONS !== "undefined") {
      journal = OPENCODE_MYSQL_MIGRATIONS.journal
      migrationsMap = OPENCODE_MYSQL_MIGRATIONS.migrations
    } else {
      const migrationsDir = path.join(import.meta.dirname, "migrations")
      const journalPath = path.join(migrationsDir, "meta/_journal.json")
      if (fs.existsSync(journalPath)) {
        journal = JSON.parse(fs.readFileSync(journalPath, "utf-8"))
        for (const entry of journal.entries) {
          const sqlPath = path.join(migrationsDir, entry.tag, "migration.sql")
          if (fs.existsSync(sqlPath)) {
            migrationsMap[entry.tag] = fs.readFileSync(sqlPath, "utf-8")
          }
        }
      }
    }

    if (!journal || !journal.entries) {
      return
    }

    const crypto = require("crypto")
    const migrations = journal.entries.map((entry: any) => {
      const query = migrationsMap[entry.tag] || ""
      const sqlStatements = query
        .split(";")
        .map((s: string) => s.trim())
        .filter((s: string) => s.length > 0)
      const hash = crypto.createHash("sha256").update(query).digest("hex")

      return {
        sql: sqlStatements,
        bps: entry.breakpoints,
        folderMillis: entry.when * 1000,
        hash: hash,
        name: entry.tag,
      }
    })

    await (db as any).dialect.migrate(migrations, (db as any).session, {
      migrationsTable: "__drizzle_migrations",
    })
  }
}
