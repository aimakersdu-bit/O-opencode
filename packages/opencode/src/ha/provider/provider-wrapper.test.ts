import { describe, expect, test, beforeEach } from "bun:test"
import { HaProviderWrapper } from "./provider-wrapper"
import { CircuitBreaker } from "../circuit-breaker/circuit-breaker"
import type { LanguageModelV3 } from "@ai-sdk/provider"

function makeModel(overrides?: {
  doGenerate?: () => PromiseLike<any>
  doStream?: () => PromiseLike<any>
}): LanguageModelV3 {
  return {
    specificationVersion: "v3",
    provider: "test-provider",
    modelId: "test-model",
    supportedUrls: {},
    doGenerate: overrides?.doGenerate ?? (() => Promise.resolve({ text: "hello" })),
    doStream: overrides?.doStream ?? (() => Promise.resolve({ stream: "data" })),
  } as unknown as LanguageModelV3
}

describe("HaProviderWrapper", () => {
  beforeEach(() => {
    // Reset state by re-initializing with disabled
    HaProviderWrapper.init({
      bus: { transport: "memory" },
      lock: { backend: "memory", ttlMs: 30000 },
      storage: { adapter: "file" },
      circuitBreaker: { enabled: false, threshold: 5, windowMs: 60000, recoveryMs: 30000 },
      rateLimit: { enabled: false, rpm: 60 },
      shutdown: { graceSeconds: 30, timeoutSeconds: 60 },
      metrics: { enabled: false },
      region: "default",
    })
  })

  test("returns model unchanged when disabled", () => {
    const model = makeModel()
    const wrapped = HaProviderWrapper.wrap("test-provider", model)
    expect(wrapped).toBe(model)
  })

  test("wraps doGenerate with circuit breaker when enabled", async () => {
    HaProviderWrapper.init({
      bus: { transport: "memory" },
      lock: { backend: "memory", ttlMs: 30000 },
      storage: { adapter: "file" },
      circuitBreaker: { enabled: true, threshold: 3, windowMs: 60000, recoveryMs: 30000 },
      rateLimit: { enabled: false, rpm: 60 },
      shutdown: { graceSeconds: 30, timeoutSeconds: 60 },
      metrics: { enabled: false },
      region: "default",
    })

    const model = makeModel({
      doGenerate: () => Promise.resolve({ text: "generated" }),
    })
    const wrapped = HaProviderWrapper.wrap("provider-a", model)
    const result = await wrapped.doGenerate({} as any)
    expect((result as any).text).toBe("generated")
  })

  test("wraps doStream with circuit breaker when enabled", async () => {
    HaProviderWrapper.init({
      bus: { transport: "memory" },
      lock: { backend: "memory", ttlMs: 30000 },
      storage: { adapter: "file" },
      circuitBreaker: { enabled: true, threshold: 3, windowMs: 60000, recoveryMs: 30000 },
      rateLimit: { enabled: false, rpm: 60 },
      shutdown: { graceSeconds: 30, timeoutSeconds: 60 },
      metrics: { enabled: false },
      region: "default",
    })

    const model = makeModel({
      doStream: () => Promise.resolve({ stream: "streamed" }),
    })
    const wrapped = HaProviderWrapper.wrap("provider-b", model)
    const result = await wrapped.doStream({} as any)
    expect((result as any).stream).toBe("streamed")
  })

  test("rejects when circuit breaker is open", async () => {
    HaProviderWrapper.init({
      bus: { transport: "memory" },
      lock: { backend: "memory", ttlMs: 30000 },
      storage: { adapter: "file" },
      circuitBreaker: { enabled: true, threshold: 2, windowMs: 60000, recoveryMs: 30000 },
      rateLimit: { enabled: false, rpm: 60 },
      shutdown: { graceSeconds: 30, timeoutSeconds: 60 },
      metrics: { enabled: false },
      region: "default",
    })

    const model = makeModel({
      doGenerate: () => Promise.reject(new Error("provider down")),
    })
    const wrapped = HaProviderWrapper.wrap("provider-c", model)

    // Trip the circuit breaker (threshold = 2)
    await Promise.resolve(wrapped.doGenerate({} as any)).catch(() => {})
    await Promise.resolve(wrapped.doGenerate({} as any)).catch(() => {})

    // Next call should be rejected by circuit breaker
    const err = await Promise.resolve(wrapped.doGenerate({} as any)).catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toContain("Circuit breaker open")
  })

  test("uses same breaker for same provider ID", async () => {
    HaProviderWrapper.init({
      bus: { transport: "memory" },
      lock: { backend: "memory", ttlMs: 30000 },
      storage: { adapter: "file" },
      circuitBreaker: { enabled: true, threshold: 3, windowMs: 60000, recoveryMs: 30000 },
      rateLimit: { enabled: false, rpm: 60 },
      shutdown: { graceSeconds: 30, timeoutSeconds: 60 },
      metrics: { enabled: false },
      region: "default",
    })

    const model1 = makeModel()
    const model2 = makeModel()
    HaProviderWrapper.wrap("same-provider", model1)
    HaProviderWrapper.wrap("same-provider", model2)

    const breaker = CircuitBreaker.get("same-provider")
    expect(breaker).toBeDefined()
    expect(breaker!.state()).toBe("closed")
  })

  test("different providers have independent breakers", async () => {
    HaProviderWrapper.init({
      bus: { transport: "memory" },
      lock: { backend: "memory", ttlMs: 30000 },
      storage: { adapter: "file" },
      circuitBreaker: { enabled: true, threshold: 2, windowMs: 60000, recoveryMs: 30000 },
      rateLimit: { enabled: false, rpm: 60 },
      shutdown: { graceSeconds: 30, timeoutSeconds: 60 },
      metrics: { enabled: false },
      region: "default",
    })

    const failingModel = makeModel({
      doGenerate: () => Promise.reject(new Error("fail")),
    })
    const successModel = makeModel({
      doGenerate: () => Promise.resolve({ text: "ok" }),
    })

    const wrappedFailing = HaProviderWrapper.wrap("failing-provider", failingModel)
    const wrappedSuccess = HaProviderWrapper.wrap("success-provider", successModel)

    // Trip the failing provider's breaker
    await Promise.resolve(wrappedFailing.doGenerate({} as any)).catch(() => {})
    await Promise.resolve(wrappedFailing.doGenerate({} as any)).catch(() => {})

    // Failing provider should be open
    const breakerFailing = CircuitBreaker.get("failing-provider")
    expect(breakerFailing!.state()).toBe("open")

    // Success provider should still work
    const result = await wrappedSuccess.doGenerate({} as any)
    expect((result as any).text).toBe("ok")
    const breakerSuccess = CircuitBreaker.get("success-provider")
    expect(breakerSuccess!.state()).toBe("closed")
  })
})
