// AUTO-GENERATED — do not edit manually
// Source: src/session/session.sql.ts

import { bigint, double, index, int, json, mysqlTable, primaryKey, text, varchar } from "drizzle-orm/mysql-core"
import { ProjectTable } from "./project.mysql.sql"
import type { MessageV2 } from "../../../session/message-v2"
import type { SessionMessage } from "@opencode-ai/core/session-message"
import type { Snapshot } from "../../../snapshot"
import type { Permission } from "../../../permission"
import type { ProjectID } from "../../../project/schema"
import type { SessionID, MessageID, PartID } from "../../../session/schema"
import type { WorkspaceID } from "../../../control-plane/schema"
type PartData = any
type InfoData = any
type SessionMessageData = any

export const SessionTable = mysqlTable(
  "session",
  {
    time_created: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
    time_updated: bigint({ mode: "number" }).notNull().$onUpdate(() => Date.now()),
    id: varchar({ length: 255 }).$type<SessionID>().primaryKey(),
    project_id: varchar({ length: 255 }).$type<ProjectID>().notNull().references(() => ProjectTable.id, { onDelete: "cascade" }),
    workspace_id: varchar({ length: 255 }).$type<WorkspaceID>(),
    parent_id: varchar({ length: 255 }).$type<SessionID>(),
    slug: text().notNull(),
    directory: text().notNull(),
    path: text(),
    title: text().notNull(),
    version: text().notNull(),
    share_url: text(),
    summary_additions: int(),
    summary_deletions: int(),
    summary_files: int(),
    summary_diffs: json().$type<Snapshot.FileDiff[]>(),
    metadata: json().$type<Record<string, unknown>>(),
    cost: double().notNull().default(0),
    tokens_input: int().notNull().default(0),
    tokens_output: int().notNull().default(0),
    tokens_reasoning: int().notNull().default(0),
    tokens_cache_read: int().notNull().default(0),
    tokens_cache_write: int().notNull().default(0),
    revert: json().$type<{ messageID: MessageID; partID?: PartID; snapshot?: string; diff?: string }>(),
    permission: json().$type<Permission.Ruleset>(),
    agent: text(),
    model: json().$type<{ id: string; providerID: string; variant?: string }>(),
    time_compacting: bigint({ mode: "number" }),
    time_archived: bigint({ mode: "number" }),
  },
  (table) => [
    index("session_project_idx").on(table.project_id),
    index("session_workspace_idx").on(table.workspace_id),
    index("session_parent_idx").on(table.parent_id),
  ],
)

export const MessageTable = mysqlTable(
  "message",
  {
    time_created: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
    time_updated: bigint({ mode: "number" }).notNull().$onUpdate(() => Date.now()),
    id: varchar({ length: 255 }).$type<MessageID>().primaryKey(),
    session_id: varchar({ length: 255 }).$type<SessionID>().notNull().references(() => SessionTable.id, { onDelete: "cascade" }),
    data: json().$type<InfoData>().notNull(),
  },
  (table) => [
    index("message_session_time_created_id_idx").on(table.session_id, table.time_created, table.id),
  ],
)

export const PartTable = mysqlTable(
  "part",
  {
    time_created: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
    time_updated: bigint({ mode: "number" }).notNull().$onUpdate(() => Date.now()),
    id: varchar({ length: 255 }).$type<PartID>().primaryKey(),
    message_id: varchar({ length: 255 }).$type<MessageID>().notNull().references(() => MessageTable.id, { onDelete: "cascade" }),
    session_id: varchar({ length: 255 }).$type<SessionID>().notNull(),
    data: json().$type<PartData>().notNull(),
  },
  (table) => [
    index("part_message_id_id_idx").on(table.message_id, table.id),
    index("part_session_idx").on(table.session_id),
  ],
)

export const TodoTable = mysqlTable(
  "todo",
  {
    time_created: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
    time_updated: bigint({ mode: "number" }).notNull().$onUpdate(() => Date.now()),
    session_id: varchar({ length: 255 }).$type<SessionID>().notNull().references(() => SessionTable.id, { onDelete: "cascade" }),
    content: text().notNull(),
    status: text().notNull(),
    priority: text().notNull(),
    position: int().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.session_id, table.position] }),
    index("todo_session_idx").on(table.session_id),
  ],
)

export const SessionMessageTable = mysqlTable(
  "session_message",
  {
    time_created: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
    time_updated: bigint({ mode: "number" }).notNull().$onUpdate(() => Date.now()),
    id: varchar({ length: 255 }).$type<SessionMessage.ID>().primaryKey(),
    session_id: varchar({ length: 255 }).$type<SessionID>().notNull().references(() => SessionTable.id, { onDelete: "cascade" }),
    type: varchar({ length: 255 }).$type<SessionMessage.Type>().notNull(),
    data: json().$type<SessionMessageData>().notNull(),
  },
  (table) => [
    index("session_message_session_idx").on(table.session_id),
    index("session_message_session_type_idx").on(table.session_id, table.type),
    index("session_message_time_created_idx").on(table.time_created),
  ],
)

export const PermissionTable = mysqlTable(
  "permission",
  {
    time_created: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
    time_updated: bigint({ mode: "number" }).notNull().$onUpdate(() => Date.now()),
    project_id: varchar({ length: 255 }).primaryKey().references(() => ProjectTable.id, { onDelete: "cascade" }),
    data: json().$type<Permission.Ruleset>().notNull(),
  },
)
