import { $ } from "bun"
import fs from "fs"
import path from "path"

const dir = import.meta.dirname
const entry = path.join(dir, "test_message_schema.ts")
const outdir = path.join(dir, "dist")
const compiledFile = path.join(outdir, "test_message_schema.js")

console.log("Cleaning up...")
fs.rmSync(outdir, { recursive: true, force: true })

console.log("Bundling with exact build options...")
const result = await Bun.build({
  entrypoints: [entry],
  outdir: outdir,
  minify: true,
  splitting: true,
  format: "esm",
  conditions: ["browser"],
  target: "bun",
  external: ["node-gyp", "node-pty", "@zip.js/zip.js", "@opentui/core"],
})

console.log("Build success:", result.success)
console.log("Compiled file exists:", fs.existsSync(compiledFile))

console.log("Running the compiled file...")
try {
  const output = await $`bun ${compiledFile}`.text()
  console.log("Output:\n", output)
} catch (e: any) {
  console.error("Failed with error:\n", e.stdout?.toString(), e.stderr?.toString())
}
