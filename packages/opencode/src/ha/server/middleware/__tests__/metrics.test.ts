import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test"
import { Metrics } from "../metrics"

function makeRequest(path = "/api/test", method = "GET"): Request {
  return new Request(`http://localhost${path}`, { method })
}

function makeResponse(status = 200): Response {
  return new Response("ok", { status })
}

describe("Metrics", () => {
  describe("noop", () => {
    test("record does nothing", () => {
      const metrics = Metrics.noop()
      metrics.record(makeRequest(), makeResponse(), 42)
      // Should not throw
    })

    test("flush resolves immediately", async () => {
      const metrics = Metrics.noop()
      await metrics.flush()
    })
  })

  describe("create", () => {
    let fetchMock: ReturnType<typeof mock>

    beforeEach(() => {
      fetchMock = mock(() => Promise.resolve(new Response("ok", { status: 200 })))
      globalThis.fetch = fetchMock as unknown as typeof fetch
    })

    afterEach(() => {
      // Restore fetch
      delete (globalThis as any).__fetchMock
    })

    test("records data points and flushes to endpoint", async () => {
      const metrics = Metrics.create({ otelEndpoint: "http://otel:4318/v1/metrics" })
      metrics.record(makeRequest("/api/users", "POST"), makeResponse(201), 15)
      metrics.record(makeRequest("/api/health"), makeResponse(200), 2)

      await metrics.flush()
      metrics.dispose()

      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [url, opts] = fetchMock.mock.calls[0] as [string, RequestInit]
      expect(url).toBe("http://otel:4318/v1/metrics")
      expect(opts.method).toBe("POST")
      expect(opts.headers).toEqual({ "Content-Type": "application/json" })

      const body = JSON.parse(opts.body as string)
      const metrics_data = body.resourceMetrics[0].scopeMetrics[0].metrics
      expect(metrics_data).toHaveLength(2)
      expect(metrics_data[0].dataPoints[0].attributes["http.method"]).toBe("POST")
      expect(metrics_data[0].dataPoints[0].attributes["http.route"]).toBe("/api/users")
      expect(metrics_data[0].dataPoints[0].attributes["http.status_code"]).toBe(201)
      expect(metrics_data[0].dataPoints[0].value).toBe(15)
      expect(metrics_data[1].dataPoints[0].attributes["http.method"]).toBe("GET")
      expect(metrics_data[1].dataPoints[0].attributes["http.route"]).toBe("/api/health")
    })

    test("flush with empty buffer does nothing", async () => {
      const metrics = Metrics.create({ otelEndpoint: "http://otel:4318/v1/metrics" })
      await metrics.flush()
      metrics.dispose()
      expect(fetchMock).not.toHaveBeenCalled()
    })

    test("buffers data when endpoint is unreachable", async () => {
      fetchMock = mock(() => Promise.reject(new Error("ECONNREFUSED")))
      globalThis.fetch = fetchMock as unknown as typeof fetch

      const metrics = Metrics.create({ otelEndpoint: "http://otel:4318/v1/metrics" })
      metrics.record(makeRequest(), makeResponse(), 10)

      await metrics.flush()

      // Data should still be buffered — flush again with working endpoint
      fetchMock = mock(() => Promise.resolve(new Response("ok", { status: 200 })))
      globalThis.fetch = fetchMock as unknown as typeof fetch

      await metrics.flush()
      metrics.dispose()

      expect(fetchMock).toHaveBeenCalledTimes(1)
      const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)
      expect(body.resourceMetrics[0].scopeMetrics[0].metrics).toHaveLength(1)
    })

    test("buffers data when endpoint returns non-200", async () => {
      fetchMock = mock(() => Promise.resolve(new Response("error", { status: 503 })))
      globalThis.fetch = fetchMock as unknown as typeof fetch

      const metrics = Metrics.create({ otelEndpoint: "http://otel:4318/v1/metrics" })
      metrics.record(makeRequest(), makeResponse(), 5)

      await metrics.flush()

      // Data should still be buffered
      fetchMock = mock(() => Promise.resolve(new Response("ok", { status: 200 })))
      globalThis.fetch = fetchMock as unknown as typeof fetch

      await metrics.flush()
      metrics.dispose()

      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    test("evicts oldest entries when buffer exceeds 2048", async () => {
      fetchMock = mock(() => Promise.reject(new Error("ECONNREFUSED")))
      globalThis.fetch = fetchMock as unknown as typeof fetch

      const metrics = Metrics.create({ otelEndpoint: "http://otel:4318/v1/metrics" })

      // Fill buffer beyond max
      for (let i = 0; i < 2100; i++) {
        metrics.record(makeRequest(`/api/${i}`), makeResponse(), i)
      }

      // Now flush with working endpoint
      fetchMock = mock(() => Promise.resolve(new Response("ok", { status: 200 })))
      globalThis.fetch = fetchMock as unknown as typeof fetch

      await metrics.flush()
      metrics.dispose()

      const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)
      const dataPoints = body.resourceMetrics[0].scopeMetrics[0].metrics
      expect(dataPoints).toHaveLength(2048)
      // Oldest entries should have been evicted — first entry should be /api/52
      expect(dataPoints[0].dataPoints[0].attributes["http.route"]).toBe("/api/52")
    })

    test("clears buffer on successful flush", async () => {
      const metrics = Metrics.create({ otelEndpoint: "http://otel:4318/v1/metrics" })
      metrics.record(makeRequest(), makeResponse(), 10)

      await metrics.flush()
      // Second flush should have nothing to send
      await metrics.flush()
      metrics.dispose()

      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    test("dispose clears the interval timer", () => {
      const metrics = Metrics.create({ otelEndpoint: "http://otel:4318/v1/metrics" })
      metrics.dispose()
      // Should not throw or cause issues
    })
  })
})
