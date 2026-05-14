import { describe, expect, test } from "bun:test"
import { HealthEndpoints } from "./health"
import type { BusTransport } from "../bus/transport"
import type { InflightTracker } from "./middleware/inflight"

function makeDeps(overrides?: {
  connected?: boolean
  draining?: boolean
}): { transport: BusTransport.Transport; inflight: InflightTracker.Tracker } {
  return {
    transport: {
      publish: async () => {},
      subscribe: () => {},
      unsubscribe: async () => {},
      isConnected: () => overrides?.connected ?? true,
    },
    inflight: {
      increment: () => true,
      decrement: () => {},
      count: () => 0,
      drain: () => Promise.resolve(),
      isDraining: () => overrides?.draining ?? false,
    },
  }
}

describe("HealthEndpoints", () => {
  describe("healthHandler", () => {
    test("returns 200 with correct JSON structure", async () => {
      const res = HealthEndpoints.healthHandler(new Request("http://localhost/health"))
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.status).toBe("ok")
      expect(typeof body.nodeId).toBe("string")
      expect(typeof body.region).toBe("string")
      expect(typeof body.uptime).toBe("number")
      expect(body.uptime).toBeGreaterThanOrEqual(0)
    })
  })

  describe("readyHandler", () => {
    test("returns 200 when transport connected and not draining", async () => {
      const res = HealthEndpoints.readyHandler(new Request("http://localhost/ready"), makeDeps())
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.status).toBe("ready")
    })

    test("returns 503 when transport disconnected", async () => {
      const res = HealthEndpoints.readyHandler(
        new Request("http://localhost/ready"),
        makeDeps({ connected: false }),
      )
      expect(res.status).toBe(503)
      const body = await res.json()
      expect(body.status).toBe("not_ready")
      expect(body.reason).toBe("transport disconnected")
    })

    test("returns 503 when node is draining", async () => {
      const res = HealthEndpoints.readyHandler(
        new Request("http://localhost/ready"),
        makeDeps({ draining: true }),
      )
      expect(res.status).toBe(503)
      const body = await res.json()
      expect(body.status).toBe("not_ready")
      expect(body.reason).toBe("node is draining")
    })

    test("returns 503 when both disconnected and draining", async () => {
      const res = HealthEndpoints.readyHandler(
        new Request("http://localhost/ready"),
        makeDeps({ connected: false, draining: true }),
      )
      expect(res.status).toBe(503)
      const body = await res.json()
      expect(body.status).toBe("not_ready")
      // Transport check comes first
      expect(body.reason).toBe("transport disconnected")
    })
  })
})
