import { execFile } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

import type { Configuration } from "electron-builder"

const execFileAsync = promisify(execFile)
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const signScript = path.join(rootDir, "script", "sign-windows.ps1")

async function signWindows(configuration: { path: string }) {
  if (process.platform !== "win32") return
  if (process.env.GITHUB_ACTIONS !== "true") return

  await execFileAsync(
    "pwsh",
    ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", signScript, configuration.path],
    { cwd: rootDir },
  )
}

const channel = (() => {
  const raw = process.env.OPENCODE_CHANNEL
  if (raw === "dev" || raw === "beta" || raw === "prod") return raw
  return "dev"
})()

const ptyPackages = [
  "node-pty-darwin-arm64",
  "node-pty-darwin-x64",
  "node-pty-linux-arm64",
  "node-pty-linux-x64",
  "node-pty-win32-arm64",
  "node-pty-win32-x64",
]

const msgpackrPackages = [
  "msgpackr-extract-darwin-arm64",
  "msgpackr-extract-darwin-x64",
  "msgpackr-extract-linux-arm",
  "msgpackr-extract-linux-arm64",
  "msgpackr-extract-linux-x64",
  "msgpackr-extract-win32-arm64",
  "msgpackr-extract-win32-x64",
]

const targetPtyPackage = (() => {
  const target = process.env.OPENCODE_DESKTOP_TARGET
  if (!target) return
  const name = `node-pty-${target}`
  if (ptyPackages.includes(name)) return name
  throw new Error(`Unsupported OPENCODE_DESKTOP_TARGET: ${target}`)
})()

const targetMsgpackrPackage = (() => {
  const target = process.env.OPENCODE_DESKTOP_TARGET
  if (!target) return
  const name = `msgpackr-extract-${target}`
  if (msgpackrPackages.includes(name)) return name
  throw new Error(`Unsupported OPENCODE_DESKTOP_TARGET: ${target}`)
})()

const getBase = (): Configuration => ({
  artifactName: "opencode-electron-${os}-${arch}.${ext}",
  directories: {
    output: "dist",
    buildResources: "resources",
  },
  files: [
    "out/**/*",
    "resources/**/*",
    ...(targetPtyPackage
      ? ptyPackages.filter((name) => name !== targetPtyPackage).map((name) => `!node_modules/@lydell/${name}/**/*`)
      : []),
    ...(targetMsgpackrPackage
      ? msgpackrPackages
          .filter((name) => name !== targetMsgpackrPackage)
          .map((name) => `!node_modules/@msgpackr-extract/${name}/**/*`)
      : []),
  ],
  extraResources: [
    {
      from: "native/",
      to: "native/",
      filter: ["index.js", "index.d.ts", "build/Release/mac_window.node", "swift-build/**"],
    },
  ],
  mac: {
    category: "public.app-category.developer-tools",
    icon: `resources/icons/icon.icns`,
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: "resources/entitlements.plist",
    entitlementsInherit: "resources/entitlements.plist",
    notarize: true,
    target: ["dmg", "zip"],
  },
  dmg: {
    sign: true,
  },
  protocols: {
    name: "OpenCode",
    schemes: ["opencode"],
  },
  win: {
    icon: `resources/icons/icon.ico`,
    signtoolOptions: {
      sign: signWindows,
    },
    target: ["nsis"],
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    installerIcon: `resources/icons/icon.ico`,
    installerHeaderIcon: `resources/icons/icon.ico`,
  },
  linux: {
    icon: `resources/icons`,
    category: "Development",
    target: ["AppImage", "deb", "rpm"],
  },
})

function getConfig() {
  const base = getBase()

  switch (channel) {
    case "dev": {
      return {
        ...base,
        appId: "ai.opencode.desktop.dev",
        productName: "OpenCode Dev",
        rpm: { packageName: "opencode-dev" },
      }
    }
    case "beta": {
      return {
        ...base,
        appId: "ai.opencode.desktop.beta",
        productName: "OpenCode Beta",
        protocols: { name: "OpenCode Beta", schemes: ["opencode"] },
        publish: { provider: "github", owner: "anomalyco", repo: "opencode-beta", channel: "latest" },
        rpm: { packageName: "opencode-beta" },
      }
    }
    case "prod": {
      return {
        ...base,
        appId: "ai.opencode.desktop",
        productName: "OpenCode",
        protocols: { name: "OpenCode", schemes: ["opencode"] },
        publish: { provider: "github", owner: "anomalyco", repo: "opencode", channel: "latest" },
        rpm: { packageName: "opencode" },
      }
    }
  }
}

export default getConfig()
