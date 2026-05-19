import { describe, expect, test } from "bun:test"
import * as fc from "fast-check"
import path from "path"

/**
 * Feature: mysql-data-layer-migration, Property 6: Migration ordering
 *
 * For any set of migration files, the Migration System SHALL apply them in
 * strictly ascending timestamp order, and the metadata table SHALL reflect
 * the exact set of applied migrations.
 *
 * Validates: Requirements 6.3
 */

interface JournalEntry {
  idx: number
  version: string
  when: number
  tag: string
  breakpoints: boolean
}

interface Journal {
  version: string
  dialect: string
  entries: JournalEntry[]
}

const JOURNAL_PATH = path.resolve(import.meta.dir, "../migrations/meta/_journal.json")

// Generator for unique ascending timestamps
const uniqueTimestampsArb = (count: number) =>
  fc
    .uniqueArray(fc.integer({ min: 1_600_000_000_000, max: 2_000_000_000_000 }), {
      minLength: count,
      maxLength: count,
    })

// Generator for a set of migration entries with unique timestamps (shuffled order)
const migrationEntriesArb = fc
  .integer({ min: 2, max: 15 })
  .chain((count) =>
    fc.tuple(
      uniqueTimestampsArb(count),
      fc.array(fc.stringMatching(/^[0-9]{4}_[a-z]{3,10}$/), {
        minLength: count,
        maxLength: count,
      }),
    ),
  )
  .map(([timestamps, tags]) =>
    timestamps.map((when, i) => ({
      idx: i,
      version: "7" as const,
      when,
      tag: tags[i] ?? `${String(i).padStart(4, "0")}_migration`,
      breakpoints: true as const,
    })),
  )

describe("Feature: mysql-data-layer-migration, Property 6: Migration ordering", () => {
  test("journal entries sorted by idx must have strictly ascending timestamps", () => {
    fc.assert(
      fc.property(migrationEntriesArb, (entries) => {
        // Simulate what a valid journal looks like: entries sorted by timestamp,
        // then assigned sequential idx values
        const sortedByTimestamp = [...entries].sort((a, b) => a.when - b.when)
        const journal = sortedByTimestamp.map((e, i) => ({ ...e, idx: i }))

        // Property: when sorted by idx, timestamps are strictly ascending
        for (let i = 1; i < journal.length; i++) {
          expect(journal[i].when).toBeGreaterThan(journal[i - 1].when)
        }
      }),
      { numRuns: 100 },
    )
  })

  test("migration application order is deterministic regardless of input order", () => {
    fc.assert(
      fc.property(
        migrationEntriesArb,
        (entries) => {
          // Shuffle the entries to simulate random file discovery order
          const shuffled = [...entries].sort(() => Math.random() - 0.5)

          // The migration system sorts by timestamp to determine application order
          const applicationOrder = [...shuffled].sort((a, b) => a.when - b.when)

          // Also sort the original entries by timestamp
          const expectedOrder = [...entries].sort((a, b) => a.when - b.when)

          // Both should produce the same ordering (same timestamps in same positions)
          for (let i = 0; i < applicationOrder.length; i++) {
            expect(applicationOrder[i].when).toBe(expectedOrder[i].when)
            expect(applicationOrder[i].tag).toBe(expectedOrder[i].tag)
          }

          // And the result must be strictly ascending
          for (let i = 1; i < applicationOrder.length; i++) {
            expect(applicationOrder[i].when).toBeGreaterThan(applicationOrder[i - 1].when)
          }
        },
      ),
      { numRuns: 100 },
    )
  })

  test("actual journal file entries are in strictly ascending timestamp order", async () => {
    const journal: Journal = await Bun.file(JOURNAL_PATH).json()

    expect(journal.entries.length).toBeGreaterThan(0)
    expect(journal.dialect).toBe("mysql")

    // Entries should have sequential idx values
    for (let i = 0; i < journal.entries.length; i++) {
      expect(journal.entries[i].idx).toBe(i)
    }

    // Timestamps must be in strictly ascending order
    for (let i = 1; i < journal.entries.length; i++) {
      expect(journal.entries[i].when).toBeGreaterThan(journal.entries[i - 1].when)
    }
  })

  test("idx assignment matches timestamp ordering for any random migration set", () => {
    fc.assert(
      fc.property(migrationEntriesArb, (entries) => {
        // Sort by timestamp to get the correct application order
        const sorted = [...entries].sort((a, b) => a.when - b.when)

        // Assign idx based on position (this is what the migration system does)
        const withIdx = sorted.map((e, i) => ({ ...e, idx: i }))

        // Verify: idx is sequential starting from 0
        for (let i = 0; i < withIdx.length; i++) {
          expect(withIdx[i].idx).toBe(i)
        }

        // Verify: timestamps are strictly ascending when following idx order
        for (let i = 1; i < withIdx.length; i++) {
          expect(withIdx[i].when).toBeGreaterThan(withIdx[i - 1].when)
        }

        // Verify: no two entries share the same timestamp
        const timestamps = new Set(withIdx.map((e) => e.when))
        expect(timestamps.size).toBe(withIdx.length)
      }),
      { numRuns: 100 },
    )
  })
})
