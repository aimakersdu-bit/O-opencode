import { GlobalBus } from "@/bus/global"

export namespace CircuitBreaker {
  export type State = "closed" | "open" | "half-open"

  export interface Options {
    threshold: number
    windowMs: number
    recoveryMs: number
    disabled?: boolean
  }

  export interface Breaker {
    execute<T>(fn: () => Promise<T>): Promise<T>
    state(): State
    reset(): void
  }

  const DEFAULT_OPTIONS: Options = {
    threshold: 5,
    windowMs: 60000,
    recoveryMs: 30000,
  }

  const registry = new Map<string, Breaker>()

  const passthrough: Breaker = {
    execute<T>(fn: () => Promise<T>): Promise<T> {
      return fn()
    },
    state(): State {
      return "closed"
    },
    reset(): void {},
  }

  function emitTransition(providerId: string, previousState: State, newState: State): void {
    GlobalBus.emit("event", {
      payload: {
        type: "circuit-breaker.state-change",
        properties: { providerId, previousState, newState },
      },
    })
  }

  export function create(providerId: string, opts?: Options): Breaker {
    if (opts?.disabled) {
      registry.set(providerId, passthrough)
      return passthrough
    }

    const options = opts ?? DEFAULT_OPTIONS

    let currentState: State = "closed"
    let failures: number[] = []
    let probeInFlight = false
    let recoveryTimer: ReturnType<typeof setTimeout> | null = null

    function transitionTo(newState: State): void {
      const prev = currentState
      currentState = newState
      emitTransition(providerId, prev, newState)
    }

    function pruneWindow(): void {
      const cutoff = Date.now() - options.windowMs
      failures = failures.filter((t) => t > cutoff)
    }

    function startRecoveryTimer(): void {
      if (recoveryTimer) clearTimeout(recoveryTimer)
      recoveryTimer = setTimeout(() => {
        recoveryTimer = null
        transitionTo("half-open")
      }, options.recoveryMs)
    }

    const breaker: Breaker = {
      execute<T>(fn: () => Promise<T>): Promise<T> {
        if (currentState === "open")
          return Promise.reject(new Error(`Circuit breaker open for provider: ${providerId}`))

        if (currentState === "half-open") {
          if (probeInFlight)
            return Promise.reject(new Error(`Circuit breaker open for provider: ${providerId}`))

          probeInFlight = true
          return fn().then(
            (result) => {
              probeInFlight = false
              failures = []
              transitionTo("closed")
              return result
            },
            (err) => {
              probeInFlight = false
              transitionTo("open")
              startRecoveryTimer()
              throw err
            },
          )
        }

        // closed state
        return fn().then(
          (result) => result,
          (err) => {
            failures.push(Date.now())
            pruneWindow()
            if (failures.length >= options.threshold) {
              transitionTo("open")
              startRecoveryTimer()
            }
            throw err
          },
        )
      },

      state(): State {
        return currentState
      },

      reset(): void {
        if (recoveryTimer) {
          clearTimeout(recoveryTimer)
          recoveryTimer = null
        }
        failures = []
        probeInFlight = false
        const prev = currentState
        if (prev !== "closed") {
          currentState = "closed"
          emitTransition(providerId, prev, "closed")
        }
      },
    }

    registry.set(providerId, breaker)
    return breaker
  }

  export function get(providerId: string): Breaker | undefined {
    return registry.get(providerId)
  }
}
