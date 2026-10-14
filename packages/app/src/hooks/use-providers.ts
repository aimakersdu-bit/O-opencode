import { useServerSync } from "@/context/server-sync"
import { usePlatform } from "@/context/platform"
import { decode64 } from "@/utils/base64"
import { useParams } from "@solidjs/router"
import { Iterable, pipe } from "effect"
import type { Accessor } from "solid-js"
import { selectProviderCatalog, withGlobalModelPlatform } from "./provider-catalog"
import type { NormalizedProviderListResponse } from "@opencode-ai/session-ui/context"
import type { Provider } from "@opencode-ai/sdk/v2"

export const popularProviders = [
  "opencode-model-platform",
  "opencode",
  "opencode-go",
  "anthropic",
  "github-copilot",
  "openai",
  "google",
  "openrouter",
  "vercel",
]
const popularProviderSet = new Set(popularProviders)

export function useProviders(directory?: Accessor<string | undefined>) {
  const serverSync = useServerSync()
  const platform = usePlatform()
  const params = useParams()
  const dir = () => (directory ? directory() : decode64(params.dir))
  const providers = () => {
    const value = dir()
    const projectStore = value ? serverSync().child(value)[0] : undefined
    if (directory) {
      const selected = selectProviderCatalog({
        explicit: true,
        directory: value,
        catalog: projectStore && { ready: projectStore.provider_ready, providers: projectStore.provider },
      })
      return visibleProviderCatalog(withGlobalModelPlatform(selected, serverSync().data.provider), platform.platform)
    }
    return visibleProviderCatalog(
      withGlobalModelPlatform(
        selectProviderCatalog({
          explicit: false,
          directory: value,
          catalog: projectStore && { ready: projectStore.provider_ready, providers: projectStore.provider },
          global: serverSync().data.provider,
        }),
        serverSync().data.provider,
      ),
      platform.platform,
    )
  }

  return {
    all: () => providers().all,
    default: () => providers().default,
    popular: () =>
      pipe(
        providers().all,
        Iterable.map(([, p]) => p),
        Iterable.filter((p) => popularProviderSet.has(p.id)),
        (v) => Array.from(v),
      ),
    connected: () => {
      const connected = new Set(providers().connected)
      return pipe(
        providers().all,
        Iterable.map(([, p]) => p),
        Iterable.filter((p) => connected.has(p.id)),
        (v) => Array.from(v),
      )
    },
    paid: () => {
      const connected = new Set(providers().connected)
      const paid = [
        ...Iterable.filter(
          providers().all,
          ([id]) =>
            connected.has(id) &&
            (id !== "opencode" || Object.values(providers().all.get(id)?.models ?? {}).some((m) => m.cost?.input)),
        ),
      ]
      return paid
    },
  }
}

function visibleProviderCatalog(
  catalog: NormalizedProviderListResponse,
  platform: string,
): NormalizedProviderListResponse {
  if (platform !== "desktop") return catalog
  const provider = catalog.all.get("opencode-model-platform")
  if (!provider) return { all: new Map<string, Provider>(), connected: [], default: {} }
  return {
    all: new Map([[provider.id, provider]]),
    connected: catalog.connected.includes(provider.id) ? [provider.id] : [],
    default: catalog.default[provider.id] ? { [provider.id]: catalog.default[provider.id] } : {},
  } satisfies NormalizedProviderListResponse
}
