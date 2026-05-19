import { describe, expect, test, beforeEach } from "bun:test"
import * as fc from "fast-check"
import { Database } from "@/storage/db"
import { sqliteTable, text } from "drizzle-orm/sqlite-core"

/**
 * Feature: mysql-data-layer-migration, Property 4: Transaction rollback on error
 *
 * For any error thrown inside a Database.transaction() callback,
 * the transaction SHALL be rolled back (no partial writes persisted)
 * and the original error SHALL be re-thrown to the caller.
 *
 * Validates: Requirements 4.4
 */

const TestRollbackTable = sqliteTable("_test_rollback", {
  id: text().primaryKey(),
  value: text().notNull(),
})

// Ensure a fresh SQLite database for each test
beforeEach(() => {
  Database.close()
})

describe("Feature: mysql-data-layer-migration, Property 4: Transaction rollback on error", () => {
  test("error thrown in transaction is re-thrown to caller with same message", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 200 }), (errorMessage) => {
        const thrownError = new Error(errorMessage)
        let caughtError: unknown

        try {
          Database.transaction(() => {
            throw thrownError
          })
        } catch (err) {
          caughtError = err
        }

        expect(caughtError).toBe(thrownError)
      }),
      { numRuns: 100 },
    )
  })

  test("writes inside a failed transaction are not persisted", () => {
    // Create the test table using raw SQL on the underlying connection
    const db = Database.Client()
    db.run(/*sql*/ `CREATE TABLE IF NOT EXISTS _test_rollback (id TEXT PRIMARY KEY, value TEXT NOT NULL)`)

    fc.assert(
      fc.property(
        fc.record({
          id: fc.uuid(),
          value: fc.string({ minLength: 1, maxLength: 100 }),
          errorMessage: fc.string({ minLength: 1, maxLength: 100 }),
        }),
        ({ id, value, errorMessage }) => {
          // Clean up before each iteration
          db.run(/*sql*/ `DELETE FROM _test_rollback`)

          // Attempt a transaction that writes then throws
          try {
            Database.transaction((tx) => {
              ;(tx as typeof db).insert(TestRollbackTable).values({ id, value }).run()
              throw new Error(errorMessage)
            })
          } catch {
            // Expected - error should propagate
          }

          // Verify no data was persisted after rollback
          const rows = Database.use((d) =>
            (d as typeof db).select().from(TestRollbackTable).all(),
          )
          expect(rows).toHaveLength(0)
        },
      ),
      { numRuns: 100 },
    )

    // Cleanup
    db.run(/*sql*/ `DROP TABLE IF EXISTS _test_rollback`)
  })

  test("effects are NOT executed when transaction throws", () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 100 }),
        fc.integer({ min: 1, max: 10 }),
        (errorMessage, effectCount) => {
          let effectsExecuted = 0

          try {
            Database.transaction(() => {
              for (let i = 0; i < effectCount; i++) {
                Database.effect(() => {
                  effectsExecuted++
                })
              }
              throw new Error(errorMessage)
            })
          } catch {
            // Expected
          }

          expect(effectsExecuted).toBe(0)
        },
      ),
      { numRuns: 100 },
    )
  })

  test("effects ARE executed when transaction succeeds", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10 }), (effectCount) => {
        let effectsExecuted = 0

        Database.transaction(() => {
          for (let i = 0; i < effectCount; i++) {
            Database.effect(() => {
              effectsExecuted++
            })
          }
          return "ok"
        })

        expect(effectsExecuted).toBe(effectCount)
      }),
      { numRuns: 100 },
    )
  })

  test("random error types are preserved through transaction rollback", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string({ minLength: 1, maxLength: 100 }).map((msg) => new Error(msg)),
          fc.string({ minLength: 1, maxLength: 100 }).map((msg) => new TypeError(msg)),
          fc.string({ minLength: 1, maxLength: 100 }).map((msg) => new RangeError(msg)),
        ),
        (error) => {
          let caughtError: unknown

          try {
            Database.transaction(() => {
              throw error
            })
          } catch (err) {
            caughtError = err
          }

          // The exact same error object is re-thrown
          expect(caughtError).toBe(error)
          expect((caughtError as Error).message).toBe(error.message)
          expect((caughtError as Error).constructor).toBe(error.constructor)
        },
      ),
      { numRuns: 100 },
    )
  })
})
