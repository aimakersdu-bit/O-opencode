import { describe, it, expect } from "bun:test"
import { parseDocx, parseDocxFromBase64 } from "./parser"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import AdmZip from "adm-zip"

function createTempDocx(zip: AdmZip): string {
  const tmpDir = os.tmpdir()
  const filePath = path.join(tmpDir, `test-${Date.now()}.docx`)
  zip.writeZip(filePath)
  return filePath
}

describe("DocxParser", () => {
  it("should parse text-only docx", () => {
    const zip = new AdmZip()
    zip.addFile(
      "word/document.xml",
      Buffer.from(`<?xml version="1.0"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>Hello World</w:t></w:r></w:p>
    <w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p>
  </w:body>
</w:document>`),
    )
    zip.addFile("word/_rels/document.xml.rels", Buffer.from("<Relationships/>"))

    const filePath = createTempDocx(zip)
    const result = parseDocx(filePath)
    fs.unlinkSync(filePath)

    const textElements = result.elements.filter((e) => e._tag === "text").map((e) => e.content)
    const combinedText = textElements.join(" ")
    expect(combinedText).toContain("Hello World")
    expect(combinedText).toContain("Second paragraph")
    expect(result.elements.filter((e) => e._tag === "image")).toHaveLength(0)
  })

  it("should handle missing document.xml", () => {
    const zip = new AdmZip()
    zip.addFile("word/_rels/document.xml.rels", Buffer.from("<Relationships/>"))
    const filePath = createTempDocx(zip)
    const result = parseDocx(filePath)
    fs.unlinkSync(filePath)
    expect(result.elements).toHaveLength(0)
  })

  it("should parse base64 docx", () => {
    const zip = new AdmZip()
    zip.addFile(
      "word/document.xml",
      Buffer.from(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Base64 content</w:t></w:r></w:p></w:body></w:document>`),
    )
    zip.addFile("word/_rels/document.xml.rels", Buffer.from("<Relationships/>"))

    const base64 = zip.toBuffer().toString("base64")
    const result = parseDocxFromBase64(base64)

    expect(result.elements.some((e) => e._tag === "text")).toBe(true)
  })
})
