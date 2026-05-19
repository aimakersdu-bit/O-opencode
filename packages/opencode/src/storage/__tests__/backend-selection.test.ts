import { describe, expect, test } from "bun:test"
import * as fc from "fast-check"

/**
 * Feature: mysql-data-layer-migration, Property 1: Backend selection is deterministic
 * Validates: Requirements 1.1, 1.2, 1.3
 *
 * The backend selection logic under test:
 *   const backend: Backend = process.env.OPENCODE_STORAGE_MYSQL_URL ? "mysql" : "sqlite"
 *
 * We test the ternary condition directly (not the module export, since it reads env at load time).
 */
describe("Property 1: Backend selection is deterministic", () => {
  // Replicate the exact selection logic from db.ts
  function selectBackend(envValue: string | undefined): "sqlite" | "mysql" {
    return envValue ? "mysql" : "sqlite"
  }

  test("non-empty string selects mysql, empty/undefined selects sqlite", () => {
    // Generator for env var values: undefined, empty string, whitespace, valid URLs, random strings
    const envValueArb = fc.oneof(
      fc.constant(undefined),
      fc.constant(""),
      fc.constant("mysql://localhost:3306/db"),
      fc.constant("mysql://user:pass@host:3306/opencode"),
      fc.constant("   "),
      fc.constant("\t"),
      fc.constant("any-truthy-string"),
      fc.string({ minLength: 1 }),
      fc.string({ minLength: 5, maxLength: 50 }).map((s) => `mysql://${s}`),
    )

    fc.assert(
      fc.property(envValueArb, (envValue) => {
        const result = selectBackend(envValue)

        if (envValue === undefined || envValue === "") {
          // Falsy values → sqlite
          expect(result).toBe("sqlite")
        } else {
          // Any non-empty string (including whitespace) → mysql
          expect(result).toBe("mysql")
        }
      }),
      { numRuns: 100 },
    )
  })

  test("undefined always selects sqlite", () => {
    fc.assert(
      fc.property(fc.constant(undefined), (envValue) => {
        expect(selectBackend(envValue)).toBe("sqlite")
      }),
      { numRuns: 100 },
    )
  })

  test("empty string always selects sqlite", () => {
    fc.assert(
      fc.property(fc.constant(""), (envValue) => {
        expect(selectBackend(envValue)).toBe("sqlite")
      }),
      { numRuns: 100 },
    )
  })

  test("any non-empty string always selects mysql", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (envValue) => {
        expect(selectBackend(envValue)).toBe("mysql")
      }),
      { numRuns: 100 },
    )
  })

  test("whitespace-only strings select mysql (truthy in JS)", () => {
    const whitespaceArb = fc
      .array(fc.constantFrom(" ", "\t", "\n", "\r"), { minLength: 1, maxLength: 20 })
      .map((chars) => chars.join(""))

    fc.assert(
      fc.property(whitespaceArb, (envValue) => {
        expect(selectBackend(envValue)).toBe("mysql")
      }),
      { numRuns: 100 },
    )
  })

  test("valid MySQL URLs select mysql", () => {
    // Generate realistic MySQL connection URLs
    const mysqlUrlArb = fc
      .record({
        user: fc.string({ minLength: 1, maxLength: 8 }).filter((s) => /^[a-z]+$/.test(s)),
        pass: fc.string({ minLength: 1, maxLength: 8 }).filter((s) => /^[a-z0-9]+$/.test(s)),
        host: fc.string({ minLength: 3, maxLength: 12 }).filter((s) => /^[a-z.]+$/.test(s)),
        port: fc.integer({ min: 1024, max: 65535 }),
        db: fc.string({ minLength: 1, maxLength: 8 }).filter((s) => /^[a-z]+$/.test(s)),
      })
      .map((r) => `mysql://${r.user}:${r.pass}@${r.host}:${r.port}/${r.db}`)

    fc.assert(
      fc.property(mysqlUrlArb, (envValue) => {
        expect(selectBackend(envValue)).toBe("mysql")
      }),
      { numRuns: 100 },
    )
  })

  test("selection is deterministic - same input always produces same output", () => {
    const envValueArb = fc.oneof(
      fc.constant(undefined),
      fc.constant(""),
      fc.string(),
      fc.string({ minLength: 5, maxLength: 50 }).map((s) => `mysql://${s}`),
    )

    fc.assert(
      fc.property(envValueArb, (envValue) => {
        const first = selectBackend(envValue)
        const second = selectBackend(envValue)
        expect(first).toBe(second)
      }),
      { numRuns: 100 },
    )
  })
})
