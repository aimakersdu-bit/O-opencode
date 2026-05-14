export namespace RateLimiter {
  export interface Options {
    rpm: number
  }

  const WINDOW_MS = 60_000

  function getClientIp(req: Request): string {
    const forwarded = req.headers.get("x-forwarded-for")
    if (forwarded) return forwarded.split(",")[0].trim()
    return "unknown"
  }

  export function create(opts: Options): (req: Request) => Response | null {
    const windows = new Map<string, number[]>()

    return (req: Request): Response | null => {
      const now = Date.now()
      const cutoff = now - WINDOW_MS
      const ip = getClientIp(req)

      const timestamps = windows.get(ip)?.filter((t) => t > cutoff) ?? []

      if (timestamps.length >= opts.rpm) {
        const oldestInWindow = timestamps[0]
        const retryAfter = Math.ceil((oldestInWindow + WINDOW_MS - now) / 1000)
        windows.set(ip, timestamps)
        return new Response("Too Many Requests", {
          status: 429,
          headers: { "Retry-After": String(retryAfter) },
        })
      }

      timestamps.push(now)
      windows.set(ip, timestamps)
      return null
    }
  }
}
