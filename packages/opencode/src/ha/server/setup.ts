import * as Log from "@opencode-ai/core/util/log"
import { HaConfig } from "../config"
import { TransportFactory } from "../bus/transport-factory"
import { BusBridge } from "../bus/bridge"
import type { BusTransport } from "../bus/transport"
import { HealthEndpoints } from "./health"
import { GracefulShutdown } from "./shutdown"
import { InflightTracker } from "./middleware/inflight"
import { RateLimiter } from "./middleware/rate-limit"
import { CorrelationId } from "./middleware/correlation"
import { HaSyncLock } from "../sync/lock-wrapper"
import { HaProviderWrapper } from "../provider/provider-wrapper"

const log = Log.create({ service: "ha-setup" })

export namespace HaServerSetup {
  export interface HaContext {
    readonly inflight: InflightTracker.Tracker
    readonly transport: BusTransport.Transport
    readonly config: HaConfig.Config
  }

  let context: HaContext | undefined

  /** Returns the current HA context if initialized, undefined otherwise. */
  export function current(): HaContext | undefined {
    return context
  }

  /**
   * Initialize HA server components. Call once at server startup.
   * Installs graceful shutdown signal handlers and prepares middleware.
   */
  export async function init(): Promise<HaContext> {
    if (context) return context
    log.info("HA init starting")
    const config = HaConfig.load()
    log.info("HA config loaded", { transport: config.bus.transport, lock: config.lock.backend, storage: config.storage.adapter, region: config.region })
    const transport = await TransportFactory.create(config)
    log.info("HA transport created", { connected: transport.isConnected() })
    BusBridge.start(transport)
    const inflight = InflightTracker.create()
    await HaSyncLock.init()
    HaProviderWrapper.init(config)

    GracefulShutdown.install(
      { graceSeconds: config.shutdown.graceSeconds, timeoutSeconds: config.shutdown.timeoutSeconds },
      { inflight, transport },
    )

    context = { inflight, transport, config }
    log.info("HA init complete")
    return context
  }

  /**
   * Wraps an existing fetch handler with HA middleware and health routes.
   * Intercepts /health and /ready before reaching the inner handler.
   * Applies correlation-id, rate-limit, and inflight tracking.
   */
  export function wrapFetch(
    innerFetch: (req: Request) => Response | Promise<Response>,
    ctx: HaContext,
  ): (req: Request) => Response | Promise<Response> {
    const rateLimitCheck = ctx.config.rateLimit.enabled
      ? RateLimiter.create({ rpm: ctx.config.rateLimit.rpm })
      : null

    return (req: Request): Response | Promise<Response> => {
      const url = new URL(req.url)

      // Health routes bypass all middleware
      if (url.pathname === "/health") return HealthEndpoints.healthHandler(req)
      if (url.pathname === "/ready")
        return HealthEndpoints.readyHandler(req, { transport: ctx.transport, inflight: ctx.inflight })

      // Correlation ID
      const correlation = CorrelationId.middleware(req)

      // Rate limiting
      if (rateLimitCheck) {
        const limited = rateLimitCheck(req)
        if (limited) return correlation.response(limited)
      }

      // Inflight tracking
      if (!ctx.inflight.increment()) {
        return correlation.response(
          new Response("Service Unavailable", { status: 503 }),
        )
      }

      const respond = (res: Response | Promise<Response>): Response | Promise<Response> => {
        if (res instanceof Promise) {
          return res.then((r) => {
            ctx.inflight.decrement()
            return correlation.response(r)
          }).catch((err) => {
            ctx.inflight.decrement()
            throw err
          })
        }
        ctx.inflight.decrement()
        return correlation.response(res)
      }

      try {
        return respond(innerFetch(req))
      } catch (err) {
        ctx.inflight.decrement()
        throw err
      }
    }
  }
}
