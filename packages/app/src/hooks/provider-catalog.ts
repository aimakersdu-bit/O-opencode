import type { NormalizedProviderListResponse } from "@opencode-ai/session-ui/context"

const emptyProviderCatalog: NormalizedProviderListResponse = { all: new Map(), connected: [], default: {} }
const modelPlatformProviderID = "opencode-model-platform"

type DirectoryCatalog = {
  ready: boolean
  providers: NormalizedProviderListResponse
}

type ProviderCatalogInput =
  | {
      explicit: true
      directory?: string
      catalog?: DirectoryCatalog
    }
  | {
      explicit: false
      directory?: string
      catalog?: DirectoryCatalog
      global: NormalizedProviderListResponse
    }

export function selectProviderCatalog(input: ProviderCatalogInput) {
  if (input.directory && input.catalog?.ready) return input.catalog.providers
  if (input.explicit) return emptyProviderCatalog
  return input.global
}

export function withGlobalModelPlatform(
  current: ReturnType<typeof selectProviderCatalog>,
  global: ReturnType<typeof selectProviderCatalog>,
) {
  const provider = global.all.get(modelPlatformProviderID)
  if (!provider) return current
  const all = new Map(current.all)
  all.set(modelPlatformProviderID, provider)
  return {
    ...current,
    all,
    connected: global.connected.includes(modelPlatformProviderID)
      ? [...new Set([...current.connected, modelPlatformProviderID])]
      : current.connected,
    default: {
      ...current.default,
      ...(global.default[modelPlatformProviderID]
        ? { [modelPlatformProviderID]: global.default[modelPlatformProviderID] }
        : {}),
    },
  }
}
