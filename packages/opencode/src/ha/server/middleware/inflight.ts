export namespace InflightTracker {
  export interface Tracker {
    increment(): boolean
    decrement(): void
    count(): number
    drain(): Promise<void>
    isDraining(): boolean
  }

  export function create(): Tracker {
    let counter = 0
    let draining = false
    let drainResolve: (() => void) | null = null

    return {
      increment(): boolean {
        if (draining) return false
        counter++
        return true
      },

      decrement(): void {
        counter = Math.max(0, counter - 1)
        if (draining && counter === 0 && drainResolve) {
          drainResolve()
          drainResolve = null
        }
      },

      count(): number {
        return counter
      },

      drain(): Promise<void> {
        draining = true
        if (counter === 0) return Promise.resolve()
        return new Promise<void>((resolve) => {
          drainResolve = resolve
        })
      },

      isDraining(): boolean {
        return draining
      },
    }
  }
}
