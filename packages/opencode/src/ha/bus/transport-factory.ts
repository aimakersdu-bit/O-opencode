import type { HaConfig } from "../config"
import type { BusTransport } from "./transport"
import { MemoryTransport } from "./transports/memory"
import { NodeIdentity } from "../../node/identity"

export namespace TransportFactory {
  export async function create(config: HaConfig.Config): Promise<BusTransport.Transport> {
    if (config.bus.transport === "memory") return MemoryTransport.create()
    if (config.bus.transport === "redis") {
      if (!config.bus.redisUrl) throw new Error("OPENCODE_REDIS_URL is required when OPENCODE_BUS_TRANSPORT=redis")
      const { RedisTransport } = await import("./transports/redis")
      return RedisTransport.create({
        redisUrl: config.bus.redisUrl,
        region: config.region,
        nodeId: NodeIdentity.nodeId(),
      })
    }
    throw new Error(`Unsupported bus transport: "${config.bus.transport}"`)
  }
}
