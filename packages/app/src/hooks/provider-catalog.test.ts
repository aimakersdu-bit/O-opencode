import { expect, test } from "bun:test"
import type { NormalizedProviderListResponse } from "@opencode-ai/session-ui/context"
import { selectProviderCatalog, withGlobalModelPlatform } from "./provider-catalog"

const catalog = (id: string): NormalizedProviderListResponse => ({
  all: new Map([[id, { id, name: id, source: "api", env: [], options: {}, models: {} }]]),
  connected: [id],
  default: { [id]: `${id}-model` },
})

test("selects the ready catalog for an explicit directory", () => {
  const directory = catalog("directory")

  expect(
    selectProviderCatalog({
      explicit: true,
      directory: "/repo",
      catalog: { ready: true, providers: directory },
    }),
  ).toBe(directory)
})

test("returns an empty catalog while an explicit directory is unresolved", () => {
  expect(selectProviderCatalog({ explicit: true })).toEqual({ all: new Map(), connected: [], default: {} })
  expect(
    selectProviderCatalog({
      explicit: true,
      directory: "/repo",
      catalog: { ready: false, providers: catalog("directory") },
    }),
  ).toEqual({ all: new Map(), connected: [], default: {} })
})

test("uses the route catalog when it is ready", () => {
  const directory = catalog("directory")

  expect(
    selectProviderCatalog({
      explicit: false,
      directory: "/repo",
      catalog: { ready: true, providers: directory },
      global: catalog("global"),
    }),
  ).toBe(directory)
})

test("falls back to the global catalog for route consumers", () => {
  const global = catalog("global")

  expect(selectProviderCatalog({ explicit: false, global })).toBe(global)
  expect(
    selectProviderCatalog({
      explicit: false,
      directory: "/repo",
      catalog: { ready: false, providers: catalog("directory") },
      global,
    }),
  ).toBe(global)
})

test("uses the global model platform provider over a stale directory copy", () => {
  const current = modelPlatformCatalog(["model-a", "model-b"])
  const global = modelPlatformCatalog(["model-a", "model-b", "model-c"])
  const result = withGlobalModelPlatform(current, global)

  expect(Object.keys(result.all.get("opencode-model-platform")?.models ?? {})).toEqual([
    "model-a",
    "model-b",
    "model-c",
  ])
  expect(result.connected).toEqual(["opencode-model-platform"])
})

test("keeps global model platform connected when directory catalog has other providers", () => {
  const result = withGlobalModelPlatform(catalog("directory"), modelPlatformCatalog(["model-a", "model-b", "model-c"]))

  expect(Object.keys(result.all.get("opencode-model-platform")?.models ?? {})).toEqual([
    "model-a",
    "model-b",
    "model-c",
  ])
  expect(result.connected).toEqual(["directory", "opencode-model-platform"])
})

function modelPlatformCatalog(models: string[]): NormalizedProviderListResponse {
  return {
    all: new Map([
      [
        "opencode-model-platform",
        {
          id: "opencode-model-platform",
          name: "模型平台",
          source: "api",
          env: [],
          options: {},
          models: Object.fromEntries(
            models.map((id) => [
              id,
              {
                id,
                name: id,
                providerID: "opencode-model-platform",
                api: {
                  id,
                  url: "http://localhost:9999/v1",
                  npm: "@ai-sdk/openai-compatible",
                },
                status: "active",
                headers: {},
                options: {},
                cost: { input: 0, output: 0, cache: { read: 0, write: 0 } },
                limit: { context: 200_000, output: 8_192 },
                capabilities: {
                  temperature: true,
                  reasoning: true,
                  attachment: false,
                  toolcall: true,
                  input: { text: true, audio: false, image: false, video: false, pdf: false },
                  output: { text: true, audio: false, image: false, video: false, pdf: false },
                  interleaved: false,
                },
                release_date: "2026-01-01",
              },
            ]),
          ),
        },
      ],
    ]),
    connected: ["opencode-model-platform"],
    default: { "opencode-model-platform": models[0] ?? "" },
  }
}
