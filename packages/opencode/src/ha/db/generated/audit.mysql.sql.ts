// AUTO-GENERATED — do not edit manually
// Source: src/audit/audit.sql.ts

import { bigint, int, json, mysqlTable, text, varchar } from "drizzle-orm/mysql-core"
import { AccountTable } from "./account.mysql.sql"

export const AuditLogTable = mysqlTable(
  "audit_log",
  {
    time_created: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
    time_updated: bigint({ mode: "number" }).notNull().$onUpdate(() => Date.now()),
    id: varchar({ length: 255 }).primaryKey(),
    account_id: varchar({ length: 255 }).references(() => AccountTable.id, { onDelete: "set null" }),
    action: text().notNull(),
    details: json(),
  },
)

export const UserUsageTable = mysqlTable(
  "user_usage",
  {
    time_created: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
    time_updated: bigint({ mode: "number" }).notNull().$onUpdate(() => Date.now()),
    account_id: varchar({ length: 255 }).primaryKey().references(() => AccountTable.id, { onDelete: "cascade" }),
    tokens_input: int().notNull().default(0),
    tokens_output: int().notNull().default(0),
    lines_generated: int().notNull().default(0),
  },
)
