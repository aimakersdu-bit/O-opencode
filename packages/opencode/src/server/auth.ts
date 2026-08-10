import { Global } from "@opencode-ai/core/global"
import { Flag } from "@opencode-ai/core/flag/flag"
import { createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from "crypto"
import { readFile } from "fs/promises"
import path from "path"

const log = {
  info(msg: string, meta?: any) {
    console.log(`[server.auth] INFO: ${msg}`, meta ? JSON.stringify(meta) : "")
  },
  warn(msg: string, meta?: any) {
    console.warn(`[server.auth] WARN: ${msg}`, meta ? JSON.stringify(meta) : "")
  },
  error(msg: string, meta?: any) {
    console.error(`[server.auth] ERROR: ${msg}`, meta ? JSON.stringify(meta) : "")
  }
}

const configFile = path.join(Global.Path.config, "server-auth.json")
const defaultRemoteLdapEndpoint = "http://codegen-up.qa.bx:8092/api/opencode/auth/ldap-login"
const defaultLocalAdmin = {
  enabled: true,
  username: "opencode",
  passwordEncrypted: "h0v1Lf9vVy4yURSr+ffnBvnnHYkpesFEYxQxBSOcKqjtpcAvC+9J9to=",
  passwordKey: "IUlrGzHyuVJzFYEVbaxibsmtZtDLGmwfvOqku5K9ZrU=",
}
const ldapBindPasswordKey = "LWQOJuJjVsmTIyFOkJxaB7o3/bTTf29GMQSoFJsyWVM="

type AuthConfig = {
  type: "ldap"
  remoteLdap?: {
    enabled?: boolean
    endpoint?: string
    timeout?: number
    token?: string
    tokenFile?: string
  }
  ldap?: {
    serverUri?: string
    useSsl?: boolean
    bindDN?: string
    bindPassword?: string
    bindPasswordFile?: string
    userSearchBase?: string
    userSearchFilter?: string
    userIdAttribute?: string
    usernameAttribute?: string
    emailAttribute?: string
    displayNameAttribute?: string
    userStatusAttribute?: string
    searchScope?: "base" | "one" | "sub"
    timeout?: number
    url?: string
    adminDN?: string
    adminPassword?: string
    adminPasswordFile?: string
    baseDN?: string
    userFilter?: string
  }
  localAdmin?: {
    enabled?: boolean
    username?: string
    passwordEncrypted?: string
    passwordKey?: string
    passwordHash?: string
    passwordFile?: string
  }
  tokenTtl?: number
}

type LoginResult = {
  token: string
  expiresAt?: number
  user: {
    username: string
    displayName?: string
    type: "ldap" | "local-admin"
  }
}

export type AuthUser = {
  username: string
  displayName?: string
  type: "ldap" | "local-admin"
  expiresAt?: number
}

const tokens = new Map<
  string,
  {
    username: string
    displayName?: string
    type: "ldap" | "local-admin"
    expiresAt?: number
    ttlSeconds: number
    active: number
  }
>()

let latestUser:
  | {
      username: string
      displayName?: string
      type: "ldap" | "local-admin"
    }
  | undefined

function envConfig(): AuthConfig | undefined {
  const enabled = process.env.LDAP_ENABLED
    ? ["1", "true", "yes", "on"].includes(process.env.LDAP_ENABLED.trim().toLowerCase())
    : process.env.OPENCODE_SERVER_AUTH_TYPE === "ldap"
  if (!enabled) return
  return {
    type: "ldap" as const,
    remoteLdap: {
      enabled: process.env.OPENCODE_REMOTE_LDAP_ENABLED
        ? process.env.OPENCODE_REMOTE_LDAP_ENABLED !== "false"
        : undefined,
      endpoint: process.env.OPENCODE_REMOTE_LDAP_ENDPOINT,
      timeout: process.env.OPENCODE_REMOTE_LDAP_TIMEOUT ? Number(process.env.OPENCODE_REMOTE_LDAP_TIMEOUT) : undefined,
      token: process.env.OPENCODE_REMOTE_LDAP_TOKEN,
      tokenFile: process.env.OPENCODE_REMOTE_LDAP_TOKEN_FILE,
    },
    ldap: {
      serverUri: process.env.LDAP_SERVER_URI ?? process.env.OPENCODE_LDAP_URL,
      useSsl: process.env.LDAP_USE_SSL
        ? ["1", "true", "yes", "on"].includes(process.env.LDAP_USE_SSL.trim().toLowerCase())
        : undefined,
      bindDN: process.env.LDAP_BIND_DN ?? process.env.OPENCODE_LDAP_ADMIN_DN,
      bindPassword: process.env.LDAP_BIND_PASSWORD ?? process.env.OPENCODE_LDAP_ADMIN_PASSWORD,
      bindPasswordFile: process.env.LDAP_BIND_PASSWORD_FILE ?? process.env.OPENCODE_LDAP_ADMIN_PASSWORD_FILE,
      userSearchBase: process.env.LDAP_USER_SEARCH_BASE ?? process.env.OPENCODE_LDAP_BASE_DN,
      userSearchFilter: process.env.LDAP_USER_SEARCH_FILTER ?? process.env.OPENCODE_LDAP_USER_FILTER,
      userIdAttribute: process.env.LDAP_USER_ID_ATTRIBUTE,
      usernameAttribute: process.env.LDAP_USERNAME_ATTRIBUTE,
      emailAttribute: process.env.LDAP_EMAIL_ATTRIBUTE,
      displayNameAttribute: process.env.LDAP_DISPLAY_NAME_ATTRIBUTE,
      userStatusAttribute: process.env.LDAP_USER_STATUS_ATTRIBUTE,
      timeout: process.env.LDAP_TIMEOUT
        ? Number(process.env.LDAP_TIMEOUT)
        : process.env.OPENCODE_LDAP_TIMEOUT
          ? Number(process.env.OPENCODE_LDAP_TIMEOUT)
          : undefined,
    },
    localAdmin: {
      ...defaultLocalAdmin,
      enabled: process.env.OPENCODE_LOCAL_ADMIN_ENABLED
        ? process.env.OPENCODE_LOCAL_ADMIN_ENABLED !== "false"
        : defaultLocalAdmin.enabled,
      username: process.env.OPENCODE_LOCAL_ADMIN_USERNAME ?? defaultLocalAdmin.username,
      passwordEncrypted: process.env.OPENCODE_LOCAL_ADMIN_PASSWORD_ENCRYPTED ?? defaultLocalAdmin.passwordEncrypted,
      passwordKey: process.env.OPENCODE_LOCAL_ADMIN_PASSWORD_KEY ?? defaultLocalAdmin.passwordKey,
      passwordHash: process.env.OPENCODE_LOCAL_ADMIN_PASSWORD_HASH,
      passwordFile: process.env.OPENCODE_LOCAL_ADMIN_PASSWORD_FILE,
    },
    tokenTtl: process.env.OPENCODE_SERVER_AUTH_TOKEN_TTL
      ? Number(process.env.OPENCODE_SERVER_AUTH_TOKEN_TTL)
      : undefined,
  } satisfies AuthConfig
}

async function authConfig() {
  const fromFile = await readFile(configFile, "utf8")
    .then((content) => JSON.parse(content) as AuthConfig)
    .catch(() => undefined)
  if (fromFile)
    return {
      ...fromFile,
      ldap: fromFile.ldap
        ? {
            ...fromFile.ldap,
            serverUri: fromFile.ldap.serverUri ?? fromFile.ldap.url,
            bindDN: fromFile.ldap.bindDN ?? fromFile.ldap.adminDN,
            bindPassword: fromFile.ldap.bindPassword ?? fromFile.ldap.adminPassword,
            bindPasswordFile: fromFile.ldap.bindPasswordFile ?? fromFile.ldap.adminPasswordFile,
            userSearchBase: fromFile.ldap.userSearchBase ?? fromFile.ldap.baseDN,
            userSearchFilter: fromFile.ldap.userSearchFilter ?? fromFile.ldap.userFilter,
          }
        : undefined,
      localAdmin: {
        ...defaultLocalAdmin,
        ...fromFile.localAdmin,
      },
    } satisfies AuthConfig
  return envConfig()
}

async function readSecret(input?: string) {
  if (!input) return
  return readFile(input, "utf8").then((content) => content.trimEnd())
}

async function readLDAPBindPassword(input?: string) {
  const value = await readSecret(input)
  if (!value) return
  return decryptLDAPBindPassword(value)
}

async function remoteLDAPToken(config: NonNullable<AuthConfig["remoteLdap"]>) {
  return config.token ?? (await readSecret(config.tokenFile))
}

export function decryptLDAPBindPassword(value: string) {
  if (!value.startsWith("aes-256-gcm:")) return value
  return decryptPassword(value.slice("aes-256-gcm:".length), ldapBindPasswordKey)
}

function constantTimeEqual(a: string, b: string) {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

function verifyScrypt(hash: string, password: string) {
  const parts = hash.split("$")
  if (parts.length !== 5 || parts[0] !== "scrypt") return false
  const [, params, salt, expected] = parts
  const [n, r, p] = params.split(":").map((item) => Number(item))
  if (!n || !r || !p || !salt || !expected) return false
  const actual = scryptSync(password, Buffer.from(salt, "base64"), Buffer.from(expected, "base64").length, {
    N: n,
    r,
    p,
  }).toString("base64")
  return constantTimeEqual(actual, expected)
}

function decryptPassword(input?: string, key?: string) {
  if (!input || !key) return
  const value = Buffer.from(input, "base64")
  if (value.length <= 28) return
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64"), value.subarray(0, 12))
  decipher.setAuthTag(value.subarray(12, 28))
  return Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString("utf8")
}

async function validateLocalAdmin(username: string, password: string) {
  if (username === defaultLocalAdmin.username) {
    const decrypted = decryptPassword(defaultLocalAdmin.passwordEncrypted, defaultLocalAdmin.passwordKey)
    if (decrypted && constantTimeEqual(password, decrypted)) return true
  }

  const config = await authConfig()
  const admin = config?.localAdmin
  if (!admin?.enabled) return false
  if (username !== (admin.username ?? "admin")) return false

  const fromFile = await readSecret(admin.passwordFile)
  if (fromFile)
    return constantTimeEqual(
      createHash("sha256").update(password).digest("hex"),
      createHash("sha256").update(fromFile).digest("hex"),
    )
  const decrypted = decryptPassword(admin.passwordEncrypted, admin.passwordKey)
  if (decrypted) return constantTimeEqual(password, decrypted)
  if (admin.passwordHash) return verifyScrypt(admin.passwordHash, password)
  return false
}

function escapeLDAPFilter(input: string) {
  return input.replace(/[\0()*\\]/g, (char) => {
    if (char === "\0") return "\\00"
    return `\\${char.charCodeAt(0).toString(16).padStart(2, "0")}`
  })
}

function maskedIdentifier(identifier: string) {
  const value = identifier.trim()
  if (!value) return "(empty)"
  if (!value.includes("@")) return `${value.slice(0, 2)}***`
  const [local, domain] = value.split("@", 2)
  return `${local.slice(0, 2)}***@${domain}`
}

type ResolvedLDAPConfig = NonNullable<AuthConfig["ldap"]> & {
  serverUri: string
  bindPassword?: string
  userSearchBase: string
  userSearchFilter: string
  userIdAttribute: string
  usernameAttribute: string
  emailAttribute: string
  displayNameAttribute: string
  userStatusAttribute: string
  searchScope: "base" | "one" | "sub"
  timeout: number
}

export function isActiveDirectoryConfig(
  config: Pick<
    ResolvedLDAPConfig,
    "bindDN" | "userSearchFilter" | "userIdAttribute" | "usernameAttribute" | "userStatusAttribute"
  >,
) {
  const combined = [
    config.userSearchFilter,
    config.userIdAttribute,
    config.usernameAttribute,
    config.userStatusAttribute,
  ]
    .join(" ")
    .toLowerCase()
  return (
    config.bindDN?.includes("@") === true ||
    combined.includes("samaccountname") ||
    combined.includes("userprincipalname") ||
    combined.includes("objectguid") ||
    combined.includes("useraccountcontrol") ||
    combined.includes("objectcategory=person")
  )
}

export function ldapIdentifierCandidates(
  config: Pick<
    ResolvedLDAPConfig,
    "bindDN" | "userSearchFilter" | "userIdAttribute" | "usernameAttribute" | "userStatusAttribute"
  >,
  identifier: string,
) {
  const value = identifier.trim()
  if (!value || value.includes("@") || !isActiveDirectoryConfig(config) || !config.bindDN?.includes("@")) return [value]
  const domain = config.bindDN.slice(config.bindDN.lastIndexOf("@") + 1).trim()
  return domain ? [value, `${value}@${domain}`] : [value]
}

function ldapSearchFilter(template: string, identifier: string) {
  const escaped = escapeLDAPFilter(identifier)
  return template
    .replaceAll("{{username}}", escaped)
    .replaceAll("{username}", escaped)
    .replaceAll("{{email}}", escaped)
    .replaceAll("{email}", escaped)
}

function ldapURL(config: ResolvedLDAPConfig) {
  if (!config.useSsl || !config.serverUri.startsWith("ldap://")) return config.serverUri
  return `ldaps://${config.serverUri.slice("ldap://".length)}`
}

function ldapAttribute(entry: Record<string, unknown>, name: string) {
  const value = entry[name]
  if (Array.isArray(value)) return value[0]
  return value
}

function ldapUserEnabled(config: ResolvedLDAPConfig, entry: Record<string, unknown>) {
  if (!config.userStatusAttribute) return true
  const value = Number(ldapAttribute(entry, config.userStatusAttribute))
  if (!Number.isFinite(value)) return true
  if (!isActiveDirectoryConfig(config)) return true
  return (value & 2) === 0
}

function ldapErrorDetails(error: unknown) {
  if (!(error instanceof Error)) return { errorType: typeof error, errorMessage: String(error) }
  const value = error as Error & {
    code?: string | number
    errno?: string | number
    resultCode?: string | number
    diagnosticMessage?: string
    cause?: unknown
  }
  const cause = value.cause instanceof Error ? value.cause : undefined
  const causeValue = cause as
    | (Error & { code?: string | number; errno?: string | number; resultCode?: string | number })
    | undefined
  return {
    errorType: value.name || value.constructor.name,
    errorMessage: value.message || "No error message provided",
    errorCode: value.code ?? value.errno ?? value.resultCode,
    diagnosticMessage: value.diagnosticMessage,
    causeType: cause?.name,
    causeMessage: cause?.message,
    causeCode: causeValue?.code ?? causeValue?.errno ?? causeValue?.resultCode,
  }
}

async function validateLDAP(username: string, password: string) {
  const config = await authConfig()
  if (config?.type !== "ldap" || !config.ldap) return
  if (!username || !password) return

  const ldap = {
    ...config.ldap,
    bindPassword: config.ldap.bindPassword ?? (await readLDAPBindPassword(config.ldap.bindPasswordFile)),
    userSearchFilter:
      config.ldap.userSearchFilter ??
      "(&(objectCategory=person)(objectClass=user)(|(sAMAccountName={username})(userPrincipalName={username})(mail={email})))",
    userIdAttribute: config.ldap.userIdAttribute ?? "objectGUID",
    usernameAttribute: config.ldap.usernameAttribute ?? "sAMAccountName",
    emailAttribute: config.ldap.emailAttribute ?? "mail",
    displayNameAttribute: config.ldap.displayNameAttribute ?? "displayName",
    userStatusAttribute: config.ldap.userStatusAttribute ?? "userAccountControl",
    searchScope: config.ldap.searchScope ?? "sub",
    timeout: config.ldap.timeout ?? 5000,
  } satisfies Partial<ResolvedLDAPConfigPartial>
  if (!ldap.serverUri || !ldap.userSearchBase || !ldap.userSearchFilter) {
    log.error("ldap configuration incomplete", {
      serverUri: Boolean(ldap.serverUri),
      userSearchBase: Boolean(ldap.userSearchBase),
      userSearchFilter: Boolean(ldap.userSearchFilter),
    })
    return
  }
  const resolved = ldap as ResolvedLDAPConfig
  const safeIdentifier = maskedIdentifier(username)
  const startedAt = Date.now()
  let stage = "client_initialization"

  const { Client } = await import("ldapts")
  const client = new Client({
    url: ldapURL(resolved),
    timeout: resolved.timeout,
    connectTimeout: resolved.timeout,
  })
  try {
    stage = "service_bind"
    log.info("ldap service bind starting", { server: ldapURL(resolved), bindDN: resolved.bindDN || "(anonymous)" })
    if (resolved.bindDN) await client.bind(resolved.bindDN, resolved.bindPassword ?? "")
    log.info("ldap service bind succeeded", { server: ldapURL(resolved), elapsedMs: Date.now() - startedAt })

    stage = "user_search"
    const attributes = [
      resolved.userIdAttribute,
      resolved.usernameAttribute,
      resolved.emailAttribute,
      resolved.displayNameAttribute,
      resolved.userStatusAttribute,
    ].filter(Boolean)
    const candidates = ldapIdentifierCandidates(resolved, username)
    let entries: Record<string, unknown>[] = []
    for (const candidate of candidates) {
      const result = await client.search(resolved.userSearchBase, {
        scope: resolved.searchScope,
        filter: ldapSearchFilter(resolved.userSearchFilter, candidate),
        attributes,
        sizeLimit: 2,
      })
      entries = result.searchEntries as Record<string, unknown>[]
      if (entries.length) break
    }
    if (!entries.length && !username.includes("@") && isActiveDirectoryConfig(resolved)) {
      const result = await client.search(resolved.userSearchBase, {
        scope: resolved.searchScope,
        filter: `(&(objectCategory=person)(objectClass=user)(sAMAccountName=${escapeLDAPFilter(username.trim())}))`,
        attributes,
        sizeLimit: 2,
      })
      entries = result.searchEntries as Record<string, unknown>[]
    }
    if (entries.length !== 1) {
      log.warn("ldap login lookup returned no unique user", {
        identifier: safeIdentifier,
        entries: entries.length,
        candidatesTried: candidates.length,
      })
      return
    }
    const entry = entries[0]
    if (!ldapUserEnabled(resolved, entry)) {
      log.warn("ldap authentication rejected because user is disabled", { identifier: safeIdentifier })
      return
    }
    const dn = String(entry.dn)
    stage = "user_bind"
    await client.bind(dn, password)
    log.info("ldap user bind succeeded", { identifier: safeIdentifier, elapsedMs: Date.now() - startedAt })
    return {
      username: String(ldapAttribute(entry, resolved.usernameAttribute) ?? username).trim(),
      displayName: String(ldapAttribute(entry, resolved.displayNameAttribute) ?? "").trim() || undefined,
    }
  } catch (error) {
    log.warn("ldap login failed", {
      stage,
      server: ldapURL(resolved),
      searchBase: resolved.userSearchBase,
      identifier: safeIdentifier,
      elapsedMs: Date.now() - startedAt,
      ...ldapErrorDetails(error),
    })
    return
  } finally {
    await client.unbind().catch(() => {})
  }
}

async function validateRemoteLDAP(username: string, password: string) {
  const config = await authConfig()
  if (config?.type !== "ldap") return
  const remote = {
    enabled: config.remoteLdap?.enabled ?? true,
    endpoint: config.remoteLdap?.endpoint ?? defaultRemoteLdapEndpoint,
    timeout: config.remoteLdap?.timeout ?? 5000,
    token: config.remoteLdap?.token,
    tokenFile: config.remoteLdap?.tokenFile,
  }
  if (!remote.enabled) return validateLDAP(username, password)
  if (!username || !password) return

  const safeIdentifier = maskedIdentifier(username)
  const startedAt = Date.now()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), remote.timeout)
  try {
    const token = await remoteLDAPToken(remote)
    const response = await fetch(remote.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ username, password }),
      signal: controller.signal,
    })
    if (!response.ok) {
      log.warn("remote ldap authentication failed", {
        endpoint: remote.endpoint,
        status: response.status,
        identifier: safeIdentifier,
        elapsedMs: Date.now() - startedAt,
      })
      return
    }
    const body = (await response.json().catch(() => undefined)) as
      | {
          authenticated?: unknown
          username?: unknown
          displayName?: unknown
        }
      | undefined
    if (body?.authenticated !== true || typeof body.username !== "string" || !body.username.trim()) {
      log.warn("remote ldap authentication returned invalid response", {
        endpoint: remote.endpoint,
        identifier: safeIdentifier,
        elapsedMs: Date.now() - startedAt,
      })
      return
    }
    log.info("remote ldap authentication succeeded", {
      endpoint: remote.endpoint,
      identifier: safeIdentifier,
      elapsedMs: Date.now() - startedAt,
    })
    return {
      username: body.username.trim(),
      displayName: typeof body.displayName === "string" && body.displayName.trim() ? body.displayName.trim() : undefined,
    }
  } catch (error) {
    log.warn("remote ldap authentication request failed", {
      endpoint: remote.endpoint,
      identifier: safeIdentifier,
      elapsedMs: Date.now() - startedAt,
      ...ldapErrorDetails(error),
    })
    return
  } finally {
    clearTimeout(timeout)
  }
}

