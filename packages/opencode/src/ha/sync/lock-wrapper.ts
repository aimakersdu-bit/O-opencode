import type { LockBackend } from "../lock/backend"
import { LockFactory } from "../lock/factory"
import { HaConfig } from "../config"

export namespace HaSyncLock {
  let backend: LockBackend.Backend | null = null

  /** Initialize the sync lock backend from HA config. Call once at startup. */
  export async function init(): Promise<void> {
    const config = HaConfig.load()
    backend = await LockFactory.create(config)
  }

  /**
   * Wraps an async function with a distributed write lock on the given aggregate ID.
   * When no backend is initialized (single-node mode), executes fn directly.
   */
  export async function withLock<T>(aggregateID: string, fn: () => T | Promise<T>): Promise<T> {
    if (!backend) return fn()
    const handle = await backend.acquireWrite(aggregateID)
    try {
      return await fn()
    } finally {
      await handle.release()
    }
  }

  export function withLockEffect<A, E, R>(aggregateID: string, effect: import("effect").Effect.Effect<A, E, R>): import("effect").Effect.Effect<A, E, R> {
    const { Effect } = require("effect")
    if (!backend) return effect
    return Effect.acquireUseRelease(
      Effect.promise(() => backend!.acquireWrite(aggregateID)),
      () => effect,
      (handle: any) => Effect.promise(() => handle.release())
    )
  }
}
