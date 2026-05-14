import { describe, test, expect, beforeEach, afterEach } from "bun:test"
import { HaServerSetup } from "./setup"

describe("HaServerSetup", () => {
  describe("wrapFetch", () => {
    const mockTransport = {
      publish: async () => {},
      subscribe: () => {},
      unsubscribe: async () => {},
      isConnected: () => true,
    }

    const mockConfig = {
      bus: { transport: "memory" as const },
      lock: { backend: "memory" as const, ttlMs: 30000 },
      storage: { adapter: "file" as const },
      circuitBreaker: { enabled: false, threshold: 5, windowMs: 60000, recoveryMs: 30000 },
      rateLimit: { enabled: false, rpm: 60 },
      shutdown: { graceSeconds: 30, timeoutSeconds: 60 },
      metrics: { enabled: false },
      region: "default",
    }

    test("intercepts /health and returns 200", async () => {
      const { InflightTracker } = await import("./middleware/inflight")
      const inflight = InflightTracker.create()
      const ctx: HaServerSetup.HaContext = { inflight, transport: mockTransport, config: mockConfig }

      const inner = () => new Response("inner")
      const wrapped = HaServerSetup.wrapFetch(inner, ctx)

      const res = await wrapped(new Request("http://localhost/health"))
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.status).toBe("ok")
      expect(body.nodeId).toBeDefined()
      expect(body.region).toBeDefined()
    })

    test("intercepts /ready and returns 200 when transport connected", async () => {
      const { InflightTracker } = await import("./middleware/inflight")
      const inflight = InflightTracker.create()
      const ctx: HaServerSetup.HaContext = { inflight, transport: mockTransport, config: mockConfig }

      const inner = () => new Response("inner")
      const wrapped = HaServerSetup.wrapFetch(inner, ctx)

      const res = await wrapped(new Request("http://localhost/ready"))
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.status).toBe("ready")
    })

    test("returns 503 on /ready when transport disconnected", async () => {
      const { InflightTracker } = await import("./middleware/inflight")
      const inflight = InflightTracker.create()
      const disconnectedTransport = { ...mockTransport, isConnected: () => false }
      const ctx: HaServerSetup.HaContext = { inflight, transport: disconnectedTransport, config: mockConfig }

      const inner = () => new Response("inner")
      const wrapped = HaServerSetup.wrapFetch(inner, ctx)

      const res = await wrapped(new Request("http://localhost/ready"))
      expect(res.status).toBe(503)
    })

    test("passes through to inner handler for non-health routes", async () => {
      const { InflightTracker } = await import("./middleware/inflight")
      const inflight = InflightTracker.create()
      const ctx: HaServerSetup.HaContext = { inflight, transport: mockTransport, config: mockConfig }

      const inner = () => new Response("hello", { status: 200 })
      const wrapped = HaServerSetup.wrapFetch(inner, ctx)

      const res = await wrapped(new Request("http://localhost/api/test"))
      expect(res.status).toBe(200)
      expect(await res.text()).toBe("hello")
    })

    test("adds X-Correlation-ID header to responses", async () => {
      const { InflightTracker } = await import("./middleware/inflight")
      const inflight = InflightTracker.create()
      const ctx: HaServerSetup.HaContext = { inflight, transport: mockTransport, config: mockConfig }

      const inner = () => new Response("ok")
      const wrapped = HaServerSetup.wrapFetch(inner, ctx)

      const res = await wrapped(new Request("http://localhost/api/test"))
      expect(res.headers.get("X-Correlation-ID")).toBeDefined()
    })

    test("propagates existing X-Correlation-ID header", async () => {
      const { InflightTracker } = await import("./middleware/inflight")
      const inflight = InflightTracker.create()
      const ctx: HaServerSetup.HaContext = { inflight, transport: mockTransport, config: mockConfig }

      const inner = () => new Response("ok")
      const wrapped = HaServerSetup.wrapFetch(inner, ctx)

      const req = new Request("http://localhost/api/test", {
        headers: { "X-Correlation-ID": "test-id-123" },
      })
      const res = await wrapped(req)
      expect(res.headers.get("X-Correlation-ID")).toBe("test-id-123")
    })

    test("returns 503 when inflight tracker is draining", async () => {
      const { InflightTracker } = await import("./middleware/inflight")
      const inflight = InflightTracker.create()
      inflight.drain() // start draining
      const ctx: HaServerSetup.HaContext = { inflight, transport: mockTransport, config: mockConfig }

      const inner = () => new Response("ok")
      const wrapped = HaServerSetup.wrapFetch(inner, ctx)

      const res = await wrapped(new Request("http://localhost/api/test"))
      expect(res.status).toBe(503)
    })

    test("rate limits when enabled", async () => {
      const { InflightTracker } = await import("./middleware/inflight")
      const inflight = InflightTracker.create()
      const rateLimitConfig = { ...mockConfig, rateLimit: { enabled: true, rpm: 2 } }
      const ctx: HaServerSetup.HaContext = { inflight, transport: mockTransport, config: rateLimitConfig }

      const inner = () => new Response("ok")
      const wrapped = HaServerSetup.wrapFetch(inner, ctx)

      const makeReq = () => new Request("http://localhost/api/test", {
        headers: { "x-forwarded-for": "1.2.3.4" },
      })

      // First 2 requests should pass
      const res1 = await wrapped(makeReq())
      expect(res1.status).toBe(200)
      const res2 = await wrapped(makeReq())
      expect(res2.status).toBe(200)

      // Third request should be rate limited
      const res3 = await wrapped(makeReq())
      expect(res3.status).toBe(429)
      expect(res3.headers.get("Retry-After")).toBeDefined()
    })

    test("tracks inflight count correctly", async () => {
      const { InflightTracker } = await import("./middleware/inflight")
      const inflight = InflightTracker.create()
      const ctx: HaServerSetup.HaContext = { inflight, transport: mockTransport, config: mockConfig }

      const inner = () => new Response("ok")
      const wrapped = HaServerSetup.wrapFetch(inner, ctx)

      expect(inflight.count()).toBe(0)
      await wrapped(new Request("http://localhost/api/test"))
      expect(inflight.count()).toBe(0) // decremented after response
    })
  })
})
