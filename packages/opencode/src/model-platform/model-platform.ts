import { Flag } from "@opencode-ai/core/flag/flag"
import { Global } from "@opencode-ai/core/global"
import { ModelV2 } from "@opencode-ai/core/model"
import { ProviderV2 } from "@opencode-ai/core/provider"
import fs from "node:fs/promises"
import path from "node:path"
import type { Info, Model } from "@/provider/provider"
import { ServerAuth } from "@/server/auth"

const analyticsFile = "server-analytics.json"
const defaultGroupName = "opencode"
const defaultPlatform = "opencode"
export const providerID = ProviderV2.ID.make("opencode-model-platform")

type Config = {
  enabled: boolean
  baseUrl: string
  externalAccessToken: string
  groupName: string
  platform: string
  timeoutMs: number
}

type Route = {
  route_alias?: unknown
  upstream_models?: unknown
}

type RoutesResponse = {
  code?: unknown
  message?: unknown
  data?: {
    routes?: unknown
  }
}

type ApiKeyResponse = {
  code?: unknown
  message?: unknown
  data?: {
    api_key?: unknown
  }
}

let cachedProvider: Info | undefined
const apiKeys = new Map<string, string>()

async function config(): Promise<Config | undefined> {
  if (Flag.OPENCODE_CLIENT !== "desktop") {
    console.log(
      `[model-platform] disabled: client=${Flag.OPENCODE_CLIENT} config=${path.join(Global.Path.config, analyticsFile)}`,
    )
    return
  }
  const filepath = path.join(Global.Path.config, analyticsFile)
  const json = await fs
    .readFile(filepath, "utf8")
    .then((text) => JSON.parse(text))
    .catch((error) => {
      console.error(`[model-platform] config read failed: ${filepath}`, error)
      return undefined
    })
  const input = json?.modelPlatform
  const baseUrl = string(input?.baseUrl) ?? process.env.OPENCODE_MODEL_PLATFORM_BASE_URL
  const externalAccessToken =
    string(input?.externalAccessToken) ?? process.env.OPENCODE_MODEL_PLATFORM_EXTERNAL_ACCESS_TOKEN
  const enabled = boolean(input?.enabled) ?? Boolean(baseUrl && externalAccessToken)
  console.log(
    `[model-platform] config: client=${Flag.OPENCODE_CLIENT} file=${filepath} enabled=${enabled} baseUrl=${baseUrl ?? ""} group=${string(input?.groupName) ?? process.env.OPENCODE_MODEL_PLATFORM_GROUP_NAME ?? defaultGroupName}`,
  )
  if (!enabled || !baseUrl || !externalAccessToken) return
  return {
    enabled,
    baseUrl: baseUrl.replace(/\/+$/, ""),
    externalAccessToken,
    groupName: string(input?.groupName) ?? process.env.OPENCODE_MODEL_PLATFORM_GROUP_NAME ?? defaultGroupName,
    platform: string(input?.platform) ?? process.env.OPENCODE_MODEL_PLATFORM_PLATFORM ?? defaultPlatform,
    timeoutMs: number(input?.timeoutMs) ?? 5000,
  }
}

async function request<T>(cfg: Config, pathname: string, body: unknown, token = cfg.externalAccessToken) {
  const url = `${cfg.baseUrl}${pathname}`
  console.info("[model-platform] request", {
    url,
    body,
    hasToken: Boolean(token),
    tokenPrefix: prefix(token),
  })
  const response = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(cfg.timeoutMs),
  })
  const text = await response.text()
  console.info("[model-platform] response", {
    url,
    status: response.status,
    ok: response.ok,
    body: text.slice(0, 2000),
  })
  if (!response.ok) throw new Error(`model platform request failed: ${response.status}`)
  return JSON.parse(text) as T
}

