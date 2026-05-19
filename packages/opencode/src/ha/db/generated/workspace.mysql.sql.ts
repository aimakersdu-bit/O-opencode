// AUTO-GENERATED — do not edit manually
// Source: src/control-plane/workspace.sql.ts

import { bigint, json, mysqlTable, text, varchar } from "drizzle-orm/mysql-core"
import { ProjectTable } from "./project.mysql.sql"
import type { ProjectID } from "../../../project/schema"
import type { WorkspaceID } from "../../../control-plane/schema"

export const WorkspaceTable = mysqlTable(
  "workspace",
  {
    id: varchar({ length: 255 }).$type<WorkspaceID>().primaryKey(),
    type: text().notNull(),
    name: text().notNull().default(""),
    branch: text(),
    directory: text(),
    extra: json(),
    project_id: varchar({ length: 255 }).$type<ProjectID>().notNull().references(() => ProjectTable.id, { onDelete: "cascade" }),
    time_used: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
  },
)
