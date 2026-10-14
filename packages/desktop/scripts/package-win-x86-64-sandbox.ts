import { $ } from "bun"
import { existsSync, rmSync } from "node:fs"
import path from "node:path"

const packageDir = path.resolve(import.meta.dir, "..")
const rootDir = path.resolve(packageDir, "../..")
const env = {
  NODE_TLS_REJECT_UNAUTHORIZED: process.env.NODE_TLS_REJECT_UNAUTHORIZED ?? "0",
  MODELS_DEV_API_JSON: process.env.MODELS_DEV_API_JSON ?? "/tmp/models-dev-api.json",
  ...process.env,
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --max-old-space-size=8192`.trim(),
  OPENCODE_DESKTOP_TARGET: "win32-x64",
  OPENCODE_DESKTOP_BUILD_VARIANT: "sandbox",
}

$.cwd(packageDir)
$.env(env)

rmSync(path.join(packageDir, "out"), { recursive: true, force: true })
rmSync(path.join(packageDir, "dist", "win-unpacked"), { recursive: true, force: true })
rmSync(path.join(packageDir, "dist", "opencode-desktop-win-x64-sandbox.exe"), { force: true })
rmSync(path.join(packageDir, "dist", "opencode-desktop-win-x64-sandbox.exe.blockmap"), { force: true })
rmSync(path.join(packageDir, "resources", "opencode-cli"), { force: true })
rmSync("/tmp/opencode-win-x86-64-sandbox-asar-check", { recursive: true, force: true })

const packageJson = path.join(packageDir, "package.json")
const patchedDependencyPackageJsons = [
  path.join(rootDir, "node_modules/.bun/msgpackr-extract@3.0.4/node_modules/msgpackr-extract/package.json"),
  path.join(rootDir, "node_modules/.bun/msgpackr-extract@3.0.3/node_modules/msgpackr-extract/package.json"),
]

const originalPackageJson = await Bun.file(packageJson).text()
const originalDependencyPackageJsons = await Promise.all(
  patchedDependencyPackageJsons.filter(existsSync).map(async (file) => ({
    file,
    source: await Bun.file(file).text(),
  })),
)

try {
  const manifest = JSON.parse(originalPackageJson)
  manifest.optionalDependencies = {
    "@lydell/node-pty-win32-x64": "1.2.0-beta.12",
    "@parcel/watcher-win32-x64": "2.5.1",
  }
  await Bun.write(packageJson, `${JSON.stringify(manifest, null, 2)}\n`)
  for (const entry of originalDependencyPackageJsons) {
    const manifest = JSON.parse(entry.source)
    manifest.optionalDependencies = Object.fromEntries(
      Object.entries(manifest.optionalDependencies ?? {}).filter(([name]) => name.includes("win32-x64")),
    )
    await Bun.write(entry.file, `${JSON.stringify(manifest, null, 2)}\n`)
  }

  await $`bun run build`
  await $`bun run package:win -- --x64`
} finally {
  await Bun.write(packageJson, originalPackageJson)
  await Promise.all(originalDependencyPackageJsons.map((entry) => Bun.write(entry.file, entry.source)))
}

const asar = path.join(packageDir, "dist", "win-unpacked", "resources", "app.asar")
if (!existsSync(asar)) throw new Error(`Missing packaged app.asar: ${asar}`)

await $`mkdir -p /tmp/opencode-win-x86-64-sandbox-asar-check`
await $`node ${path.join(rootDir, "node_modules/.bun/@electron+asar@3.4.1/node_modules/@electron/asar/bin/asar.js")} extract ${asar} /tmp/opencode-win-x86-64-sandbox-asar-check`

const main = Bun.file("/tmp/opencode-win-x86-64-sandbox-asar-check/out/main/index.js")
const source = await main.text()
const required = [
  "@lydell/node-pty-win32-x64",
  "disableHardwareAcceleration",
  "disable-gpu",
  "disable-gpu-compositing",
  "disable-software-rasterizer",
  "disable-gpu-sandbox",
  "no-sandbox",
  "UseSkiaRenderer",
]

for (const text of required) {
  if (source.includes(text)) continue
  throw new Error(`Sandbox package verification failed, missing ${text}`)
}

if (source.includes("node-pty-darwin-arm64")) {
  throw new Error("Sandbox package verification failed, found darwin arm64 node-pty reference")
}

const asarList = await $`node ${path.join(rootDir, "node_modules/.bun/@electron+asar@3.4.1/node_modules/@electron/asar/bin/asar.js")} list ${asar}`.text()
const unpacked = path.join(packageDir, "dist", "win-unpacked", "resources", "app.asar.unpacked")
const unpackedList = existsSync(unpacked) ? await $`find ${unpacked} -maxdepth 8 -print`.text() : ""
const nativePackageList = `${asarList}\n${unpackedList}`

if (!nativePackageList.includes("@lydell/node-pty-win32-x64")) {
  throw new Error("Sandbox package verification failed, missing win32 x64 node-pty package")
}

for (const text of [
  "@lydell/node-pty-darwin",
  "@lydell/node-pty-linux",
  "@lydell/node-pty-win32-arm64",
  "@msgpackr-extract/msgpackr-extract-darwin",
  "@msgpackr-extract/msgpackr-extract-linux",
  "@msgpackr-extract/msgpackr-extract-win32-arm64",
  "@parcel/watcher-darwin",
  "@parcel/watcher-linux",
  "@parcel/watcher-win32-arm64",
]) {
  if (!nativePackageList.includes(text)) continue
  throw new Error(`Sandbox package verification failed, found forbidden native package ${text}`)
}

console.log("")
console.log("Windows x86-64 sandbox package created:")
console.log(path.join(packageDir, "dist", "opencode-desktop-win-x64-sandbox.exe"))
