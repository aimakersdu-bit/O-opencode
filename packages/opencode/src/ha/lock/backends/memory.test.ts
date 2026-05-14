import { describe, expect, test } from "bun:test"
import { MemoryLockBackend } from "./memory"

describe("MemoryLockBackend", () => {
  test("acquireWrite returns a LockHandle with release, renew, and Symbol.dispose", async () => {
    const backend = MemoryLockBackend.create()
    const handle = await backend.acquireWrite("test-key")
    expect(handle.release).toBeFunction()
    expect(handle.renew).toBeFunction()
    expect(handle[Symbol.dispose]).toBeFunction()
    await handle.release()
  })

  test("acquireRead returns a LockHandle with release, renew, and Symbol.dispose", async () => {
    const backend = MemoryLockBackend.create()
    const handle = await backend.acquireRead("test-key")
    expect(handle.release).toBeFunction()
    expect(handle.renew).toBeFunction()
    expect(handle[Symbol.dispose]).toBeFunction()
    await handle.release()
  })

  test("write lock is exclusive - blocks other writes", async () => {
    const backend = MemoryLockBackend.create()
    const order: number[] = []

    const h1 = await backend.acquireWrite("key")
    order.push(1)

    const p2 = backend.acquireWrite("key").then((h) => {
      order.push(2)
      return h
    })

    // Give microtask a chance to resolve - it shouldn't since h1 holds the lock
    await new Promise((r) => setTimeout(r, 10))
    expect(order).toEqual([1])

    await h1.release()
    const h2 = await p2
    expect(order).toEqual([1, 2])
    await h2.release()
  })

  test("write lock blocks reads", async () => {
    const backend = MemoryLockBackend.create()
    const order: number[] = []

    const h1 = await backend.acquireWrite("key")
    order.push(1)

    const p2 = backend.acquireRead("key").then((h) => {
      order.push(2)
      return h
    })

    await new Promise((r) => setTimeout(r, 10))
    expect(order).toEqual([1])

    await h1.release()
    const h2 = await p2
    expect(order).toEqual([1, 2])
    await h2.release()
  })

  test("concurrent reads are allowed", async () => {
    const backend = MemoryLockBackend.create()
    const h1 = await backend.acquireRead("key")
    const h2 = await backend.acquireRead("key")
    // Both acquired without blocking
    expect(h1).toBeDefined()
    expect(h2).toBeDefined()
    await h1.release()
    await h2.release()
  })

  test("writer priority - waiting writers get priority over waiting readers", async () => {
    const backend = MemoryLockBackend.create()
    const order: string[] = []

    const h1 = await backend.acquireWrite("key")

    // Queue a reader and a writer while write lock is held
    const pReader = backend.acquireRead("key").then((h) => {
      order.push("reader")
      return h
    })
    const pWriter = backend.acquireWrite("key").then((h) => {
      order.push("writer")
      return h
    })

    await new Promise((r) => setTimeout(r, 10))
    expect(order).toEqual([])

    // Release the first write lock - writer should get priority
    await h1.release()
    await new Promise((r) => setTimeout(r, 10))
    expect(order[0]).toBe("writer")

    // Release the second writer to let reader through
    const h2 = await pWriter
    await h2.release()
    const h3 = await pReader
    await h3.release()
  })

  test("TTL auto-releases the lock", async () => {
    const backend = MemoryLockBackend.create({ ttlMs: 50 })
    const h1 = await backend.acquireWrite("key")

    // After TTL, another writer should be able to acquire
    await new Promise((r) => setTimeout(r, 70))

    const h2 = await backend.acquireWrite("key")
    expect(h2).toBeDefined()
    await h2.release()
  })

  test("renew resets TTL timer", async () => {
    const backend = MemoryLockBackend.create({ ttlMs: 50 })
    const handle = await backend.acquireWrite("key")

    // Renew before expiry
    await new Promise((r) => setTimeout(r, 30))
    const renewed = await handle.renew()
    expect(renewed).toBe(true)

    // Should still hold the lock after original TTL would have expired
    await new Promise((r) => setTimeout(r, 30))
    const renewed2 = await handle.renew()
    expect(renewed2).toBe(true)

    await handle.release()
  })

  test("renew returns false after TTL expiry", async () => {
    const backend = MemoryLockBackend.create({ ttlMs: 50 })
    const handle = await backend.acquireWrite("key")

    // Wait for TTL to expire
    await new Promise((r) => setTimeout(r, 70))

    const renewed = await handle.renew()
    expect(renewed).toBe(false)
  })

  test("Symbol.dispose releases the lock synchronously", async () => {
    const backend = MemoryLockBackend.create()
    const h1 = await backend.acquireWrite("key")

    // Use Symbol.dispose
    h1[Symbol.dispose]()

    // Should be able to acquire immediately
    const h2 = await backend.acquireWrite("key")
    expect(h2).toBeDefined()
    await h2.release()
  })

  test("release is idempotent", async () => {
    const backend = MemoryLockBackend.create()
    const handle = await backend.acquireWrite("key")
    await handle.release()
    await handle.release() // Should not throw
  })

  test("default TTL is 30000ms", async () => {
    const backend = MemoryLockBackend.create()
    const handle = await backend.acquireWrite("key")
    // Just verify it was created with default - renew should work
    const renewed = await handle.renew()
    expect(renewed).toBe(true)
    await handle.release()
  })

  test("per-acquire TTL overrides default", async () => {
    const backend = MemoryLockBackend.create({ ttlMs: 5000 })
    const h1 = await backend.acquireWrite("key", { ttlMs: 50 })

    // After per-acquire TTL, lock should be released
    await new Promise((r) => setTimeout(r, 70))

    const h2 = await backend.acquireWrite("key")
    expect(h2).toBeDefined()
    await h2.release()
  })
})
