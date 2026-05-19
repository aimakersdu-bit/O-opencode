const tables = process.env.OPENCODE_STORAGE_MYSQL_URL
  ? await import("../../ha/db/generated")
  : await import("./sqlite")

export const SessionTable = tables.SessionTable
export const MessageTable = tables.MessageTable
export const PartTable = tables.PartTable
export const TodoTable = tables.TodoTable
export const SessionMessageTable = tables.SessionMessageTable
export const PermissionTable = tables.PermissionTable
export const AccountTable = tables.AccountTable
export const AccountStateTable = tables.AccountStateTable
export const ControlAccountTable = tables.ControlAccountTable
export const ProjectTable = tables.ProjectTable
export const WorkspaceTable = tables.WorkspaceTable
export const SessionShareTable = tables.SessionShareTable
export const EventSequenceTable = tables.EventSequenceTable
export const EventTable = tables.EventTable
export const DataMigrationTable = tables.DataMigrationTable
