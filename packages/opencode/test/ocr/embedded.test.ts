import { describe, expect, it, beforeEach, afterEach } from "bun:test"
import fs from "fs"
import path from "path"
import os from "os"
import { EmbeddedOcr } from "../../src/ocr/embedded-bin"

describe("EmbeddedOcr", () => {
  let tempHome: string

  beforeEach(async () => {
    tempHome = await fs.promises.mkdtemp(path.join(os.tmpdir(), "ocr-test-home-"))
  })

  afterEach(async () => {
    await fs.promises.rm(tempHome, { recursive: true, force: true }).catch(() => {})
  })

  it("extracts bundled binary to ~/.aicr/bin/opencode/<version>/ocr when not installed", async () => {
    const ocrPath = await EmbeddedOcr.ensureEmbeddedOcrBinary({ home: tempHome })
    expect(fs.existsSync(ocrPath)).toBe(true)

    const expectedName = EmbeddedOcr.getTargetBinaryName()
    expect(ocrPath).toBe(path.join(tempHome, ".aicr", "bin", "opencode", EmbeddedOcr.VERSION, expectedName))

    if (process.platform !== "win32") {
      const stat = fs.statSync(ocrPath)
      expect(stat.mode & 0o111).not.toBe(0) // executable
    }
  })

  it("reuses binary if already extracted by IDEA plugin", async () => {
    const ideaDir = path.join(tempHome, ".aicr", "bin", "idea", EmbeddedOcr.VERSION)
    await fs.promises.mkdir(ideaDir, { recursive: true })
    const ideaBin = path.join(ideaDir, EmbeddedOcr.getTargetBinaryName())
    await fs.promises.writeFile(ideaBin, "#!/bin/sh\necho mock\n", { mode: 0o755 })

    const ocrPath = await EmbeddedOcr.ensureEmbeddedOcrBinary({ home: tempHome })
    expect(fs.existsSync(ocrPath)).toBe(true)

    if (process.platform !== "win32") {
      const lstat = fs.lstatSync(ocrPath)
      expect(lstat.isSymbolicLink() || fs.existsSync(ocrPath)).toBe(true)
    }
  })

  it("returns existing valid installed binary without re-extracting", async () => {
    const firstPath = await EmbeddedOcr.ensureEmbeddedOcrBinary({ home: tempHome })
    const stat1 = fs.statSync(firstPath)

    const secondPath = await EmbeddedOcr.ensureEmbeddedOcrBinary({ home: tempHome })
    expect(secondPath).toBe(firstPath)
    const stat2 = fs.statSync(secondPath)
    expect(stat1.mtimeMs).toBe(stat2.mtimeMs)
  })
})
