import { NodeIdentity } from "../../node/identity"
import type { BusTransport } from "../bus/transport"
import type { InflightTracker } from "./middleware/inflight"

const startTime = Date.now()

export namespace HealthEndpoints {
  export interface HealthResponse {
    status: "ok"
    nodeId: string
    region: string
    uptime: number
  }

  export interface ReadyResponse {
    status: "ready" | "not_ready"
    reason?: string
  }

  const TIMEOUT_MS = 500

  const jsonHeaders = { "Content-Type": "application/json" }

  export function healthHandler(_req: Request): Response {
    const deadline = Date.now() + TIMEOUT_MS
    const body: HealthResponse = {
      status: "ok",
      nodeId: NodeIdentity.nodeId(),
      region: NodeIdentity.nodeRegion(),
      uptime: Math.floor((Date.now() - startTime) / 1000),
    }
    if (Date.now() > deadline)
      return new Response(JSON.stringify({ status: "error", reason: "timeout" }), {
        status: 503,
        headers: jsonHeaders,
      })
    return new Response(JSON.stringify(body), { status: 200, headers: jsonHeaders })
  }

  export function readyHandler(
    _req: Request,
    deps: { transport: BusTransport.Transport; inflight: InflightTracker.Tracker },
  ): Response {
    const deadline = Date.now() + TIMEOUT_MS

    if (!deps.transport.isConnected()) {
      const body: ReadyResponse = { status: "not_ready", reason: "transport disconnected" }
      return new Response(JSON.stringify(body), { status: 503, headers: jsonHeaders })
    }

    if (deps.inflight.isDraining()) {
      const body: ReadyResponse = { status: "not_ready", reason: "node is draining" }
      return new Response(JSON.stringify(body), { status: 503, headers: jsonHeaders })
    }

    if (Date.now() > deadline)
      return new Response(JSON.stringify({ status: "not_ready", reason: "timeout" }), {
        status: 503,
        headers: jsonHeaders,
      })

    const body: ReadyResponse = { status: "ready" }
    return new Response(JSON.stringify(body), { status: 200, headers: jsonHeaders })
  }
}
