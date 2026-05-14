export namespace Metrics {
  export interface Options {
    otelEndpoint: string
  }

  interface DataPoint {
    method: string
    path: string
    statusCode: number
    latencyMs: number
    timestamp: number
  }

  const MAX_BUFFER_SIZE = 2048
  const FLUSH_INTERVAL_MS = 10_000

  export function create(opts: Options): {
    record(req: Request, res: Response, latencyMs: number): void
    flush(): Promise<void>
    dispose(): void
  } {
    const buffer: DataPoint[] = []
    const timer = setInterval(() => {
      flush()
    }, FLUSH_INTERVAL_MS)

    async function flush(): Promise<void> {
      if (buffer.length === 0) return
      const batch = buffer.splice(0, buffer.length)
      try {
        const response = await fetch(opts.otelEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            resourceMetrics: [
              {
                scopeMetrics: [
                  {
                    metrics: batch.map((dp) => ({
                      name: "http.server.request",
                      dataPoints: [
                        {
                          attributes: {
                            "http.method": dp.method,
                            "http.route": dp.path,
                            "http.status_code": dp.statusCode,
                          },
                          timeUnixNano: dp.timestamp * 1_000_000,
                          value: dp.latencyMs,
                        },
                      ],
                    })),
                  },
                ],
              },
            ],
          }),
        })
        if (!response.ok) {
          // Endpoint returned error — put data back into buffer
          for (const dp of batch) {
            if (buffer.length >= MAX_BUFFER_SIZE) buffer.shift()
            buffer.push(dp)
          }
        }
      } catch {
        // Endpoint unreachable — put data back into buffer
        for (const dp of batch) {
          if (buffer.length >= MAX_BUFFER_SIZE) buffer.shift()
          buffer.push(dp)
        }
      }
    }

    return {
      record(req: Request, res: Response, latencyMs: number): void {
        if (buffer.length >= MAX_BUFFER_SIZE) buffer.shift()
        const url = new URL(req.url)
        buffer.push({
          method: req.method,
          path: url.pathname,
          statusCode: res.status,
          latencyMs,
          timestamp: Date.now(),
        })
      },

      flush,

      dispose(): void {
        clearInterval(timer)
      },
    }
  }

  export function noop(): {
    record(req: Request, res: Response, latencyMs: number): void
    flush(): Promise<void>
    dispose(): void
  } {
    return {
      record() {},
      flush() {
        return Promise.resolve()
      },
      dispose() {},
    }
  }
}
