import { describe, expect, it } from "bun:test"
import path from "path"
import { OcrRunner } from "../../src/ocr/runner"

describe("OcrRunner", () => {
  const repoRoot = path.resolve(__dirname, "../../../../")

  it("runs delegate preview and returns structured json", async () => {
    const preview = await OcrRunner.runDelegatePreview(repoRoot)
    expect(preview).toBeDefined()
    expect(preview.schema_version).toBe("1")
    expect(preview.total_files).toBeGreaterThanOrEqual(0)
    expect(Array.isArray(preview.reviewable_files)).toBe(true)
  })

  it("runs delegate rule and returns matched rule groups", async () => {
    const ruleResult = await OcrRunner.runDelegateRule(repoRoot, ["packages/opencode/src/skill/index.ts"])
    expect(ruleResult).toBeDefined()
    expect(ruleResult.schema_version).toBe("1")
    expect(Array.isArray(ruleResult.groups)).toBe(true)
    if (ruleResult.groups.length > 0) {
      expect(ruleResult.groups[0].rule).toBeDefined()
      expect(ruleResult.groups[0].files).toContain("packages/opencode/src/skill/index.ts")
    }
  })

  it("handles empty files list gracefully for delegate rule", async () => {
    const ruleResult = await OcrRunner.runDelegateRule(repoRoot, [])
    expect(ruleResult.groups).toEqual([])
  })
})
