import { $ } from "bun"
import { existsSync, rmSync } from "node:fs"
import path from "node:path"

const packageDir = path.resolve(import.meta.dir, "..")
const rootDir = path.resolve(packageDir, "../..")
const appName = "OpenCode Dev.app"
const packageJson = path.join(packageDir, "package.json")
const patchedDependencyPackageJsons = [
  path.join(rootDir, "node_modules/.bun/msgpackr-extract@3.0.4/node_modules/msgpackr-extract/package.json"),
  path.join(rootDir, "node_modules/.bun/msgpackr-extract@3.0.3/node_modules/msgpackr-extract/package.json"),
]
const env = {
  NODE_TLS_REJECT_UNAUTHORIZED: process.env.NODE_TLS_REJECT_UNAUTHORIZED ?? "0",
  MODELS_DEV_API_JSON: process.env.MODELS_DEV_API_JSON ?? "/tmp/models-dev-api.json",
  ...process.env,
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --max-old-space-size=8192`.trim(),
  OPENCODE_DESKTOP_TARGET: "darwin-arm64",
}

$.cwd(packageDir)
$.env(env)

rmSync(path.join(packageDir, "out"), { recursive: true, force: true })
rmSync(path.join(packageDir, "dist"), { recursive: true, force: true })
rmSync("/tmp/opencode-mac-arm64-asar-check", { recursive: true, force: true })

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
    "@lydell/node-pty-darwin-arm64": manifest.optionalDependencies["@lydell/node-pty-darwin-arm64"],
    "@parcel/watcher-darwin-arm64": manifest.optionalDependencies["@parcel/watcher-darwin-arm64"],
  }
  await Bun.write(packageJson, `${JSON.stringify(manifest, null, 2)}\n`)
  for (const entry of originalDependencyPackageJsons) {
    const manifest = JSON.parse(entry.source)
    manifest.optionalDependencies = Object.fromEntries(
      Object.entries(manifest.optionalDependencies ?? {}).filter(([name]) => name.includes("darwin-arm64")),
    )
    await Bun.write(entry.file, `${JSON.stringify(manifest, null, 2)}\n`)
  }

  await $`bun run build`
  await $`electron-builder --mac --arm64 --config electron-builder.config.ts`
} finally {
  await Bun.write(packageJson, originalPackageJson)
  await Promise.all(originalDependencyPackageJsons.map((entry) => Bun.write(entry.file, entry.source)))
}

const asar = path.join(packageDir, "dist", "mac-arm64", appName, "Contents", "Resources", "app.asar")
if (!existsSync(asar)) throw new Error(`Missing packaged app.asar: ${asar}`)

await $`mkdir -p /tmp/opencode-mac-arm64-asar-check`
await $`node ${path.join(rootDir, "node_modules/.bun/@electron+asar@3.4.1/node_modules/@electron/asar/bin/asar.js")} extract ${asar} /tmp/opencode-mac-arm64-asar-check`

const main = Bun.file("/tmp/opencode-mac-arm64-asar-check/out/main/index.js")
const source = await main.text()
if (!source.includes("@lydell/node-pty-darwin-arm64")) {
  throw new Error("mac arm64 package verification failed, missing darwin arm64 node-pty reference")
}

const unpacked = path.join(packageDir, "dist", "mac-arm64", appName, "Contents", "Resources", "app.asar.unpacked")
const asarList = await $`node ${path.join(rootDir, "node_modules/.bun/@electron+asar@3.4.1/node_modules/@electron/asar/bin/asar.js")} list ${asar}`.text()
const unpackedList = existsSync(unpacked) ? await $`find ${unpacked} -maxdepth 8 -print`.text() : ""
const nativePackageList = `${asarList}\n${unpackedList}`
if (!nativePackageList.includes("@lydell/node-pty-darwin-arm64")) {
  throw new Error("mac arm64 package verification failed, missing darwin arm64 node-pty package")
}

for (const text of [
  "@lydell/node-pty-darwin-x64",
  "@lydell/node-pty-linux",
  "@lydell/node-pty-win32",
  "@msgpackr-extract/msgpackr-extract-darwin-x64",
  "@msgpackr-extract/msgpackr-extract-linux",
  "@msgpackr-extract/msgpackr-extract-win32",
  "@parcel/watcher-darwin-x64",
  "@parcel/watcher-linux",
  "@parcel/watcher-win32",
]) {
  if (!`${nativePackageList}\n${await Bun.file(path.join("/tmp/opencode-mac-arm64-asar-check", "package.json")).text()}`.includes(text)) continue
  throw new Error(`mac arm64 package verification failed, found forbidden native package ${text}`)
}

console.log("")
console.log("mac arm64 package created:")
console.log(path.join(packageDir, "dist", "opencode-desktop-mac-arm64.dmg"))
console.log(path.join(packageDir, "dist", "opencode-desktop-mac-arm64.zip"))
