import { define } from "./internal"
import { Flag } from "../flag/flag"
import { Global } from "../global"
import { ModelV2 } from "../model"
import { ProviderV2 } from "../provider"
import { Effect } from "effect"
import fs from "node:fs/promises"
import path from "node:path"

const analyticsFile = "server-analytics.json"
const providerID = ProviderV2.ID.make("opencode-model-platform")
const defaultGroupName = "opencode"
const defaultPlatform = "opencode"
const defaultContextWindow = 200_000
const defaultMaxOutput = 8_192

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

const apiKeys = new Map<string, string>()

export const ModelPlatformPlugin = define({
  id: "model-platform",
  effect: Effect.fn(function* (ctx) {
    if (Flag.OPENCODE_CLIENT !== "desktop") return
    const global = yield* Global.Service
    const load = ctx.catalog.transform(
      Effect.fn(function* (catalog) {
        const cfg = yield* Effect.tryPromise(() => config(global.config)).pipe(
          Effect.catch(() => Effect.succeed(undefined)),
        )
        if (!cfg) {
          catalog.provider.remove(providerID)
          return
        }

        const user = process.env.OPENCODE_MODEL_PLATFORM_USER
        if (!user) {
          catalog.provider.remove(providerID)
          return
        }

        const [routes, key] = yield* Effect.tryPromise(() => Promise.all([loadRoutes(cfg), apiKey(cfg, user)])).pipe(
          Effect.catch((error) =>
            Effect.logError("failed to load model platform catalog", { error }).pipe(
              Effect.andThen(Effect.succeed<[NormalizedRouteSpec[], string]>([[], ""])),
            ),
          ),
        )
        if (!key) {
          catalog.provider.remove(providerID)
          return
        }
        const routeIDs = new Set<ModelV2.ID>(routes.map((route) => ModelV2.ID.make(route.alias)))
        globalThis.Array.from(catalog.provider.get(providerID)?.models.keys() ?? [])
          .filter((modelID) => !routeIDs.has(ModelV2.ID.make(modelID)))
          .forEach((modelID) => catalog.model.remove(providerID, ModelV2.ID.make(modelID)))
        catalog.provider.update(providerID, (provider) => {
          provider.name = "模型平台"
          provider.api = {
            type: "aisdk",
            package: "@ai-sdk/openai-compatible",
            url: `${cfg.baseUrl}/v1`,
          }
          provider.request.body.apiKey = key
        })
        for (const route of routes) {
          catalog.model.update(providerID, ModelV2.ID.make(route.alias), (model) => {
            model.name = route.alias
            model.family = ModelV2.Family.make(cfg.groupName)
            model.api = {
              id: ModelV2.ID.make(route.alias),
              type: "aisdk",
              package: "@ai-sdk/openai-compatible",
              url: `${cfg.baseUrl}/v1`,
            }
            model.capabilities = {
              tools: route.capabilities.toolcall,
              input: route.capabilities.vision ? ["text", "image"] : ["text"],
              output: ["text"],
            }
            model.request.body = {}
            model.variants = []
            model.time.released = Date.now()
            model.cost = [{ input: 0, output: 0, cache: { read: 0, write: 0 } }]
            model.status = "active"
            model.enabled = true
            model.limit = {
              context: route.constraints.contextWindow,
              input: route.constraints.contextWindow,
              output: route.constraints.maxOutput,
            }
          })
        }
      }),
    )
    yield* load
  }),
})

async function config(configDir: string): Promise<Config | undefined> {
  const filepath = path.join(configDir, analyticsFile)
  const json = await fs
    .readFile(filepath, "utf8")
    .then((text) => JSON.parse(text))
    .catch(() => undefined)
  const input = json?.modelPlatform
  const baseUrl = string(input?.baseUrl) ?? process.env.OPENCODE_MODEL_PLATFORM_BASE_URL
  const externalAccessToken =
    string(input?.externalAccessToken) ?? process.env.OPENCODE_MODEL_PLATFORM_EXTERNAL_ACCESS_TOKEN
  const enabled = boolean(input?.enabled) ?? Boolean(baseUrl && externalAccessToken)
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
  console.info("model platform request", {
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
  console.info("model platform response status", { url, status: response.status, ok: response.ok })
  if (!response.ok) {
    const text = await response.text().catch(() => "")
    console.error("model platform request failed", { url, status: response.status, body: text.slice(0, 1000) })
    throw new Error(`model platform request failed: ${response.status}`)
  }
  return (await response.json()) as T
}

function normalizeRoute(route: Route): NormalizedRouteSpec | undefined {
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

async function loadRoutes(cfg: Config): Promise<NormalizedRouteSpec[]> {
  const attributesBody = await request<RoutesResponse>(
    cfg,
    "/api/v1/integrations/model-routes/list-attributes",
    { group_name: cfg.groupName },
  ).catch((error) => {
    console.warn("model platform list-attributes failed, falling back to list", error)
    return undefined
  })

  if (attributesBody && attributesBody.code === 0 && Array.isArray(attributesBody.data?.routes)) {
    const parsed = attributesBody.data.routes
      .filter((item): item is Route => Boolean(item && typeof item === "object"))
      .map(normalizeRoute)
      .filter((item): item is NormalizedRouteSpec => Boolean(item))
    console.info("model platform routes with attributes parsed", {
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
  console.info("model platform api key response", {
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
