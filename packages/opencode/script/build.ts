#!/usr/bin/env bun

import { $ } from "bun"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { createSolidTransformPlugin } from "@opentui/solid/bun-plugin"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const dir = path.resolve(__dirname, "..")

process.chdir(dir)

const generated = await import("./generate.ts")

import { Script } from "@opencode-ai/script"
import pkg from "../package.json"

// Load migrations from migration directories
const migrationDirs = (
  await fs.promises.readdir(path.join(dir, "migration"), {
    withFileTypes: true,
  })
)
  .filter((entry) => entry.isDirectory() && /^\d{4}\d{2}\d{2}\d{2}\d{2}\d{2}/.test(entry.name))
  .map((entry) => entry.name)
  .sort()

const migrations = await Promise.all(
  migrationDirs.map(async (name) => {
    const file = path.join(dir, "migration", name, "migration.sql")
    const sql = await Bun.file(file).text()
    const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(name)
    const timestamp = match
      ? Date.UTC(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
        Number(match[4]),
        Number(match[5]),
        Number(match[6]),
      )
      : 0
    return { sql, timestamp, name }
  }),
)
console.log(`Loaded ${migrations.length} migrations`)

const mysqlMigrationsDir = path.join(dir, "src/ha/db/migrations")
const mysqlJournal = await Bun.file(path.join(mysqlMigrationsDir, "meta/_journal.json")).json()
const mysqlMigrations: Record<string, string> = {}
for (const entry of mysqlJournal.entries) {
  const sqlFile = path.join(mysqlMigrationsDir, entry.tag, "migration.sql")
  mysqlMigrations[entry.tag] = await Bun.file(sqlFile).text()
}
console.log(`Loaded ${mysqlJournal.entries.length} MySQL migrations`)

const singleFlag = process.argv.includes("--single")
const baselineFlag = process.argv.includes("--baseline")
const skipInstall = process.argv.includes("--skip-install")
const sourcemapsFlag = process.argv.includes("--sourcemaps")
const plugin = createSolidTransformPlugin()
const skipEmbedWebUi = process.argv.includes("--skip-embed-web-ui")

const createEmbeddedWebUIBundle = async () => {
  console.log(`Building Web UI to embed in the binary`)
  const appDir = path.join(import.meta.dirname, "../../app")
  const dist = path.join(appDir, "dist")
  await $`OPENCODE_CHANNEL=${Script.channel} bun run --cwd ${appDir} build`
  const files = (await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: dist })))
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => !file.endsWith(".map"))
    .sort()
  const imports = files.map((file, i) => {
    const spec = path.relative(dir, path.join(dist, file)).replaceAll("\\", "/")
    return `import file_${i} from ${JSON.stringify(spec.startsWith(".") ? spec : `./${spec}`)} with { type: "file" };`
  })
  const entries = files.map((file, i) => `  ${JSON.stringify(file)}: file_${i},`)
  return [
    `// Import all files as file_$i with type: "file"`,
    ...imports,
    `// Export with original mappings`,
    `export default {`,
    ...entries,
    `}`,
  ].join("\n")
}

const embeddedFileMap = skipEmbedWebUi ? null : await createEmbeddedWebUIBundle()

const allTargets: {
  os: string
  arch: "arm64" | "x64"
  abi?: "musl"
  avx2?: false
}[] = [
    {
      os: "linux",
      arch: "arm64",
    },
    {
      os: "linux",
      arch: "x64",
    },
    {
      os: "linux",
      arch: "x64",
      avx2: false,
    },
    {
      os: "linux",
      arch: "arm64",
      abi: "musl",
    },
    {
      os: "linux",
      arch: "x64",
      abi: "musl",
    },
    {
      os: "linux",
      arch: "x64",
      abi: "musl",
      avx2: false,
    },
    {
      os: "darwin",
      arch: "arm64",
    },
    {
      os: "darwin",
      arch: "x64",
    },
    {
      os: "darwin",
      arch: "x64",
      avx2: false,
    },
    {
      os: "win32",
      arch: "arm64",
    },
    {
      os: "win32",
      arch: "x64",
    },
    {
      os: "win32",
      arch: "x64",
      avx2: false,
    },
  ]

const targetArg = process.argv.find((arg) => arg.startsWith("--target="))
const specificTarget = targetArg ? targetArg.split("=")[1] : null

const targets = specificTarget
  ? allTargets.filter((item) => {
      const name = [
        item.os === "win32" ? "windows" : item.os,
        item.arch,
        item.avx2 === false ? "baseline" : undefined,
        item.abi === undefined ? undefined : item.abi,
      ].filter(Boolean).join("-")
      return name === specificTarget || `opencode-${name}` === specificTarget
    })
  : singleFlag
    ? allTargets.filter((item) => {
      if (item.os !== process.platform || item.arch !== process.arch) {
        return false
      }

      // When building for the current platform, prefer a single native binary by default.
      // Baseline binaries require additional Bun artifacts and can be flaky to download.
      if (item.avx2 === false) {
        return baselineFlag
      }

      // also skip abi-specific builds for the same reason
      if (item.abi !== undefined) {
        return false
      }

      return true
    })
    : allTargets

