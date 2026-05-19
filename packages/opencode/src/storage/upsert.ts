import { backend, type TxOrDb } from "./db"
import type { SQLiteTable } from "drizzle-orm/sqlite-core"
import type { MySqlTable } from "drizzle-orm/mysql-core"
import type { InferInsertModel } from "drizzle-orm"

type Table = SQLiteTable | MySqlTable

/**
 * Backend-agnostic upsert helper.
 *
 * For SQLite: uses `.onConflictDoUpdate({ target, set })`
 * For MySQL: uses `.onDuplicateKeyUpdate({ set })`
 *
 * MySQL does not need a `target` because `ON DUPLICATE KEY UPDATE` implicitly
 * uses the primary key / unique constraint that caused the conflict.
 */
export function upsert<T extends Table>(
  db: TxOrDb,
  table: T,
  values: InferInsertModel<T>,
  opts: {
    target: any
    set: Record<string, unknown>
  },
) {
  if (backend === "mysql") {
    return (db as any).insert(table).values(values).onDuplicateKeyUpdate({ set: opts.set })
  }
  return (db as any).insert(table).values(values).onConflictDoUpdate({ target: opts.target, set: opts.set })
}
