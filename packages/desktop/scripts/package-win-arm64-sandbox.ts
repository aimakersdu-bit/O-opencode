import { $ } from "bun"
import { existsSync, rmSync } from "node:fs"
import path from "node:path"

const packageDir = path.resolve(import.meta.dir, "..")
const rootDir = path.resolve(packageDir, "../..")
const env = {
  ...process.env,
  OPENCODE_DESKTOP_TARGET: "win32-arm64",
  OPENCODE_DESKTOP_BUILD_VARIANT: "sandbox",
}

$.cwd(packageDir)
$.env(env)

rmSync(path.join(packageDir, "out"), { recursive: true, force: true })
rmSync(path.join(packageDir, "dist"), { recursive: true, force: true })
rmSync("/tmp/opencode-win-arm64-sandbox-asar-check", { recursive: true, force: true })

await $`bun run build`
await $`bun run package:win -- --arm64`

const asar = path.join(packageDir, "dist", "win-unpacked", "resources", "app.asar")
if (!existsSync(asar)) throw new Error(`Missing packaged app.asar: ${asar}`)

await $`mkdir -p /tmp/opencode-win-arm64-sandbox-asar-check`
await $`node ${path.join(rootDir, "node_modules/.bun/@electron+asar@3.4.1/node_modules/@electron/asar/bin/asar.js")} extract ${asar} /tmp/opencode-win-arm64-sandbox-asar-check`

const main = Bun.file("/tmp/opencode-win-arm64-sandbox-asar-check/out/main/index.js")
const source = await main.text()
const required = [
  "@lydell/node-pty-win32-arm64",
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

const asarList = await $`node ${path.join(rootDir, "node_modules/.bun/@electron+asar@3.4.1/node_modules/@electron/asar/bin/asar.js")} list ${asar}`.text()
const unpackedList = await $`find ${path.join(packageDir, "dist", "win-unpacked", "resources", "app.asar.unpacked")} -maxdepth 8 -print`.text()
const nativePackageList = `${asarList}\n${unpackedList}`

for (const text of [
  "@lydell/node-pty-darwin",
  "@lydell/node-pty-linux",
  "@lydell/node-pty-win32-x64",
  "@msgpackr-extract/msgpackr-extract-darwin",
  "@msgpackr-extract/msgpackr-extract-linux",
  "@msgpackr-extract/msgpackr-extract-win32-x64",
  "@parcel/watcher-darwin",
  "@parcel/watcher-linux",
  "@parcel/watcher-win32-x64",
]) {
  if (!nativePackageList.includes(text)) continue
  throw new Error(`Sandbox package verification failed, found forbidden native package ${text}`)
}

console.log("")
console.log("Windows arm64 sandbox package created:")
console.log(path.join(packageDir, "dist", "opencode-desktop-win-arm64-sandbox.exe"))
