import { describe, it, expect } from "bun:test"
import { merge } from "./merger"

describe("Merger", () => {
  it("should merge text-only elements", () => {
    const result = merge([
      { _tag: "text", content: "First paragraph" },
      { _tag: "text", content: "Second paragraph" },
    ], [])

    expect(result.markdown).toContain("First paragraph")
    expect(result.markdown).toContain("Second paragraph")
    expect(result.imageCount).toBe(0)
    expect(result.errors).toHaveLength(0)
  })

  it("should merge text with image descriptions", () => {
    const result = merge([
      { _tag: "text", content: "Introduction" },
      { _tag: "image", rId: "rId1", filename: "flow.png", buffer: Buffer.from(""), mimeType: "image/png" },
      { _tag: "text", content: "Conclusion" },
    ], [
      { rId: "rId1", filename: "flow.png", description: "步骤1 → 步骤2 → 步骤3" },
    ])

    expect(result.markdown).toContain("Introduction")
    expect(result.markdown).toContain("[图片 1: flow.png]")
    expect(result.markdown).toContain("步骤1 → 步骤2 → 步骤3")
    expect(result.markdown).toContain("Conclusion")
    expect(result.imageCount).toBe(1)
    expect(result.errors).toHaveLength(0)
  })

  it("should handle missing descriptions", () => {
    const result = merge([
      { _tag: "image", rId: "rId1", filename: "missing.png", buffer: Buffer.from(""), mimeType: "image/png" },
    ], [])

    expect(result.markdown).toContain("未识别")
    expect(result.errors).toHaveLength(1)
  })

  it("should handle failed descriptions", () => {
    const result = merge([
      { _tag: "image", rId: "rId1", filename: "error.png", buffer: Buffer.from(""), mimeType: "image/png" },
    ], [
      { rId: "rId1", filename: "error.png", description: "[图片 error.png 识别失败: API timeout]" },
    ])

    expect(result.markdown).toContain("识别失败")
    expect(result.errors).toContain("[图片 error.png 识别失败: API timeout]")
  })
})