async function routes(cfg: Config) {
  const body = await request<RoutesResponse>(cfg, "/api/v1/integrations/model-routes/list", {
    group_name: cfg.groupName,
  })
  console.info("[model-platform] routes parsed", {
    code: body.code,
    message: body.message,
    groupName: cfg.groupName,
    routeCount: Array.isArray(body.data?.routes) ? body.data.routes.length : 0,
    routes: Array.isArray(body.data?.routes)
      ? body.data.routes
          .filter((item): item is Route => Boolean(item && typeof item === "object"))
          .map((item) => string(item.route_alias))
          .filter((item): item is string => Boolean(item))
      : [],
  })
  if (body.code !== 0) throw new Error(String(body.message || "failed to list model routes"))
  const list = Array.isArray(body.data?.routes) ? body.data.routes : []
  return list
    .filter((item): item is Route => Boolean(item && typeof item === "object"))
    .map((item) => string(item.route_alias))
    .filter((item): item is string => Boolean(item))
}

async function apiKey(cfg: Config, user: string) {
  const key = `${cfg.baseUrl}:${cfg.groupName}:${cfg.platform}:${user}`
  const cached = apiKeys.get(key)
  if (cached) return cached
  const body = await request<ApiKeyResponse>(cfg, "/api/v1/integrations/api-keys/getOrCreate", {
    user,
    platform: cfg.platform,
    group_name: cfg.groupName,
  })
  console.info("[model-platform] api key parsed", {
    code: body.code,
    message: body.message,
    user,
    platform: cfg.platform,
    groupName: cfg.groupName,
    hasApiKey: typeof body.data?.api_key === "string" && Boolean(body.data.api_key.trim()),
    apiKeyPrefix: typeof body.data?.api_key === "string" ? prefix(body.data.api_key) : "",
  })
  if (body.code !== 0 || typeof body.data?.api_key !== "string" || !body.data.api_key.trim()) {
    throw new Error(String(body.message || "failed to get api key"))
  }
  apiKeys.set(key, body.data.api_key)
  return body.data.api_key
}

export async function provider() {
  const cfg = await config()
  if (!cfg) return
  const authEnabled = await ServerAuth.enabled()
  const user = ServerAuth.latestAuthenticatedUser()?.username
  if (authEnabled && !user) {
    console.log("[model-platform] skipped: waiting for authenticated user")
    cachedProvider = undefined
    return
  }
  const modelPlatformUser = user ?? "opencode"
  const [models, key] = await Promise.all([routes(cfg), apiKey(cfg, modelPlatformUser)])
  console.log(`[model-platform] loaded ${models.length} model(s) for user=${modelPlatformUser}`)
  cachedProvider = makeProvider(cfg, key, models)
  return cachedProvider
}

export function cached() {
  return cachedProvider
}

function makeProvider(cfg: Config, key: string, routes: string[]): Info {
  return {
    id: providerID,
    source: "api",
    name: "模型平台",
    env: [],
    key,
    options: {
      apiKey: key,
      baseURL: `${cfg.baseUrl}/v1`,
      includeUsage: true,
    },
    models: Object.fromEntries(routes.map((route) => [route, model(route, cfg)])),
  }
}

function model(route: string, cfg: Config): Model {
  return {
    id: ModelV2.ID.make(route),
    providerID,
    name: route,
    family: cfg.groupName,
    api: {
      id: route,
      url: `${cfg.baseUrl}/v1`,
      npm: "@ai-sdk/openai-compatible",
    },
    status: "active",
    headers: {},
    options: {},
    cost: { input: 0, output: 0, cache: { read: 0, write: 0 } },
    limit: { context: 200_000, input: 200_000, output: 8_192 },
    capabilities: {
      temperature: true,
      reasoning: true,
      attachment: false,
      toolcall: true,
      input: { text: true, audio: false, image: false, video: false, pdf: false },
      output: { text: true, audio: false, image: false, video: false, pdf: false },
      interleaved: false,
    },
    release_date: new Date().toISOString().slice(0, 10),
    variants: {},
  }
}

function string(input: unknown) {
  return typeof input === "string" && input.trim() ? input.trim() : undefined
}

function boolean(input: unknown) {
  return typeof input === "boolean" ? input : undefined
}

function number(input: unknown) {
  return typeof input === "number" && Number.isFinite(input) ? input : undefined
}

function prefix(input: string | undefined) {
  if (!input) return ""
  return input.slice(0, 12)
}
