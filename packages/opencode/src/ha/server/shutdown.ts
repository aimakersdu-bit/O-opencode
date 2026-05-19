import type { BusTransport } from "../bus/transport"
import { BusBridge } from "../bus/bridge"
import type { InflightTracker } from "./middleware/inflight"

export namespace GracefulShutdown {
  export interface Options {
    graceSeconds: number
    timeoutSeconds: number
  }

  export function install(
    opts: Options,
    deps: { inflight: InflightTracker.Tracker; transport: BusTransport.Transport },
  ): void {
    let shutdownInProgress = false

    const onSignal = () => {
      if (shutdownInProgress) {
        process.exit(1)
      }
      shutdownInProgress = true
      shutdown(opts, deps)
    }

    process.on("SIGTERM", onSignal)
    process.on("SIGINT", onSignal)
  }

  async function shutdown(
    opts: Options,
    deps: { inflight: InflightTracker.Tracker; transport: BusTransport.Transport },
  ): Promise<void> {
    // Grace period: allow load balancer to deregister
    await sleep(opts.graceSeconds * 1000)

    // Reject new requests via inflight tracker drain
    const drainPromise = deps.inflight.drain()

    // Wait for inflight to complete or timeout
    await Promise.race([drainPromise, sleep(opts.timeoutSeconds * 1000)])

    // Stop bus bridge before disconnecting transport
    await BusBridge.stop()

    // Disconnect transport with 5 second timeout
    const disconnectResult = await Promise.race([
      deps.transport.unsubscribe().then(() => "ok" as const),
      sleep(5000).then(() => "timeout" as const),
    ]).catch(() => "error" as const)

    if (disconnectResult === "ok") {
      process.exit(0)
      return
    }
    process.exit(1)
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}
