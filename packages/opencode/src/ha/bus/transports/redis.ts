import * as Log from "@opencode-ai/core/util/log"
import type { BusTransport } from "../transport"

const log = Log.create({ service: "redis-transport" })

export namespace RedisTransport {
  export async function create(config: {
    redisUrl: string
    region: string
    nodeId: string
  }): Promise<BusTransport.Transport> {
    if (!config.redisUrl) throw new Error("OPENCODE_REDIS_URL is required for Redis transport")

    const Redis = (await import("ioredis")).default
    const channel = `opencode:bus:${config.region}`
    const seenIds = new Set<string>()
    const seenOrder: string[] = []
    let handler: ((event: BusTransport.Event) => void) | undefined
    let connected = false

    const pub = new Redis(config.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    })

    const sub = new Redis(config.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    })

    function updateConnected() {
      connected = pub.status === "ready" && sub.status === "ready"
    }

    function trackSeen(eventId: string): boolean {
      if (seenIds.has(eventId)) return true
      seenIds.add(eventId)
      seenOrder.push(eventId)
      if (seenOrder.length > 1000) {
        const evicted = seenOrder.shift()!
        seenIds.delete(evicted)
      }
      return false
    }

    sub.on("message", (_ch: string, message: string) => {
      if (!handler) return
      const event = JSON.parse(message) as BusTransport.Event
      if (event.nodeId === config.nodeId) return
      if (trackSeen(event.eventId)) return
      handler(event)
    })

    for (const conn of [pub, sub]) {
      conn.on("ready", () => {
        updateConnected()
      })
      conn.on("close", () => {
        updateConnected()
      })
      conn.on("end", () => {
        updateConnected()
      })
      conn.on("error", () => {
        updateConnected()
      })
    }

    sub.on("ready", () => {
      sub.subscribe(channel).catch((err) => {
        log.warn(`Failed to re-subscribe to ${channel}: ${err}`)
      })
    })

    await connectWithRetry(pub, "publisher", config.redisUrl)
    await connectWithRetry(sub, "subscriber", config.redisUrl)
    await sub.subscribe(channel)
    updateConnected()

    return {
      async publish(event) {
        if (!connected) return
        trackSeen(event.eventId)
        await pub.publish(channel, JSON.stringify(event))
      },
      subscribe(h) {
        handler = h
      },
      async unsubscribe() {
        await sub.unsubscribe(channel)
        handler = undefined
        pub.disconnect()
        sub.disconnect()
        connected = false
      },
      isConnected() {
        return connected
      },
    }
  }

  async function connectWithRetry(
    client: InstanceType<typeof import("ioredis").default>,
    label: string,
    _url: string,
  ): Promise<void> {
    const maxAttempts = 10
    let delay = 500
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await client.connect()
        return
      } catch (err) {
        log.warn(`Redis ${label} connection attempt ${attempt}/${maxAttempts} failed: ${err}`)
        if (attempt === maxAttempts) throw new Error(`Redis ${label} failed to connect after ${maxAttempts} attempts`)
        await new Promise((resolve) => setTimeout(resolve, delay))
        delay = Math.min(delay * 2, 30000)
      }
    }
  }
}
