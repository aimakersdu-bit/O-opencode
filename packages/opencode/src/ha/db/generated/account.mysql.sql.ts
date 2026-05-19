// AUTO-GENERATED — do not edit manually
// Source: src/account/account.sql.ts

import { bigint, boolean, int, mysqlTable, primaryKey, text, varchar } from "drizzle-orm/mysql-core"
import type { AccessToken, AccountID, OrgID, RefreshToken } from "../../../account/schema"

export const AccountTable = mysqlTable(
  "account",
  {
    time_created: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
    time_updated: bigint({ mode: "number" }).notNull().$onUpdate(() => Date.now()),
    id: varchar({ length: 255 }).$type<AccountID>().primaryKey(),
    email: text().notNull(),
    url: text().notNull(),
    access_token: text().$type<AccessToken>().notNull(),
    refresh_token: text().$type<RefreshToken>().notNull(),
    token_expiry: int(),
  },
)

export const AccountStateTable = mysqlTable(
  "account_state",
  {
    id: int().primaryKey(),
    active_account_id: varchar({ length: 255 }).$type<AccountID>().references(() => AccountTable.id, { onDelete: "set null" }),
    active_org_id: text().$type<OrgID>(),
  },
)

export const ControlAccountTable = mysqlTable(
  "control_account",
  {
    time_created: bigint({ mode: "number" }).notNull().$default(() => Date.now()),
    time_updated: bigint({ mode: "number" }).notNull().$onUpdate(() => Date.now()),
    email: varchar({ length: 255 }).notNull(),
    url: varchar({ length: 255 }).notNull(),
    access_token: text().$type<AccessToken>().notNull(),
    refresh_token: text().$type<RefreshToken>().notNull(),
    token_expiry: int(),
    active: boolean().notNull().$default(() => false),
  },
  (table) => [
    primaryKey({ columns: [table.email, table.url] }),
  ],
)
