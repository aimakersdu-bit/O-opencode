import { describe, expect, test } from "bun:test"
import path from "path"
import { readdirSync } from "fs"

/**
 * Feature: mysql-data-layer-migration, Property 9: Codegen idempotence
 *
 * For any set of input *.sql.ts files, running the codegen script twice in
 * succession SHALL produce byte-identical output files.
 *
 * Validates: Requirements 11.4
 */

const PACKAGES_DIR = path.resolve(import.meta.dir, "../../../..")
const GENERATED_DIR = path.join(PACKAGES_DIR, "src/ha/db/generated")
const SCRIPT_PATH = path.join(PACKAGES_DIR, "script/generate-mysql-schema.ts")

async function runCodegen() {
  const proc = Bun.spawn(["bun", "run", SCRIPT_PATH], {
    cwd: PACKAGES_DIR,
    stdout: "pipe",
    stderr: "pipe",
  })
  await proc.exited
  if (proc.exitCode !== 0) {
    const stderr = await new Response(proc.stderr).text()
    throw new Error(`Codegen script failed with exit code ${proc.exitCode}: ${stderr}`)
  }
}

async function readGeneratedFiles(): Promise<Map<string, string>> {
  const files = readdirSync(GENERATED_DIR).sort()
  const contents = new Map<string, string>()
  for (const file of files) {
    const text = await Bun.file(path.join(GENERATED_DIR, file)).text()
    contents.set(file, text)
  }
  return contents
}

describe("Feature: mysql-data-layer-migration, Property 9: Codegen idempotence", () => {
  test("running codegen twice produces byte-identical output", async () => {
    // First run
    await runCodegen()
    const firstRun = await readGeneratedFiles()

    // Second run
    await runCodegen()
    const secondRun = await readGeneratedFiles()

    // Verify same file count
    expect(secondRun.size).toBe(firstRun.size)

    // Verify identical file names
    const firstFiles = [...firstRun.keys()]
    const secondFiles = [...secondRun.keys()]
    expect(secondFiles).toEqual(firstFiles)

    // Verify byte-identical content for each file
    for (const [filename, firstContent] of firstRun) {
      const secondContent = secondRun.get(filename)
      expect(secondContent).toBe(firstContent)
    }
  }, 90_000)
})