await $`rm -rf dist`

const binaries: Record<string, string> = {}
if (!skipInstall) {
  await $`bun install --os="*" --cpu="*" @opentui/core@${pkg.dependencies["@opentui/core"]}`
  await $`bun install --os="*" --cpu="*" @parcel/watcher@${pkg.dependencies["@parcel/watcher"]}`
}

// Ensure all optional platform dependencies of @opentui/core are symlinked
// in node_modules/@opentui so that Bun's bundler can resolve and embed them
// during cross-compilation for different target platforms.
const opentuiCoreDir = path.resolve(dir, "node_modules/@opentui/core")
if (fs.existsSync(opentuiCoreDir)) {
  const opentuiVersion = JSON.parse(fs.readFileSync(path.join(opentuiCoreDir, "package.json"), "utf8")).version
  const platforms = [
    { os: "darwin", arch: "x64" },
    { os: "darwin", arch: "arm64" },
    { os: "linux", arch: "x64" },
    { os: "linux", arch: "arm64" },
    { os: "win32", arch: "x64" },
    { os: "win32", arch: "arm64" },
  ]
  const opentuiScopeDir = path.resolve(dir, "node_modules/@opentui")
  if (!fs.existsSync(opentuiScopeDir)) {
    fs.mkdirSync(opentuiScopeDir, { recursive: true })
  }
  for (const plat of platforms) {
    const pkgName = `core-${plat.os}-${plat.arch}`
    const targetLink = path.join(opentuiScopeDir, pkgName)
    if (!fs.existsSync(targetLink)) {
      // Find the package in the workspace root .bun directory
      const bunPkgPath = path.resolve(
        dir,
        `../../node_modules/.bun/@opentui+${pkgName}@${opentuiVersion}/node_modules/@opentui/${pkgName}`
      )
      if (fs.existsSync(bunPkgPath)) {
        console.log(`Symlinking ${pkgName} -> ${bunPkgPath}`)
        fs.symlinkSync(bunPkgPath, targetLink, "dir")
      } else {
        const localBunPkgPath = path.resolve(
          dir,
          `node_modules/.bun/@opentui+${pkgName}@${opentuiVersion}/node_modules/@opentui/${pkgName}`
        )
        if (fs.existsSync(localBunPkgPath)) {
          console.log(`Symlinking ${pkgName} -> ${localBunPkgPath}`)
          fs.symlinkSync(localBunPkgPath, targetLink, "dir")
        }
      }
    }
  }

  // Pre-build assertion: verify all target platform native libraries are resolvable
  const nativeLibNames: Record<string, string> = {
    darwin: "libopentui.dylib",
    linux: "libopentui.so",
    win32: "opentui.dll",
  }
  for (const item of targets) {
    const pkgName = `core-${item.os}-${item.arch}`
    const pkgDir = path.join(opentuiScopeDir, pkgName)
    const nativeLib = nativeLibNames[item.os] ?? "libopentui.so"
    const nativeLibPath = path.join(pkgDir, nativeLib)
    if (!fs.existsSync(pkgDir)) {
      console.error(`❌ FATAL: @opentui/${pkgName} not found at ${pkgDir}`)
      console.error(`   Cross-compilation for ${item.os}-${item.arch} will produce a broken binary.`)
      console.error(`   Run: bun install --os="*" --cpu="*" @opentui/core@${opentuiVersion}`)
      process.exit(1)
    }
    if (!fs.existsSync(nativeLibPath)) {
      console.error(`❌ FATAL: Native library ${nativeLib} not found in @opentui/${pkgName}`)
      console.error(`   Expected at: ${nativeLibPath}`)
      process.exit(1)
    }
    const libStat = fs.statSync(nativeLibPath)
    console.log(`✅ Pre-build check: @opentui/${pkgName}/${nativeLib} (${(libStat.size / 1024 / 1024).toFixed(1)}MB)`)
  }
}

