// Static UI assets the browser fetches without app-managed credentials, e.g.
// the manifest link in <head>. These bypass auth so the page can install/render
// the manifest icons even when a server password is configured.
export const PUBLIC_UI_PATHS = new Set<string>([
  "/site.webmanifest",
  "/web-app-manifest-192x192.png",
  "/web-app-manifest-512x512.png",
])

export function isPublicUIPath(method: string, pathname: string) {
  return method === "GET" && PUBLIC_UI_PATHS.has(pathname)
}

// Endpoints that bypass authentication validation
export const BYPASS_AUTH_PATHS = [
  "/prompt_async",
  "/pty",
  "/auth",
  "/api/auth",
] as const

export function isBypassedAuthPath(url?: URL, _method?: string) {
  if (!url) return false
  const path = url.pathname
  return BYPASS_AUTH_PATHS.some((item) => path.includes(item) || path.startsWith(item))
}
