import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core"
import { AccountTable } from "../account/account.sql"
import { Timestamps } from "../storage/schema.sql"

export const AuditLogTable = sqliteTable("audit_log", {
  id: text().primaryKey(),
  account_id: text().references(() => AccountTable.id, { onDelete: "set null" }),
  action: text().notNull(),
  details: text({ mode: "json" }),
  ...Timestamps,
})

export const UserUsageTable = sqliteTable("user_usage", {
  account_id: text()
    .primaryKey()
    .references(() => AccountTable.id, { onDelete: "cascade" }),
  tokens_input: integer().notNull().default(0),
  tokens_output: integer().notNull().default(0),
  lines_generated: integer().notNull().default(0),
  ...Timestamps,
})
