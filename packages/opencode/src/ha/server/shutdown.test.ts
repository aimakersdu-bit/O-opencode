import { describe, test, expect, beforeEach, afterEach } from "bun:test"
import { GracefulShutdown } from "./shutdown"
import type { BusTransport } from "../bus/transport"
import type { InflightTracker } from "./middleware/inflight"

function createMockTransport(opts?: { unsubscribeDelay?: number; unsubscribeFails?: boolean }): BusTransport.Transport {
  return {
    publish: async () => {},
    subscribe: () => {},
    unsubscribe: () => {
      if (opts?.unsubscribeFails) return Promise.reject(new Error("disconnect failed"))
      if (opts?.unsubscribeDelay) return new Promise((resolve) => setTimeout(resolve, opts.unsubscribeDelay))
      return Promise.resolve()
    },
    isConnected: () => true,
  }
}

function createMockTracker(opts?: { drainDelay?: number }): InflightTracker.Tracker {
  let draining = false
  return {
    increment: () => !draining,
    decrement: () => {},
    count: () => 0,
    drain: () => {
      draining = true
      if (opts?.drainDelay) return new Promise((resolve) => setTimeout(resolve, opts.drainDelay))
      return Promise.resolve()
    },
    isDraining: () => draining,
  }
}

describe("GracefulShutdown", () => {
  const originalExit = process.exit
  const originalOn = process.on
  let exitCode: number | undefined
  let registeredHandlers: Array<{ event: string; handler: () => void }>

  beforeEach(() => {
    exitCode = undefined
    registeredHandlers = []
    process.exit = ((code?: number) => {
      exitCode = code ?? 0
    }) as never
    process.on = ((event: string, handler: () => void) => {
      if (event === "SIGTERM" || event === "SIGINT") {
        registeredHandlers.push({ event, handler })
        return process
      }
      return originalOn.call(process, event, handler)
    }) as typeof process.on
  })

  afterEach(() => {
    process.exit = originalExit
    process.on = originalOn
    // Remove any handlers that leaked onto the real process
    for (const { event, handler } of registeredHandlers) {
      process.removeListener(event, handler)
    }
  })

  test("installs SIGTERM and SIGINT handlers", () => {
    const tracker = createMockTracker()
    const transport = createMockTransport()
    GracefulShutdown.install({ graceSeconds: 0, timeoutSeconds: 1 }, { inflight: tracker, transport })
    expect(registeredHandlers.some((h) => h.event === "SIGTERM")).toBe(true)
    expect(registeredHandlers.some((h) => h.event === "SIGINT")).toBe(true)
  })

  test("graceful shutdown exits 0 on success with zero grace period", async () => {
    const tracker = createMockTracker()
    const transport = createMockTransport()
    GracefulShutdown.install({ graceSeconds: 0, timeoutSeconds: 1 }, { inflight: tracker, transport })

    const sigterm = registeredHandlers.find((h) => h.event === "SIGTERM")!
    sigterm.handler()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(exitCode).toBe(0)
  })

  test("second signal causes immediate exit 1", async () => {
    const tracker = createMockTracker({ drainDelay: 5000 })
    const transport = createMockTransport()
    GracefulShutdown.install({ graceSeconds: 0, timeoutSeconds: 10 }, { inflight: tracker, transport })

    const sigterm = registeredHandlers.find((h) => h.event === "SIGTERM")!
    const sigint = registeredHandlers.find((h) => h.event === "SIGINT")!
    sigterm.handler()
    // Give time for grace period (0s) to pass and drain to start
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(exitCode).toBeUndefined() // Still waiting for drain

    // Second signal
    sigint.handler()
    expect(exitCode).toBe(1)
  })

  test("exits 1 when transport disconnect fails", async () => {
    const tracker = createMockTracker()
    const transport = createMockTransport({ unsubscribeFails: true })
    GracefulShutdown.install({ graceSeconds: 0, timeoutSeconds: 1 }, { inflight: tracker, transport })

    const sigterm = registeredHandlers.find((h) => h.event === "SIGTERM")!
    sigterm.handler()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(exitCode).toBe(1)
  })

  test("exits 1 when transport disconnect exceeds 5 seconds", async () => {
    const tracker = createMockTracker()
    const transport = createMockTransport({ unsubscribeDelay: 6000 })
    GracefulShutdown.install({ graceSeconds: 0, timeoutSeconds: 1 }, { inflight: tracker, transport })

    const sigterm = registeredHandlers.find((h) => h.event === "SIGTERM")!
    sigterm.handler()
    await new Promise((resolve) => setTimeout(resolve, 5100))
    expect(exitCode).toBe(1)
  }, 10000)

  test("marks tracker as draining after grace period", async () => {
    const tracker = createMockTracker()
    const transport = createMockTransport()
    GracefulShutdown.install({ graceSeconds: 0, timeoutSeconds: 1 }, { inflight: tracker, transport })

    expect(tracker.isDraining()).toBe(false)
    const sigint = registeredHandlers.find((h) => h.event === "SIGINT")!
    sigint.handler()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(tracker.isDraining()).toBe(true)
  })
})
