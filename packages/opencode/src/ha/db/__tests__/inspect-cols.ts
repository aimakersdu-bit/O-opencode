import { getTableColumns } from "drizzle-orm"
import { getTableConfig } from "drizzle-orm/sqlite-core"
import { getTableConfig as getMysqlTableConfig } from "drizzle-orm/mysql-core"
import { SessionTable } from "../../../session/session.sql"
import { SessionTable as MysqlSession } from "../generated/session.mysql.sql"
import { ControlAccountTable } from "../../../account/account.sql"

const cols = getTableColumns(SessionTable)
const summaryDiffs = cols.summary_diffs as any
console.log("summary_diffs columnType:", summaryDiffs.columnType)
console.log("summary_diffs dataType:", summaryDiffs.dataType)
console.log("summary_diffs mode:", (summaryDiffs as any).mode)
console.log("summary_diffs config:", JSON.stringify((summaryDiffs as any).config))

const timeCreated = cols.time_created as any
console.log("\ntime_created columnType:", timeCreated.columnType)
console.log("time_created dataType:", timeCreated.dataType)
console.log("time_created mode:", timeCreated.mode)
console.log("time_created config:", JSON.stringify(timeCreated.config))

// Check MySQL bigint
const mysqlCols = getTableColumns(MysqlSession) as any
const mysqlTimeCreated = mysqlCols.time_created
console.log("\nmysql time_created columnType:", mysqlTimeCreated.columnType)
console.log("mysql time_created dataType:", mysqlTimeCreated.dataType)

const mysqlSummaryDiffs = mysqlCols.summary_diffs
console.log("\nmysql summary_diffs columnType:", mysqlSummaryDiffs.columnType)
console.log("mysql summary_diffs dataType:", mysqlSummaryDiffs.dataType)

// Check boolean
const controlCols = getTableColumns(ControlAccountTable) as any
const active = controlCols.active
console.log("\nactive columnType:", active.columnType)
console.log("active mode:", active.mode)
console.log("active config:", JSON.stringify(active.config))

// Check FK columns
const config = getTableConfig(SessionTable)
console.log("\nSQLite session indexes:", config.indexes.map(i => ({ name: i.config.name, columns: i.config.columns.map((c: any) => c.name) })))

const mysqlConfig = getMysqlTableConfig(MysqlSession as any)
console.log("MySQL session indexes:", mysqlConfig.indexes.map(i => ({ name: i.config.name, columns: i.config.columns.map((c: any) => c.name) })))

// Check FK columns in workspace
import { WorkspaceTable } from "../../../control-plane/workspace.sql"
const wsConfig = getTableConfig(WorkspaceTable)
console.log("\nSQLite workspace foreignKeys:", wsConfig.foreignKeys.map(fk => ({ columns: fk.reference().columns.map((c: any) => c.name) })))

process.exit(0)
