import { createOpencodeClient } from "@opencode-ai/sdk/v2/client"
import type { ServerConnection } from "@/context/server"

export function createSdkForServer({
  server,
  ...config
}: Omit<NonNullable<Parameters<typeof createOpencodeClient>[0]>, "baseUrl"> & {
  server: ServerConnection.HttpBase
}) {
  const headers = {
    ...(config.headers instanceof Headers ? Object.fromEntries(config.headers.entries()) : config.headers),
  }
  const auth = (() => {
    if (!server.password) return
    if ("Authorization" in headers || "authorization" in headers) return
    return {
      Authorization: `Basic ${btoa(`${server.username ?? "opencode"}:${server.password}`)}`,
    }
  })()

  return createOpencodeClient({
    ...config,
    headers: {
      ...headers,
      ...auth,
    },
    baseUrl: server.url,
  })
}
