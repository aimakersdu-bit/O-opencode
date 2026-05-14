import type { BusTransport } from "./transport"
import { GlobalBus, type GlobalEvent } from "@/bus/global"
import { NodeIdentity } from "@/node/identity"
import { Identifier } from "@/id/id"

export namespace BusBridge {
  const MAX_DEDUP_SIZE = 1000

  let transport: BusTransport.Transport | null = null
  let localListener: ((event: GlobalEvent) => void) | null = null
  const dedup = new Set<string>()
  const dedupOrder: string[] = []

  function addToDedup(eventId: string): boolean {
    if (dedup.has(eventId)) return false
    if (dedupOrder.length >= MAX_DEDUP_SIZE) {
      const oldest = dedupOrder.shift()!
      dedup.delete(oldest)
    }
    dedup.add(eventId)
    dedupOrder.push(eventId)
    return true
  }

  let injecting = false

  export function start(t: BusTransport.Transport): void {
    transport = t

    localListener = (event: GlobalEvent) => {
      if (injecting) return
      if (!transport || !transport.isConnected()) return
      const eventId = event.payload?.id ?? Identifier.create("evt", "ascending")
      addToDedup(eventId)
      transport.publish({
        type: event.payload?.type ?? "unknown",
        properties: event.payload?.properties ?? event.payload,
        eventId,
        nodeId: NodeIdentity.nodeId(),
      })
    }

    GlobalBus.on("event", localListener)

    transport.subscribe((remote) => {
      if (remote.nodeId === NodeIdentity.nodeId()) return
      if (!addToDedup(remote.eventId)) return
      injecting = true
      GlobalBus.emit("event", {
        payload: {
          id: remote.eventId,
          type: remote.type,
          properties: remote.properties,
        },
      })
      injecting = false
    })
  }

  export async function stop(): Promise<void> {
    if (localListener) {
      GlobalBus.off("event", localListener)
      localListener = null
    }
    if (transport) {
      await transport.unsubscribe()
      transport = null
    }
    dedup.clear()
    dedupOrder.length = 0
  }
}
