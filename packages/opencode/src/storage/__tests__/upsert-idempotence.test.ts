import { describe, expect, test, beforeEach } from "bun:test"
import * as fc from "fast-check"
import { Database } from "@/storage/db"
import { upsert } from "@/storage/upsert"
import { sqliteTable, text } from "drizzle-orm/sqlite-core"

/**
 * Feature: mysql-data-layer-migration, Property 5: Upsert idempotence
 *
 * For any valid row data and table with a unique constraint on the conflict target,
 * calling insert with conflict resolution twice with the same primary key SHALL result
 * in exactly one row in the table with the values from the `set` clause of the second call.
 *
 * Validates: Requirements 5.1, 5.3
 */

const TestUpsertTable = sqliteTable("_test_upsert", {
  id: text().primaryKey(),
  value: text().notNull(),
})

beforeEach(() => {
  Database.close()
})

describe("Feature: mysql-data-layer-migration, Property 5: Upsert idempotence", () => {
  test("upserting twice with same PK results in single row with second call values", () => {
    const db = Database.Client()
    db.run(/*sql*/ `CREATE TABLE IF NOT EXISTS _test_upsert (id TEXT PRIMARY KEY, value TEXT NOT NULL)`)

    fc.assert(
      fc.property(
        fc.record({
          id: fc.uuid(),
          firstValue: fc.string({ minLength: 1, maxLength: 200 }),
          secondValue: fc.string({ minLength: 1, maxLength: 200 }),
        }),
        ({ id, firstValue, secondValue }) => {
          // Clean slate for each iteration
          db.run(/*sql*/ `DELETE FROM _test_upsert`)

          // First upsert
          Database.use((d) =>
            upsert(d, TestUpsertTable, { id, value: firstValue }, {
              target: TestUpsertTable.id,
              set: { value: firstValue },
            }).run(),
          )

          // Second upsert with same PK but different value
          Database.use((d) =>
            upsert(d, TestUpsertTable, { id, value: secondValue }, {
              target: TestUpsertTable.id,
              set: { value: secondValue },
            }).run(),
          )

          // Verify exactly one row exists
          const rows = Database.use((d) =>
            (d as ReturnType<typeof Database.Client>).select().from(TestUpsertTable).all(),
          )
          expect(rows).toHaveLength(1)

          // Verify the row has the second call's values
          expect(rows[0].id).toBe(id)
          expect(rows[0].value).toBe(secondValue)
        },
      ),
      { numRuns: 100 },
    )

    db.run(/*sql*/ `DROP TABLE IF EXISTS _test_upsert`)
  })

  test("upserting same PK multiple times always yields single row with latest value", () => {
    const db = Database.Client()
    db.run(/*sql*/ `CREATE TABLE IF NOT EXISTS _test_upsert (id TEXT PRIMARY KEY, value TEXT NOT NULL)`)

    fc.assert(
      fc.property(
        fc.uuid(),
        fc.array(fc.string({ minLength: 1, maxLength: 100 }), { minLength: 2, maxLength: 10 }),
        (id, values) => {
          db.run(/*sql*/ `DELETE FROM _test_upsert`)

          // Upsert the same PK with each value in sequence
          for (const value of values) {
            Database.use((d) =>
              upsert(d, TestUpsertTable, { id, value }, {
                target: TestUpsertTable.id,
                set: { value },
              }).run(),
            )
          }

          // Verify exactly one row with the last value
          const rows = Database.use((d) =>
            (d as ReturnType<typeof Database.Client>).select().from(TestUpsertTable).all(),
          )
          expect(rows).toHaveLength(1)
          expect(rows[0].id).toBe(id)
          expect(rows[0].value).toBe(values[values.length - 1])
        },
      ),
      { numRuns: 100 },
    )

    db.run(/*sql*/ `DROP TABLE IF EXISTS _test_upsert`)
  })

  test("upsert with distinct PKs creates separate rows", () => {
    const db = Database.Client()
    db.run(/*sql*/ `CREATE TABLE IF NOT EXISTS _test_upsert (id TEXT PRIMARY KEY, value TEXT NOT NULL)`)

    fc.assert(
      fc.property(
        fc.uniqueArray(fc.uuid(), { minLength: 2, maxLength: 10 }),
        fc.string({ minLength: 1, maxLength: 100 }),
        (ids, value) => {
          db.run(/*sql*/ `DELETE FROM _test_upsert`)

          for (const id of ids) {
            Database.use((d) =>
              upsert(d, TestUpsertTable, { id, value }, {
                target: TestUpsertTable.id,
                set: { value },
              }).run(),
            )
          }

          const rows = Database.use((d) =>
            (d as ReturnType<typeof Database.Client>).select().from(TestUpsertTable).all(),
          )
          expect(rows).toHaveLength(ids.length)
        },
      ),
      { numRuns: 100 },
    )

    db.run(/*sql*/ `DROP TABLE IF EXISTS _test_upsert`)
  })
})
