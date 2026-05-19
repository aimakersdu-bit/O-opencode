// AUTO-GENERATED — do not edit manually
// Source: src/sync/event.sql.ts

import { int, json, mysqlTable, text, varchar } from "drizzle-orm/mysql-core"

export const EventSequenceTable = mysqlTable(
  "event_sequence",
  {
    aggregate_id: varchar({ length: 255 }).primaryKey(),
    seq: int().notNull(),
    owner_id: text(),
  },
)

export const EventTable = mysqlTable(
  "event",
  {
    id: varchar({ length: 255 }).primaryKey(),
    aggregate_id: varchar({ length: 255 }).notNull().references(() => EventSequenceTable.aggregate_id, { onDelete: "cascade" }),
    seq: int().notNull(),
    type: text().notNull(),
    data: json().$type<Record<string, unknown>>().notNull(),
  },
)
