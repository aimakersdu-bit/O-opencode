// AUTO-GENERATED — do not edit manually
// Source: src/data-migration.sql.ts

import { bigint, mysqlTable, varchar } from "drizzle-orm/mysql-core"

export const DataMigrationTable = mysqlTable(
  "data_migration",
  {
    name: varchar({ length: 255 }).primaryKey(),
    time_completed: bigint({ mode: "number" }).notNull(),
  },
)
