import { describe, it, expect } from "bun:test"
import * as fs from "fs"
import * as path from "path"
import * as os from "os"
import AdmZip from "adm-zip"
import { parseDocx } from "../src/docx/parser"
import { merge } from "../src/merger/merger"

function createSimpleDocx(): string {
  const zip = new AdmZip()
  zip.addFile("word/document.xml", Buffer.from(`<?xml version="1.0"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>需求文档</w:t></w:r></w:p>
    <w:p><w:r><w:t>以下为流程图：</w:t></w:r></w:p>
  </w:body>
</w:document>`))
  zip.addFile("word/_rels/document.xml.rels", Buffer.from("<Relationships/>"))
  const tmpPath = path.join(os.tmpdir(), `e2e-${Date.now()}.docx`)
  zip.writeZip(tmpPath)
  return tmpPath
}

describe("E2E: Docx Parser (no vision)", () => {
  it("should parse text from docx without images", () => {
    const filePath = createSimpleDocx()
    const result = parseDocx(filePath)
    fs.unlinkSync(filePath)

    expect(result.elements.some((e) => e._tag === "text")).toBe(true)
    const textContent = result.elements
      .filter((e) => e._tag === "text")
      .map((e) => e.content)
      .join(" ")
    expect(textContent).toContain("需求文档")
    expect(textContent).toContain("流程图")
  })

  it("should merge parsed text with mock image descriptions", () => {
    const filePath = createSimpleDocx()
    const result = parseDocx(filePath)
    fs.unlinkSync(filePath)

    const mergerResult = merge(result.elements, [])
    expect(mergerResult.markdown).toContain("需求文档")
    expect(mergerResult.markdown).toContain("流程图")
    expect(mergerResult.imageCount).toBe(0)
  })
})
