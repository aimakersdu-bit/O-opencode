import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test"

describe("VisionClient", () => {
  beforeEach(() => {
    mock.module("ai", () => ({
      generateText: mock(async () => ({
        text: "这是一个测试流程图的描述。步骤1 → 步骤2 → 步骤3。",
        usage: { promptTokens: 0, completionTokens: 0 },
      })),
    }))
  })

  afterEach(() => {
    mock.restore()
  })

  it("should describe a single image", async () => {
    const { describeImage } = await import("./client")

    const result = await describeImage({
      _tag: "image",
      rId: "rId1",
      filename: "image1.png",
      buffer: Buffer.from("fake-image-data"),
      mimeType: "image/png",
    })

    expect(result.rId).toBe("rId1")
    expect(result.filename).toBe("image1.png")
    expect(result.description).toContain("流程图")
  })

  it("should handle API errors gracefully", async () => {
    mock.module("ai", () => ({
      generateText: mock(async () => {
        throw new Error("API timeout")
      }),
    }))

    const { describeImages } = await import("./client")

    const results = await describeImages([
      { _tag: "image", rId: "rId2", filename: "image2.png", buffer: Buffer.from(""), mimeType: "image/png" },
    ])

    expect(results).toHaveLength(1)
    expect(results[0].description).toContain("识别失败")
    expect(results[0].description).toContain("API timeout")
  })
})