for (const item of targets) {
  const name = [
    pkg.name,
    // changing to win32 flags npm for some reason
    item.os === "win32" ? "windows" : item.os,
    item.arch,
    item.avx2 === false ? "baseline" : undefined,
    item.abi === undefined ? undefined : item.abi,
  ]
    .filter(Boolean)
    .join("-")
  console.log(`building ${name}`)
  await $`mkdir -p dist/${name}/bin`

  const localPath = path.resolve(dir, "node_modules/@opentui/core/parser.worker.js")
  const rootPath = path.resolve(dir, "../../node_modules/@opentui/core/parser.worker.js")
  const parserWorker = fs.realpathSync(fs.existsSync(localPath) ? localPath : rootPath)
  const workerPath = "./src/cli/cmd/tui/worker.ts"

  // Use platform-specific bunfs root path based on target OS
  const bunfsRoot = item.os === "win32" ? "B:/~BUN/root/" : "/$bunfs/root/"
  const workerRelativePath = path.relative(dir, parserWorker).replaceAll("\\", "/")

  await Bun.build({
    conditions: ["browser"],
    tsconfig: "./tsconfig.json",
    plugins: [plugin],
    external: ["node-gyp"],
    format: "esm",
    minify: false,
    sourcemap: sourcemapsFlag ? "linked" : "none",
    splitting: true,
    compile: {
      autoloadBunfig: false,
      autoloadDotenv: false,
      autoloadTsconfig: true,
      autoloadPackageJson: true,
      target: name.replace(pkg.name, "bun") as any,
      outfile: `dist/${name}/bin/opencode`,
      execArgv: [`--user-agent=opencode/${Script.version}`, "--use-system-ca", "--"],
      windows: {},
    },
    files: embeddedFileMap ? { "opencode-web-ui.gen.ts": embeddedFileMap } : {},
    entrypoints: ["./src/index.ts", parserWorker, workerPath, ...(embeddedFileMap ? ["opencode-web-ui.gen.ts"] : [])],
    define: {
      OPENCODE_VERSION: `'${Script.version}'`,
      OPENCODE_MIGRATIONS: JSON.stringify(migrations),
      OPENCODE_MYSQL_MIGRATIONS: JSON.stringify({ journal: mysqlJournal, migrations: mysqlMigrations }),
      OPENCODE_MODELS_DEV: generated.modelsData,
      OTUI_TREE_SITTER_WORKER_PATH: bunfsRoot + workerRelativePath,
      OPENCODE_WORKER_PATH: workerPath,
      OPENCODE_CHANNEL: `'${Script.channel}'`,
      OPENCODE_LIBC: item.os === "linux" ? `'${item.abi ?? "glibc"}'` : "",
    },
  })

  // Smoke test: only run if binary is for current platform
  if (item.os === process.platform && item.arch === process.arch && !item.abi) {
    const binaryPath = `dist/${name}/bin/opencode`
    console.log(`Running smoke test: ${binaryPath} --version`)
    try {
      const versionOutput = await $`${binaryPath} --version`.text()
      console.log(`Smoke test passed: ${versionOutput.trim()}`)
    } catch (e) {
      console.error(`Smoke test failed for ${name}:`, e)
      process.exit(1)
    }
  }

  // Post-build assertion: verify the compiled binary embeds the correct platform native library.
  // This catches cross-compilation issues where the bundler picks up the wrong platform's FFI lib.
  const binaryPath = `dist/${name}/bin/opencode${item.os === "win32" ? ".exe" : ""}`
  const expectedPkgRef = `@opentui/core-${item.os}-${item.arch}`
  const expectedNativeLib = item.os === "darwin" ? "libopentui.dylib" : item.os === "win32" ? "opentui.dll" : "libopentui.so"
  const binaryContent = await Bun.file(binaryPath).arrayBuffer()
  const binaryStr = Buffer.from(binaryContent).toString("utf8", 0, Math.min(binaryContent.byteLength, 200 * 1024 * 1024))
  if (!binaryStr.includes(expectedNativeLib)) {
    console.error(`❌ FATAL: Compiled binary ${name} does not contain embedded ${expectedNativeLib}`)
    console.error(`   The native FFI library for ${item.os}-${item.arch} was not bundled.`)
    console.error(`   Verify that @opentui/core-${item.os}-${item.arch} is symlinked in node_modules/@opentui/`)
    process.exit(1)
  }
  console.log(`✅ Post-build check: ${name} embeds ${expectedNativeLib}`)

  await $`rm -rf ./dist/${name}/bin/tui`
  await Bun.file(`dist/${name}/package.json`).write(
    JSON.stringify(
      {
        name,
        version: Script.version,
        preferUnplugged: true,
        os: [item.os],
        cpu: [item.arch],
      },
      null,
      2,
    ),
  )
  binaries[name] = Script.version
}

if (Script.release) {
  for (const key of Object.keys(binaries)) {
    if (key.includes("linux")) {
      await $`tar -czf ../../${key}.tar.gz *`.cwd(`dist/${key}/bin`)
    } else {
      await $`zip -r ../../${key}.zip *`.cwd(`dist/${key}/bin`)
    }
  }
  await $`gh release upload v${Script.version} ./dist/*.zip ./dist/*.tar.gz --clobber --repo ${process.env.GH_REPO}`
}

export { binaries }
