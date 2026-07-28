import { usePlatform } from "@/context/platform"
import { useServerSDK } from "@/context/server-sdk"
import { normalizeProviderList } from "@/context/global-sync/utils"
import { createMemo, createSignal } from "solid-js"

export const modelPlatformProviderID = "opencode-model-platform"

type ModelPlatformModel = {
  id: string
  provider: {
    id: string
  }
}

export function useRefreshedModelPlatformModels<T extends ModelPlatformModel>(baseList: () => T[]) {
  const platform = usePlatform()
  const serverSDK = useServerSDK()
  const [refreshed, setRefreshed] = createSignal<T[] | undefined>()

  const list = createMemo(() => {
    const latest = refreshed()
    if (!latest) return baseList()
    return [...baseList().filter((item) => item.provider.id !== modelPlatformProviderID), ...latest]
  })

  const refresh = async () => {
    if (platform.platform !== "desktop") return
    const providers = normalizeProviderList((await serverSDK().client.provider.list()).data!)
    const provider = providers.all.get(modelPlatformProviderID)
    setRefreshed(provider ? Object.values(provider.models).map((item) => ({ ...item, provider }) as unknown as T) : undefined)
  }

  return {
    list,
    refresh,
  }
}
