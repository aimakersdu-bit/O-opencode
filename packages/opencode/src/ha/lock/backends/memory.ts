import type { LockBackend } from "../backend"

const DEFAULT_TTL_MS = 30000

export namespace MemoryLockBackend {
  interface LockState {
    readers: number
    writer: boolean
    waitingReaders: (() => void)[]
    waitingWriters: (() => void)[]
  }

  const locks = new Map<string, LockState>()

  function getLock(key: string): LockState {
    const existing = locks.get(key)
    if (existing) return existing
    const state: LockState = {
      readers: 0,
      writer: false,
      waitingReaders: [],
      waitingWriters: [],
    }
    locks.set(key, state)
    return state
  }

  function processQueue(key: string) {
    const lock = locks.get(key)
    if (!lock || lock.writer || lock.readers > 0) return

    // Writer priority: wake waiting writers first
    if (lock.waitingWriters.length > 0) {
      const next = lock.waitingWriters.shift()!
      next()
      return
    }

    // Wake all waiting readers
    while (lock.waitingReaders.length > 0) {
      const next = lock.waitingReaders.shift()!
      next()
    }

    // Clean up empty lock state
    if (
      lock.readers === 0 &&
      !lock.writer &&
      lock.waitingReaders.length === 0 &&
      lock.waitingWriters.length === 0
    ) {
      locks.delete(key)
    }
  }

  function createHandle(
    key: string,
    ttlMs: number,
    releaseFn: () => void,
  ): LockBackend.LockHandle {
    let released = false
    let expired = false
    let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
      expired = true
      timer = undefined
      if (!released) {
        released = true
        releaseFn()
        processQueue(key)
      }
    }, ttlMs)

    const release = async () => {
      if (released) return
      released = true
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
      releaseFn()
      processQueue(key)
    }

    return {
      release,
      async renew() {
        if (released || expired) return false
        if (timer !== undefined) clearTimeout(timer)
        timer = setTimeout(() => {
          expired = true
          timer = undefined
          if (!released) {
            released = true
            releaseFn()
            processQueue(key)
          }
        }, ttlMs)
        return true
      },
      [Symbol.dispose]() {
        if (released) return
        released = true
        if (timer !== undefined) {
          clearTimeout(timer)
          timer = undefined
        }
        releaseFn()
        processQueue(key)
      },
    }
  }

  export function create(opts?: { ttlMs?: number }): LockBackend.Backend {
    const defaultTtl = opts?.ttlMs ?? DEFAULT_TTL_MS

    return {
      acquireRead(key, acquireOpts?) {
        const ttlMs = acquireOpts?.ttlMs ?? defaultTtl
        const lock = getLock(key)

        return new Promise((resolve) => {
          const grant = () => {
            lock.readers++
            resolve(
              createHandle(key, ttlMs, () => {
                lock.readers--
              }),
            )
          }

          // Allow read if no writer and no waiting writers (writer priority)
          if (!lock.writer && lock.waitingWriters.length === 0) {
            grant()
          } else {
            lock.waitingReaders.push(grant)
          }
        })
      },

      acquireWrite(key, acquireOpts?) {
        const ttlMs = acquireOpts?.ttlMs ?? defaultTtl
        const lock = getLock(key)

        return new Promise((resolve) => {
          const grant = () => {
            lock.writer = true
            resolve(
              createHandle(key, ttlMs, () => {
                lock.writer = false
              }),
            )
          }

          if (!lock.writer && lock.readers === 0) {
            grant()
          } else {
            lock.waitingWriters.push(grant)
          }
        })
      },
    }
  }
}
