import fs from "fs"
import path from "path"
import os from "os"

export namespace EmbeddedOcr {
  export const VERSION = "1.12.8"

  const BINARY_NAMES: Record<string, string> = {
    "darwin-x64": "ocr-darwin-x64",
    "darwin-arm64": "ocr-darwin-arm64",
    "linux-x64": "ocr-linux-x64",
    "linux-arm64": "ocr-linux-arm64",
    "win32-x64": "ocr-windows-x64.exe",
    "win32-arm64": "ocr-windows-arm64.exe",
  }

  function getPlatformKey(): string {
    return `${process.platform}-${process.arch}`
  }

  export function getTargetBinaryName(): string {
    return process.platform === "win32" ? "ocr.exe" : "ocr"
  }

  export function getInstalledPath(customHome?: string): string {
    const home = customHome ?? os.homedir()
    return path.join(home, ".aicr", "bin", "opencode", VERSION, getTargetBinaryName())
  }

  export function getIdeaInstalledPath(customHome?: string): string {
    const home = customHome ?? os.homedir()
    return path.join(home, ".aicr", "bin", "idea", VERSION, getTargetBinaryName())
  }

  export function getVsCodeInstalledPath(customHome?: string): string {
    const home = customHome ?? os.homedir()
    return path.join(home, ".aicr", "bin", "vscode", VERSION, getTargetBinaryName())
  }

  export function findBundledBinary(): string | undefined {
    const platformKey = getPlatformKey()
    const fileName = BINARY_NAMES[platformKey]
    if (!fileName) return undefined

    const resourcesPath = (process as unknown as { resourcesPath?: string }).resourcesPath
    const candidates = [
      // Electron packaged app resources
      ...(resourcesPath ? [path.join(resourcesPath, "bin", fileName)] : []),
      // Relative to packages/opencode during dev/test
      path.resolve(__dirname, "../../resources/bin", fileName),
      path.resolve(__dirname, "../../../opencode/resources/bin", fileName),
      path.resolve(process.cwd(), "packages/opencode/resources/bin", fileName),
      path.resolve(process.cwd(), "resources/bin", fileName),
    ]

    return candidates.find((p) => fs.existsSync(p))
  }

  export async function ensureEmbeddedOcrBinary(options?: { home?: string }): Promise<string> {
    const targetPath = getInstalledPath(options?.home)

    // 1. If already installed in .aicr/bin/opencode/<version>/ocr and executable, return it
    if (fs.existsSync(targetPath)) {
      try {
        fs.accessSync(targetPath, fs.constants.X_OK)
        return targetPath
      } catch {
        // Not executable, re-chmod
        if (process.platform !== "win32") {
          try {
            fs.chmodSync(targetPath, 0o755)
            return targetPath
          } catch {}
        }
      }
    }

    const targetDir = path.dirname(targetPath)
    await fs.promises.mkdir(targetDir, { recursive: true })

    // 2. Reuse / symlink if already extracted by IDEA or VS Code
    const ideaPath = getIdeaInstalledPath(options?.home)
    const vscodePath = getVsCodeInstalledPath(options?.home)
    const existingPeer = [ideaPath, vscodePath].find((p) => fs.existsSync(p))

    if (existingPeer) {
      try {
        if (process.platform !== "win32") {
          // Use symlink on POSIX
          try {
            if (fs.existsSync(targetPath)) {
              await fs.promises.unlink(targetPath)
            }
            await fs.promises.symlink(existingPeer, targetPath)
            return targetPath
          } catch {
            // Fallback to copy if symlink fails
            await fs.promises.copyFile(existingPeer, targetPath)
            await fs.promises.chmod(targetPath, 0o755)
            return targetPath
          }
        } else {
          // Copy on Windows
          await fs.promises.copyFile(existingPeer, targetPath)
          return targetPath
        }
      } catch {}
    }

    // 3. Extract from bundled resources
    const bundledPath = findBundledBinary()
    if (bundledPath) {
      await fs.promises.copyFile(bundledPath, targetPath)
      if (process.platform !== "win32") {
        await fs.promises.chmod(targetPath, 0o755)
      }
      return targetPath
    }

    throw new Error(
      `OpenCodeReview (OCR) binary not found for platform ${getPlatformKey()}. Ensure resources/bin/${BINARY_NAMES[getPlatformKey()] ?? "binary"} exists.`,
    )
  }
}
