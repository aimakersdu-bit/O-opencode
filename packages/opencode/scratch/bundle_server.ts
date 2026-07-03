import { $ } from "bun"
import fs from "fs"
import path from "path"
import { createSolidTransformPlugin } from "@opentui/solid/bun-plugin"

const dir = import.meta.dirname
const entry = path.join(dir, "../src/index.ts")
const outdir = path.join(dir, "server-dist")
const plugin = createSolidTransformPlugin()

console.log("Cleaning up...")
fs.rmSync(outdir, { recursive: true, force: true })

console.log("Bundling with exact build options...")
const result = await Bun.build({
  entrypoints: [entry],
  outdir: outdir,
  minify: false,
  splitting: true,
  format: "esm",
  conditions: ["browser"],
  target: "bun",
  plugins: [plugin],
  external: ["node-gyp", "node-pty", "@zip.js/zip.js", "@opentui/core"],
})

console.log("Build success:", result.success)
