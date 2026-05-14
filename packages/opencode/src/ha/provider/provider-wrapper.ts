import { CircuitBreaker } from "../circuit-breaker/circuit-breaker"
import { HaConfig } from "../config"
import type { LanguageModelV3, LanguageModelV3CallOptions } from "@ai-sdk/provider"

export namespace HaProviderWrapper {
  let enabled = false
  let cbOpts: CircuitBreaker.Options = { threshold: 5, windowMs: 60000, recoveryMs: 30000 }

  export function init(config: HaConfig.Config): void {
    enabled = config.circuitBreaker.enabled
    cbOpts = {
      threshold: config.circuitBreaker.threshold,
      windowMs: config.circuitBreaker.windowMs,
      recoveryMs: config.circuitBreaker.recoveryMs,
    }
  }

  export function wrap(providerId: string, model: LanguageModelV3): LanguageModelV3 {
    if (!enabled) return model

    const breaker = CircuitBreaker.get(providerId) ?? CircuitBreaker.create(providerId, cbOpts)

    return {
      ...model,
      doGenerate(options: LanguageModelV3CallOptions) {
        return breaker.execute(() => model.doGenerate(options) as Promise<Awaited<ReturnType<typeof model.doGenerate>>>)
      },
      doStream(options: LanguageModelV3CallOptions) {
        return breaker.execute(() => model.doStream(options) as Promise<Awaited<ReturnType<typeof model.doStream>>>)
      },
    }
  }
}
