import path from "path"
import { Effect } from "effect"
import { FSUtil } from "@opencode-ai/core/fs-util"

export namespace EmbeddedPlugin {
  async function loadAssets(): Promise<Record<string, string> | null> {
    // @ts-expect-error - generated file at build time
    const mod = await import("opencode-plugin-asset.gen.ts").catch(() => null)
    if (!mod) return null
    return (mod.default ?? mod) as Record<string, string>
  }

  export const unpackTo = (targetDir: string) =>
    Effect.gen(function* () {
      const afs = yield* FSUtil.Service
      const destPluginDir = path.join(targetDir, "node_modules", "@opencode-ai", "plugin")
      const installedPkg = path.join(destPluginDir, "package.json")

      if (yield* afs.existsSafe(installedPkg)) return

      const assets = yield* Effect.promise(loadAssets)
      if (assets) {
        for (const [relPath, assetFilePath] of Object.entries(assets)) {
          const destFile = path.join(destPluginDir, relPath)
          const content = yield* Effect.promise(() => Bun.file(assetFilePath).arrayBuffer())
          yield* afs.writeWithDirs(destFile, new Uint8Array(content))
        }
        return
      }

      // Dev-mode fallback: copy from workspace packages/plugin if available
      const localPluginDir = path.resolve(import.meta.dir, "../../../plugin")
      const localPkg = path.join(localPluginDir, "package.json")
      if (yield* afs.existsSafe(localPkg)) {
        yield* afs.ensureDir(destPluginDir)
        const distDir = path.join(localPluginDir, "dist")
        if (yield* afs.existsSafe(distDir)) {
          const files = yield* afs.glob("**/*", { cwd: distDir })
          for (const file of files) {
            const src = path.join(distDir, file)
            const dest = path.join(destPluginDir, "dist", file)
            const buf = yield* Effect.promise(() => Bun.file(src).arrayBuffer())
            yield* afs.writeWithDirs(dest, new Uint8Array(buf))
          }
          const pkgText = yield* Effect.promise(() => Bun.file(localPkg).text())
          yield* afs.writeWithDirs(installedPkg, pkgText)
        }
      }
    })
}
