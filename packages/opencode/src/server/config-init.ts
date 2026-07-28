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
    endpoint: "http://codegen-up.qa.bx:8091/api/opencode/auth/ldap-login",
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
    endpoint: "http://codegen-up.qa.bx:8091/api/opencode/code-usage/events",
    timeoutMs: 3000,
  },
  modelPlatform: {
    enabled: false,
    baseUrl: "http://127.0.0.1:8092",
    externalAccessToken: "mock-external-token",
    groupName: "opencode",
    platform: "opencode",
    timeoutMs: 5000,
  },
}

async function create(filepath: string, content: string, mode: number) {
  const handle = await fs.open(filepath, "wx", mode).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "EEXIST") return
    throw error
  })
  if (!handle) return false
  await handle.writeFile(content).finally(() => handle.close())
  return true
}

async function migrateAuth(filepath: string) {
  const config = await fs
    .readFile(filepath, "utf8")
    .then((content) => JSON.parse(content) as Record<string, unknown>)
    .catch(() => undefined)
  if (!config) return false
  const ldap = object(config.ldap)
  const remoteLdap = object(config.remoteLdap)
  const localAdmin = object(config.localAdmin)
  const tokenTtl = config.tokenTtl === 120 || config.tokenTtl === 604800 ? 0 : config.tokenTtl
  const next = {
    ...config,
    configVersion,
    type: typeof config.type === "string" ? config.type : authDefaults.type,
    remoteLdap: {
      ...authDefaults.remoteLdap,
      ...remoteLdap,
    },
    localAdmin: {
      ...authDefaults.localAdmin,
      ...localAdmin,
    },
    tokenTtl: typeof tokenTtl === "number" ? tokenTtl : authDefaults.tokenTtl,
    ...(ldap
      ? {
          ldap: {
            ...ldap,
            ...(ldap.serverUri === "ldap://10.2.36.98:389" ? { serverUri: "ldap://172.19.130.3:389" } : {}),
          },
        }
      : {}),
  }
  if (JSON.stringify(config) === JSON.stringify(next)) return false
  await fs.writeFile(filepath, JSON.stringify(next, null, 2) + "\n", { mode: 0o600 })
  return true
}

async function migrateAnalytics(filepath: string) {
  const config = await fs
    .readFile(filepath, "utf8")
    .then((content) => JSON.parse(content) as Record<string, unknown>)
    .catch(() => undefined)
  if (!config) return false
  const next = {
    ...config,
    configVersion,
    codeUsage: {
      ...analyticsDefaults.codeUsage,
      ...object(config.codeUsage),
    },
    modelPlatform: {
      ...analyticsDefaults.modelPlatform,
      ...object(config.modelPlatform),
    },
  }
  if (JSON.stringify(config) === JSON.stringify(next)) return false
  await fs.writeFile(filepath, JSON.stringify(next, null, 2) + "\n", { mode: 0o600 })
  return true
}

function object(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {}
  return input as Record<string, unknown>
}

export async function initialize(configDir = Global.Path.config) {
  const secrets = path.join(configDir, "secrets")
  await fs.mkdir(secrets, { recursive: true, mode: 0o700 })
  await fs.chmod(configDir, 0o700).catch(() => {})
  await fs.chmod(secrets, 0o700).catch(() => {})

  const created = {
    auth: await create(
      path.join(configDir, authFile),
      JSON.stringify(
        {
          configVersion,
          ...authDefaults,
        },
        null,
        2,
      ) + "\n",
      0o600,
    ),
    analytics: await create(
      path.join(configDir, analyticsFile),
      JSON.stringify(
        {
          configVersion,
          ...analyticsDefaults,
        },
        null,
        2,
      ) + "\n",
      0o600,
    ),
  }
  const migratedAuth = created.auth ? false : await migrateAuth(path.join(configDir, authFile))
  const migratedAnalytics = created.analytics ? false : await migrateAnalytics(path.join(configDir, analyticsFile))

  return {
    configDir,
    files: {
      auth: path.join(configDir, authFile),
      analytics: path.join(configDir, analyticsFile),
    },
    created,
    migratedAuth,
    migratedAnalytics,
  }
}

export * as ServerConfigInit from "./config-init"
