import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/unstable/http"
import { NodeIdentity } from "../../node/identity"
import { HaServerSetup } from "./setup"

const startTime = Date.now()

/** Effect route layer for /health and /ready endpoints (no auth required). */
export const haHealthRoutes = HttpRouter.use((router) =>
  Effect.sync(() => {
    console.log("[HA] Registering /health and /ready routes")
    router.add("GET", "/health", () =>
      Effect.sync(() =>
        HttpServerResponse.jsonUnsafe({
          status: "ok",
          nodeId: NodeIdentity.nodeId(),
          region: NodeIdentity.nodeRegion(),
          uptime: Math.floor((Date.now() - startTime) / 1000),
        }),
      ),
    )
    router.add("GET", "/ready", () =>
      Effect.sync(() => {
        const ctx = HaServerSetup.current()
        if (!ctx) return HttpServerResponse.jsonUnsafe({ status: "ready" })
        if (!ctx.transport.isConnected())
          return HttpServerResponse.jsonUnsafe(
            { status: "not_ready", reason: "transport disconnected" },
            { status: 503 },
          )
        if (ctx.inflight.isDraining())
          return HttpServerResponse.jsonUnsafe(
            { status: "not_ready", reason: "node is draining" },
            { status: 503 },
          )
        return HttpServerResponse.jsonUnsafe({ status: "ready" })
      }),
    )
  }),
)
