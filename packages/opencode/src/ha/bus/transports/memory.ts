import type { BusTransport } from "../transport"

export namespace MemoryTransport {
  export function create(): BusTransport.Transport {
    const handlers: Array<(event: BusTransport.Event) => void> = []

    return {
      publish(event) {
        for (const handler of handlers) handler(event)
        return Promise.resolve()
      },
      subscribe(handler) {
        handlers.push(handler)
      },
      unsubscribe() {
        handlers.length = 0
        return Promise.resolve()
      },
      isConnected() {
        return true
      },
    }
  }
}
