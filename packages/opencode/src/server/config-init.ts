import { Global } from "@opencode-ai/core/global"
import fs from "fs/promises"
import path from "path"

const authFile = "server-auth.json"
const analyticsFile = "server-analytics.json"
const secretFile = path.join("secrets", "ldap-bind-password")
const encryptedBindPassword = "aes-256-gcm:sJHD9P5DqhPsPQwNvUwtcLc7WvTi8y2YhiTvKP43vKRBlukk\n"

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
    .then((content) => JSON.parse(content) as { ldap?: { serverUri?: string }; tokenTtl?: number })
    .catch(() => undefined)
  if (!config) return false
  const ldap = config.ldap?.serverUri === "ldap://10.2.36.98:389"
  const ttl = config.tokenTtl === 120
  if (!ldap && !ttl) return false
  if (ldap && config.ldap) config.ldap.serverUri = "ldap://172.19.130.3:389"
  if (ttl) config.tokenTtl = 604800
  await fs.writeFile(filepath, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 })
  return true
}

export async function initialize(configDir = Global.Path.config) {
  const secrets = path.join(configDir, "secrets")
  await fs.mkdir(secrets, { recursive: true, mode: 0o700 })
  await fs.chmod(configDir, 0o700).catch(() => {})
  await fs.chmod(secrets, 0o700).catch(() => {})

  const passwordFile = path.join(configDir, secretFile)
  const migratedSecret = await fs
    .readFile(passwordFile, "utf8")
    .then((content) => {
      if (content.trimEnd() !== "admin123") return false
      return fs.writeFile(passwordFile, encryptedBindPassword, { mode: 0o600 }).then(() => true)
    })
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false
      throw error
    })
  const secret = migratedSecret || (await create(passwordFile, encryptedBindPassword, 0o600))
  const created = {
    auth: await create(
      path.join(configDir, authFile),
      JSON.stringify(
        {
          type: "ldap",
          ldap: {
            serverUri: "ldap://172.19.130.3:389",
            useSsl: false,
            bindDN: "baixin_coder@qa.bx",
            bindPasswordFile: passwordFile,
            userSearchBase: "OU=中信百信银行,DC=qa,DC=bx",
            userSearchFilter:
              "(&(objectCategory=person)(objectClass=user)(|(userPrincipalName={username})(mail={email})))",
            userIdAttribute: "mail",
            usernameAttribute: "cn",
            emailAttribute: "mail",
            displayNameAttribute: "displayName",
            userStatusAttribute: "userAccountControl",
            searchScope: "sub",
            timeout: 5000,
          },
          localAdmin: {
            enabled: true,
            username: "opencode",
          },
          tokenTtl: 604800,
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
          codeUsage: {
            enabled: true,
            endpoint: "http://codegen-up.qa.bx:8091/api/opencode/code-usage/events",
            timeoutMs: 3000,
          },
        },
        null,
        2,
      ) + "\n",
      0o600,
    ),
    secret,
  }
  const migratedAuth = created.auth ? false : await migrateAuth(path.join(configDir, authFile))

  return {
    configDir,
    files: {
      auth: path.join(configDir, authFile),
      analytics: path.join(configDir, analyticsFile),
      secret: passwordFile,
    },
    created,
    migratedAuth,
    migratedSecret,
  }
}

export * as ServerConfigInit from "./config-init"