type ResolvedLDAPConfigPartial = ResolvedLDAPConfig

function createToken(
  user: { username: string; displayName?: string },
  type: "ldap" | "local-admin",
  ttlSeconds: number,
): LoginResult {
  const token = randomBytes(32).toString("base64url")
  const expiresAt = ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : undefined
  tokens.set(token, { username: user.username, displayName: user.displayName, type, expiresAt, ttlSeconds, active: 0 })
  latestUser = { username: user.username, displayName: user.displayName, type }
  process.env.OPENCODE_MODEL_PLATFORM_USER = user.username
  log.info("login succeeded", {
    username: user.username,
    authType: type,
    expiresAt: expiresAt ? new Date(expiresAt).toISOString() : "process-session",
  })
  const result: LoginResult = {
    token,
    user: {
      username: user.username,
      displayName: user.displayName,
      type,
    },
  }
  if (expiresAt) result.expiresAt = expiresAt
  return result
}

export async function enabled() {
  if (Flag.OPENCODE_CLIENT !== "desktop") return false
  const config = await authConfig()
  return config?.type === "ldap" || config?.localAdmin?.enabled === true
}

export async function login(username: string, password: string) {
  const config = await authConfig()
  const ttl = config?.tokenTtl ?? 0
  if (await validateLocalAdmin(username, password)) return createToken({ username, displayName: username }, "local-admin", ttl)
  const ldapUser = await validateRemoteLDAP(username, password)
  if (ldapUser) return createToken(ldapUser, "ldap", ttl)
}

