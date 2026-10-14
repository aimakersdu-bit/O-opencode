import path from "path"
import { $ } from "bun"
import { Script } from "@opencode-ai/script"

export async function createEmbeddedPluginBundle(repoDir: string, opencodeDir: string) {
  const pluginDir = path.join(repoDir, "packages/plugin")
  console.log("Building @opencode-ai/plugin for binary embedding...")

  // 1. Build type definitions and JS
  await $`bun run --cwd ${pluginDir} build`

  // 2. Bundle entry points into standalone ESM bundles inside dist
  await $`bun build ./src/index.ts ./src/tool.ts ./src/tui.ts ./src/v2/effect/index.ts ./src/v2/promise/index.ts --outdir ./dist --target=bun`.cwd(
    pluginDir,
  )

  // 3. Create dist/package.json with production export mappings
  const rawPkg = await Bun.file(path.join(pluginDir, "package.json")).json()
  const distPkg = {
    name: "@opencode-ai/plugin",
    version: Script.version || rawPkg.version || "0.0.0",
    type: "module",
    license: rawPkg.license ?? "MIT",
    exports: {
      ".": {
        import: "./dist/index.js",
        types: "./dist/index.d.ts",
      },
      "./tool": {
        import: "./dist/tool.js",
        types: "./dist/tool.d.ts",
      },
      "./tui": {
        import: "./dist/tui.js",
        types: "./dist/tui.d.ts",
      },
      "./v2/effect": {
        import: "./dist/v2/effect/index.js",
        types: "./dist/v2/effect/index.d.ts",
      },
      "./v2/promise": {
        import: "./dist/v2/promise/index.js",
        types: "./dist/v2/promise/index.d.ts",
      },
    },
  }
  await Bun.write(path.join(pluginDir, "dist/package.json"), JSON.stringify(distPkg, null, 2))

  // 4. Collect all files in dist/
  const distDir = path.join(pluginDir, "dist")
  const files = (await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: distDir })))
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => !file.endsWith(".map"))
    .sort()

  const imports = files.map((file, i) => {
    const spec = path.relative(opencodeDir, path.join(distDir, file)).replaceAll("\\", "/")
    return `import file_${i} from ${JSON.stringify(spec.startsWith(".") ? spec : `./${spec}`)} with { type: "file" };`
  })

  // In the unpacker, "package.json" maps to dist/package.json, and other files map to dist/<file>
  const entries = files.map((file, i) => {
    const targetKey = file === "package.json" ? "package.json" : `dist/${file}`
    return `  ${JSON.stringify(targetKey)}: file_${i},`
  })

  return [
    `// Auto-generated: embedded @opencode-ai/plugin assets`,
    ...imports,
    `export default {`,
    ...entries,
    `} as Record<string, string>;`,
  ].join("\n")
}
