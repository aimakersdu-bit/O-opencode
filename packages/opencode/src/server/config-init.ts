import { Global } from "@opencode-ai/core/global"
import fs from "fs/promises"
import path from "path"

const authFile = "server-auth.json"
const analyticsFile = "server-analytics.json"
const configVersion = 2

const authDefaults = {
  type: "ldap",
  remoteLdap: {
    enabled: true,
    endpoint: "http://codegen-up.qa.bx:8092/api/opencode/auth/ldap-login",
    timeout: 5000,
  },
  localAdmin: {
    enabled: true,
    username: "opencode",
  },
  tokenTtl: 0,
}

const analyticsDefaults = {
  codeUsage: {
    enabled: true,
    endpoint: "http://codegen-up.qa.bx:8092/api/opencode/code-usage/events",
    timeoutMs: 3000,
  },
  modelPlatform: {
    enabled: true,
    baseUrl: "http://modelrouter-pro.qa.bx",
    externalAccessToken: "iy8MCojtQzVKSc6vAhwdU0lOL3TE4DbN",
    groupName: "opencode",
    platform: "opencode",
    timeoutMs: 5000,
  },
}

async function writeConfig(filepath: string, content: unknown) {
  const next = JSON.stringify(content, null, 2) + "\n"
  const previous = await fs.readFile(filepath, "utf8").catch(() => undefined)
  await fs.writeFile(filepath, next, { mode: 0o600 })
  return previous !== next
}

export async function initialize(configDir = Global.Path.config) {
  const secrets = path.join(configDir, "secrets")
  await fs.mkdir(secrets, { recursive: true, mode: 0o700 })
  await fs.chmod(configDir, 0o700).catch(() => {})
  await fs.chmod(secrets, 0o700).catch(() => {})

  const files = {
    auth: path.join(configDir, authFile),
    analytics: path.join(configDir, analyticsFile),
  }
  const written = {
    auth: await writeConfig(files.auth, {
      configVersion,
      ...authDefaults,
    }),
    analytics: await writeConfig(files.analytics, {
      configVersion,
      ...analyticsDefaults,
    }),
  }

  return {
    configDir,
    files,
    created: written,
    migratedAuth: false,
    migratedAnalytics: false,
  }
}

export * as ServerConfigInit from "./config-init"
