import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { rm } from "fs/promises"
import path from "path"
import { StorageAdapter } from "../adapter"
import { FileStorageAdapter } from "../adapters/file"

const TEST_DIR = path.join(import.meta.dir, ".tmp-test-storage")

describe("FileStorageAdapter", () => {
  let adapter: StorageAdapter.Adapter

  beforeEach(async () => {
    adapter = FileStorageAdapter.create({ baseDir: TEST_DIR })
  })

  afterEach(async () => {
    await rm(TEST_DIR, { recursive: true, force: true })
  })

  test("read returns undefined for non-existent key", async () => {
    const result = await adapter.read(["nonexistent", "key"])
    expect(result).toBeUndefined()
  })

  test("write creates entry with version 1", async () => {
    const entry = await adapter.write(["sessions", "abc"], { name: "test" })
    expect(entry.version).toBe(1)
    expect(entry.value).toEqual({ name: "test" })
    expect(entry.key).toEqual(["sessions", "abc"])
  })

  test("write then read round-trips correctly", async () => {
    await adapter.write(["data", "item1"], { foo: "bar", count: 42 })
    const result = await adapter.read<{ foo: string; count: number }>(["data", "item1"])
    expect(result).toBeDefined()
    expect(result!.value).toEqual({ foo: "bar", count: 42 })
    expect(result!.version).toBe(1)
  })

  test("write increments version on subsequent writes", async () => {
    await adapter.write(["key"], { v: 1 })
    const second = await adapter.write(["key"], { v: 2 })
    expect(second.version).toBe(2)
    const third = await adapter.write(["key"], { v: 3 })
    expect(third.version).toBe(3)
  })

  test("write with expectedVersion throws on mismatch", async () => {
    await adapter.write(["key"], { v: 1 })
    await expect(
      adapter.write(["key"], { v: 2 }, { expectedVersion: 5 }),
    ).rejects.toBeInstanceOf(StorageAdapter.ConcurrencyConflictError)
  })

  test("write with expectedVersion succeeds on match", async () => {
    await adapter.write(["key"], { v: 1 })
    const result = await adapter.write(["key"], { v: 2 }, { expectedVersion: 1 })
    expect(result.version).toBe(2)
  })

  test("write with expectedVersion on non-existent key throws", async () => {
    await expect(
      adapter.write(["new"], { v: 1 }, { expectedVersion: 1 }),
    ).rejects.toBeInstanceOf(StorageAdapter.ConcurrencyConflictError)
  })

  test("read with expectedVersion throws on mismatch", async () => {
    await adapter.write(["key"], { v: 1 })
    await expect(
      adapter.read(["key"], { expectedVersion: 99 }),
    ).rejects.toBeInstanceOf(StorageAdapter.ConcurrencyConflictError)
  })

  test("read with expectedVersion succeeds on match", async () => {
    await adapter.write(["key"], { v: 1 })
    const result = await adapter.read(["key"], { expectedVersion: 1 })
    expect(result).toBeDefined()
    expect(result!.version).toBe(1)
  })

  test("update applies function and increments version", async () => {
    await adapter.write(["counter"], { count: 10 })
    const result = await adapter.update<{ count: number }>(["counter"], (draft) => ({
      count: draft.count + 1,
    }))
    expect(result.value).toEqual({ count: 11 })
    expect(result.version).toBe(2)
  })

  test("update on non-existent key throws ConcurrencyConflictError", async () => {
    await expect(
      adapter.update(["missing"], (v) => v),
    ).rejects.toBeInstanceOf(StorageAdapter.ConcurrencyConflictError)
  })

  test("update with expectedVersion mismatch throws", async () => {
    await adapter.write(["key"], { v: 1 })
    await expect(
      adapter.update(["key"], (v) => v, { expectedVersion: 99 }),
    ).rejects.toBeInstanceOf(StorageAdapter.ConcurrencyConflictError)
  })

  test("remove deletes the entry", async () => {
    await adapter.write(["to-delete"], { data: true })
    await adapter.remove(["to-delete"])
    const result = await adapter.read(["to-delete"])
    expect(result).toBeUndefined()
  })

  test("remove on non-existent key does not throw", async () => {
    await expect(adapter.remove(["nonexistent"])).resolves.toBeUndefined()
  })

  test("list returns all keys", async () => {
    await adapter.write(["a", "one"], { v: 1 })
    await adapter.write(["a", "two"], { v: 2 })
    await adapter.write(["b", "three"], { v: 3 })
    const keys = await adapter.list()
    expect(keys).toEqual([
      ["a", "one"],
      ["a", "two"],
      ["b", "three"],
    ])
  })

  test("list with prefix filters keys", async () => {
    await adapter.write(["sessions", "s1"], { v: 1 })
    await adapter.write(["sessions", "s2"], { v: 2 })
    await adapter.write(["messages", "m1"], { v: 3 })
    const keys = await adapter.list(["sessions"])
    expect(keys).toEqual([
      ["sessions", "s1"],
      ["sessions", "s2"],
    ])
  })

  test("list on non-existent prefix returns empty array", async () => {
    const keys = await adapter.list(["nonexistent"])
    expect(keys).toEqual([])
  })

  test("file path matches backward-compatible format", async () => {
    await adapter.write(["sessions", "abc123"], { data: true })
    const file = Bun.file(path.join(TEST_DIR, "sessions", "abc123.json"))
    expect(await file.exists()).toBe(true)
    const content = await file.json()
    expect(content.__version).toBe(1)
    expect(content.data).toBe(true)
  })

  test("handles non-object values via __value wrapper", async () => {
    await adapter.write(["primitives", "str"], "hello" as unknown)
    const result = await adapter.read<string>(["primitives", "str"])
    expect(result).toBeDefined()
    expect(result!.value).toBe("hello")
    expect(result!.version).toBe(1)
  })
})