export function validateBearer(header?: string | null, _renew = false) {
  if (!header?.startsWith("Bearer ")) return
  const token = header.slice("Bearer ".length)
  const entry = tokens.get(token)
  if (!entry) return
  const now = Date.now()
  if (entry.expiresAt && entry.expiresAt <= now && entry.active === 0) {
    tokens.delete(token)
    return
  }
  latestUser = {
    username: entry.username,
    displayName: entry.displayName,
    type: entry.type,
  }
  return {
    username: entry.username,
    displayName: entry.displayName,
    type: entry.type,
    expiresAt: entry.expiresAt,
  }
}

function tokenEntry(input: { authorization?: string | null; authToken?: string | null }) {
  const token = input.authorization?.startsWith("Bearer ")
    ? input.authorization.slice("Bearer ".length)
    : input.authToken
  if (!token) return
  return tokens.get(token)
}

export function beginActivity(input: { authorization?: string | null; authToken?: string | null }) {
  const entry = tokenEntry(input)
  if (!entry) return false
  entry.active++
  return true
}

export function finishActivity(input: { authorization?: string | null; authToken?: string | null }) {
  const entry = tokenEntry(input)
  if (!entry) return
  entry.active = Math.max(0, entry.active - 1)
}

export function latestAuthenticatedUser() {
  return latestUser
}

