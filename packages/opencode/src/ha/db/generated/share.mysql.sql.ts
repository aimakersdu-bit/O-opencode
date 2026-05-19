// AUTO-GENERATED — do not edit manually
// Source: src/share/share.sql.ts

import { bigint, mysqlTable, text, varchar } from "drizzle-orm/mysql-core"
import { SessionTable } from "./session.mysql.sql"

export const SessionShareTable = mysqlTable(
  "session_share",
  {
    time_created: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
    time_updated: bigint({ mode: "number" }).notNull().$onUpdate(() => Date.now()),
    session_id: varchar({ length: 255 }).primaryKey().references(() => SessionTable.id, { onDelete: "cascade" }),
    id: text().notNull(),
    secret: text().notNull(),
    url: text().notNull(),
  },
)
