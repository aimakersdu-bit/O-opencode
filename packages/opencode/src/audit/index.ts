import { Effect, Layer, Option, Context } from "effect"
import { Database } from "@/storage/db"
import { AuditLogTable, UserUsageTable } from "./audit.sql"
import { Account } from "@/account/account"
import { sql } from "drizzle-orm"
import { upsert } from "@/storage/upsert"
import crypto from "crypto"

export interface Interface {
  readonly logAction: (
    action: string,
    details?: any,
  ) => Effect.Effect<void>
  readonly recordUsage: (
    tokensInput: number,
    tokensOutput: number,
    linesGenerated: number,
  ) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Audit") {}

export const layer: Layer.Layer<Service, never, Account.Service> = Layer.effect(
  Service,
  Effect.gen(function* () {
    const accountSvc = yield* Account.Service

    const getActiveAccountId = () =>
      accountSvc.active().pipe(
        Effect.map((opt) => Option.map(opt, (info) => info.id)),
        Effect.map(Option.getOrNull),
        Effect.catch(() => Effect.succeed(null)),
      )

    const logAction = Effect.fn("Audit.logAction")(function* (action: string, details?: any) {
      const accountId = yield* getActiveAccountId()
      yield* Effect.tryPromise({
        try: async () => {
          await Database.use(async (db) => {
            await db.insert(AuditLogTable).values({
              id: crypto.randomUUID(),
              account_id: accountId,
              action,
              details: details ? details : null,
            }).run()
          })
        },
        catch: (error) => new Error(`Failed to write audit log: ${error}`),
      }).pipe(Effect.catch(() => Effect.void))
    })

    const recordUsage = Effect.fn("Audit.recordUsage")(function* (
      tokensInput: number,
      tokensOutput: number,
      linesGenerated: number,
    ) {
      const accountId = yield* getActiveAccountId()
      if (!accountId) return // No active logged-in user, skip telemetry tracking for anonymous sessions

      yield* Effect.tryPromise({
        try: async () => {
          await Database.use(async (db) => {
            await upsert(
              db,
              UserUsageTable,
              {
                account_id: accountId,
                tokens_input: tokensInput,
                tokens_output: tokensOutput,
                lines_generated: linesGenerated,
              },
              {
                target: UserUsageTable.account_id,
                set: {
                  tokens_input: sql`${UserUsageTable.tokens_input} + ${tokensInput}`,
                  tokens_output: sql`${UserUsageTable.tokens_output} + ${tokensOutput}`,
                  lines_generated: sql`${UserUsageTable.lines_generated} + ${linesGenerated}`,
                },
              },
            ).run()
          })
        },
        catch: (error) => new Error(`Failed to update user usage statistics: ${error}`),
      }).pipe(Effect.catch(() => Effect.void))
    })

    return Service.of({
      logAction,
      recordUsage,
    })
  }),
)

export const defaultLayer = layer.pipe(Layer.provide(Account.defaultLayer))

export * as Audit from "./index"