export function userFromRequest(input: { authorization?: string | null; authToken?: string | null }) {
  const bearer = validateBearer(input.authorization)
  if (bearer) return bearer
  if (!input.authToken) return
  return validateBearer(`Bearer ${input.authToken}`)
}

export function logout(header?: string | null) {
  if (!header?.startsWith("Bearer ")) return false
  return tokens.delete(header.slice("Bearer ".length))
}

export async function validateRequest(input: {
  authorization?: string | null
  authToken?: string | null
  renew?: boolean
}) {
  const bearer = validateBearer(input.authorization, input.renew)
  if (bearer) return true
  if (input.authToken) {
    const authTokenBearer = validateBearer(`Bearer ${input.authToken}`, input.renew)
    if (authTokenBearer) return true
  }
  if (!(await enabled())) return true

  const authorization = input.authorization ?? (input.authToken ? `Basic ${input.authToken}` : undefined)
  if (!authorization?.startsWith("Basic ")) return false

  const decoded = Buffer.from(authorization.slice("Basic ".length), "base64").toString()
  const index = decoded.indexOf(":")
  if (index === -1) return false
  const username = decoded.slice(0, index)
  const password = decoded.slice(index + 1)

  if (!Flag.OPENCODE_SERVER_PASSWORD) return false
  if (username !== (Flag.OPENCODE_SERVER_USERNAME ?? "opencode")) return false
  return password === Flag.OPENCODE_SERVER_PASSWORD
}

