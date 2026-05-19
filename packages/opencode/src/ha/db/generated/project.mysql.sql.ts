// AUTO-GENERATED — do not edit manually
// Source: src/project/project.sql.ts

import { bigint, json, mysqlTable, text, varchar } from "drizzle-orm/mysql-core"
import type { ProjectID } from "../../../project/schema"

export const ProjectTable = mysqlTable(
  "project",
  {
    time_created: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
    time_updated: bigint({ mode: "number" }).notNull().$onUpdate(() => Date.now()),
    id: varchar({ length: 255 }).$type<ProjectID>().primaryKey(),
    worktree: text().notNull(),
    vcs: text(),
    name: text(),
    icon_url: text(),
    icon_url_override: text(),
    icon_color: text(),
    time_initialized: bigint({ mode: "number" }),
    sandboxes: json().$type<string[]>().notNull(),
    commands: json().$type<{ start?: string }>(),
  },
)
