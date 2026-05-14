import { mkdir, readdir, stat, unlink } from "fs/promises"
import path from "path"
import { StorageAdapter } from "../adapter"

export namespace FileStorageAdapter {
  interface StoredEntry {
    __version: number
    [key: string]: unknown
  }

  function filePath(baseDir: string, key: string[]): string {
    return path.join(baseDir, ...key) + ".json"
  }

  function isStoredEntry(data: unknown): data is StoredEntry {
    return typeof data === "object" && data !== null && "__version" in data && typeof (data as StoredEntry).__version === "number"
  }

  function toStored<T>(value: T, version: number): StoredEntry {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      return { ...(value as Record<string, unknown>), __version: version }
    }
    return { __version: version, __value: value }
  }

  function fromStored<T>(stored: StoredEntry): T {
    if ("__value" in stored) {
      return stored.__value as T
    }
    const { __version: _, ...rest } = stored
    return rest as T
  }

  export function create(opts: { baseDir: string }): StorageAdapter.Adapter {
    const baseDir = opts.baseDir

    const read = async <T>(key: string[], readOpts?: { expectedVersion?: number }): Promise<StorageAdapter.Entry<T> | undefined> => {
      const file = Bun.file(filePath(baseDir, key))
      if (!(await file.exists())) return undefined

      const raw = await file.json()
      const version = isStoredEntry(raw) ? raw.__version : 1
      const value = isStoredEntry(raw) ? fromStored<T>(raw) : (raw as T)

      if (readOpts?.expectedVersion !== undefined && readOpts.expectedVersion !== version) {
        throw new StorageAdapter.ConcurrencyConflictError(key, readOpts.expectedVersion, version)
      }

      return { key, value, version }
    }

    const write = async <T>(key: string[], value: T, writeOpts?: { expectedVersion?: number }): Promise<StorageAdapter.Entry<T>> => {
      const fp = filePath(baseDir, key)
      const file = Bun.file(fp)
      const exists = await file.exists()

      let nextVersion = 1
      if (exists) {
        const raw = await file.json()
        const currentVersion = isStoredEntry(raw) ? raw.__version : 1
        if (writeOpts?.expectedVersion !== undefined && writeOpts.expectedVersion !== currentVersion) {
          throw new StorageAdapter.ConcurrencyConflictError(key, writeOpts.expectedVersion, currentVersion)
        }
        nextVersion = currentVersion + 1
      } else if (writeOpts?.expectedVersion !== undefined) {
        throw new StorageAdapter.ConcurrencyConflictError(key, writeOpts.expectedVersion, 0)
      }

      await mkdir(path.dirname(fp), { recursive: true })

      const stored = toStored(value, nextVersion)
      await Bun.write(fp, JSON.stringify(stored, null, 2))

      return { key, value, version: nextVersion }
    }

    const update = async <T>(key: string[], fn: (draft: T) => T | void, updateOpts?: { expectedVersion?: number }): Promise<StorageAdapter.Entry<T>> => {
      const file = Bun.file(filePath(baseDir, key))
      if (!(await file.exists())) {
        throw new StorageAdapter.ConcurrencyConflictError(key, updateOpts?.expectedVersion ?? 1, 0)
      }

      const raw = await file.json()
      const currentVersion = isStoredEntry(raw) ? raw.__version : 1
      if (updateOpts?.expectedVersion !== undefined && updateOpts.expectedVersion !== currentVersion) {
        throw new StorageAdapter.ConcurrencyConflictError(key, updateOpts.expectedVersion, currentVersion)
      }

      const currentValue = isStoredEntry(raw) ? fromStored<T>(raw) : (raw as T)
      const result = fn(currentValue)
      const updatedValue = result === undefined ? currentValue : result
      const nextVersion = currentVersion + 1

      const stored = toStored(updatedValue, nextVersion)
      await Bun.write(filePath(baseDir, key), JSON.stringify(stored, null, 2))

      return { key, value: updatedValue, version: nextVersion }
    }

    const remove = async (key: string[]): Promise<void> => {
      await unlink(filePath(baseDir, key)).catch(() => {})
    }

    const list = async (prefix?: string[]): Promise<string[][]> => {
      const dir = prefix ? path.join(baseDir, ...prefix) : baseDir

      const results: string[][] = []
      const walk = async (currentDir: string, segments: string[]): Promise<void> => {
        let entries: string[]
        try {
          entries = await readdir(currentDir)
        } catch {
          return
        }
        for (const name of entries) {
          const fullPath = path.join(currentDir, name)
          const info = await stat(fullPath).catch(() => undefined)
          if (!info) continue
          if (info.isDirectory()) {
            await walk(fullPath, [...segments, name])
          } else if (info.isFile() && name.endsWith(".json")) {
            results.push([...segments, name.slice(0, -5)])
          }
        }
      }

      await walk(dir, prefix ?? [])
      return results.toSorted((a, b) => a.join("/").localeCompare(b.join("/")))
    }

    return { read, write, update, remove, list }
  }
}