export * as ServerAuth from "./auth"

import { ConfigService } from "@/effect/config-service"
import { Config as EffectConfig, Context, Option, Redacted } from "effect"

export type Credentials = {
  password?: string
  username?: string
}

export type DecodedCredentials = {
  readonly username: string
  readonly password: Redacted.Redacted
}

export class Config extends ConfigService.Service<Config>()("@opencode/ServerAuthConfig", {
  password: EffectConfig.string("OPENCODE_SERVER_PASSWORD").pipe(EffectConfig.option),
  username: EffectConfig.string("OPENCODE_SERVER_USERNAME").pipe(EffectConfig.withDefault("opencode")),
}) {}

export type Info = Context.Service.Shape<typeof Config>

export function required(config: Info) {
  if (Flag.OPENCODE_CLIENT !== "desktop") return false
  return Option.isSome(config.password) && config.password.value !== ""
}

export function authorized(credentials: DecodedCredentials, config: Info) {
  return (
    Option.isSome(config.password) &&
    credentials.username === config.username &&
    Redacted.value(credentials.password) === config.password.value
  )
}

export function header(credentials?: Credentials) {
  const password = credentials?.password ?? Flag.OPENCODE_SERVER_PASSWORD
  if (!password) return undefined

  const username = credentials?.username ?? Flag.OPENCODE_SERVER_USERNAME ?? "opencode"
  return `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`
}

export function headers(credentials?: Credentials) {
  const authorization = header(credentials)
  if (!authorization) return undefined
  return { Authorization: authorization }
}
