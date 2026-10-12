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
const defaultContextWindow = 200_000
const defaultMaxOutput = 8_192
export const providerID = ProviderV2.ID.make("opencode-model-platform")

type Config = {
  enabled: boolean
  baseUrl: string
  externalAccessToken: string
  groupName: string
  platform: string
  timeoutMs: number
}

type AttributeEntry = {
  description?: unknown
  value?: unknown
}

type UpstreamModel = {
  model?: unknown
  attributes?: Record<string, AttributeEntry | undefined>
}

type Route = {
  route_alias?: unknown
  upstream_models?: unknown
}

export type NormalizedRouteSpec = {
  alias: string
  capabilities: {
    vision: boolean
    reasoning: boolean
    toolcall: boolean
  }
  constraints: {
    contextWindow: number
    maxOutput: number
  }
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

export function normalizeRoute(route: Route): NormalizedRouteSpec | undefined {
  const alias = string(route.route_alias)
  if (!alias) return undefined
  const upstreams = Array.isArray(route.upstream_models)
    ? route.upstream_models.filter((item): item is UpstreamModel => Boolean(item && typeof item === "object"))
    : []

  const vision = upstreams.some((item) => item.attributes?.supports_vision?.value === true)
  const contextWindow =
    upstreams
      .map((item) => number(item.attributes?.context_window?.value))
      .find((value): value is number => Boolean(value && value > 0)) ?? defaultContextWindow

  return {
    alias,
    capabilities: {
      vision,
      reasoning: true,
      toolcall: true,
    },
    constraints: {
      contextWindow,
      maxOutput: defaultMaxOutput,
    },
  }
}

async function routes(cfg: Config): Promise<NormalizedRouteSpec[]> {
  const attributesBody = await request<RoutesResponse>(
    cfg,
    "/api/v1/integrations/model-routes/list-attributes",
    { group_name: cfg.groupName },
  ).catch((error) => {
    console.warn("[model-platform] list-attributes failed, falling back to list", error)
    return undefined
  })

  if (attributesBody && attributesBody.code === 0 && Array.isArray(attributesBody.data?.routes)) {
    const parsed = attributesBody.data.routes
      .filter((item): item is Route => Boolean(item && typeof item === "object"))
      .map(normalizeRoute)
      .filter((item): item is NormalizedRouteSpec => Boolean(item))
    console.info("[model-platform] routes with attributes parsed", {
      groupName: cfg.groupName,
      routeCount: parsed.length,
      routes: parsed.map((item) => ({
        alias: item.alias,
        vision: item.capabilities.vision,
        context: item.constraints.contextWindow,
      })),
    })
    return parsed
  }

  const listBody = await request<RoutesResponse>(cfg, "/api/v1/integrations/model-routes/list", {
    group_name: cfg.groupName,
  })
  if (listBody.code !== 0) throw new Error(String(listBody.message || "failed to list model routes"))
  const list = Array.isArray(listBody.data?.routes) ? listBody.data.routes : []
  return list
    .filter((item): item is Route => Boolean(item && typeof item === "object"))
    .map((item) => string(item.route_alias))
    .filter((item): item is string => Boolean(item))
    .map((alias) => ({
      alias,
      capabilities: { vision: false, reasoning: true, toolcall: true },
      constraints: { contextWindow: defaultContextWindow, maxOutput: defaultMaxOutput },
    }))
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

function makeProvider(cfg: Config, key: string, routes: NormalizedRouteSpec[]): Info {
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
    models: Object.fromEntries(routes.map((route) => [route.alias, model(route, cfg)])),
  }
}

function model(route: NormalizedRouteSpec, cfg: Config): Model {
  return {
    id: ModelV2.ID.make(route.alias),
    providerID,
    name: route.alias,
    family: cfg.groupName,
    api: {
      id: route.alias,
      url: `${cfg.baseUrl}/v1`,
      npm: "@ai-sdk/openai-compatible",
    },
    status: "active",
    headers: {},
    options: {},
    cost: { input: 0, output: 0, cache: { read: 0, write: 0 } },
    limit: {
      context: route.constraints.contextWindow,
      input: route.constraints.contextWindow,
      output: route.constraints.maxOutput,
    },
    capabilities: {
      temperature: true,
      reasoning: route.capabilities.reasoning,
      attachment: route.capabilities.vision,
      toolcall: route.capabilities.toolcall,
      input: {
        text: true,
        audio: false,
        image: route.capabilities.vision,
        video: false,
        pdf: false,
      },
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
