import { Effect, Layer } from "effect"
import { Service as StorageService, NotFoundError, layer as fileLayer } from "@/storage/storage"
import type { Interface } from "@/storage/storage"
import { AppFileSystem } from "@opencode-ai/core/filesystem"
import { Git } from "@/git"
import { HaConfig } from "../config"
import { MysqlStorageAdapter } from "./adapters/mysql"

export namespace HaStorageLayer {
  function mysqlLayer(config: HaConfig.Config): Layer.Layer<StorageService> {
    return Layer.effect(
      StorageService,
      Effect.tryPromise({
        try: () =>
          MysqlStorageAdapter.create({
            mysqlUrl: config.storage.mysqlUrl!,
            readReplicaUrl: config.storage.readReplicaUrl,
          }),
        catch: (err) => new Error(`Failed to create MySQL storage adapter: ${err}`),
      }).pipe(
        Effect.map((adapter) => {
          const remove: Interface["remove"] = (key) =>
            Effect.tryPromise({
              try: () => adapter.remove(key),
              catch: (err) => new AppFileSystem.FileSystemError({ method: "remove", cause: err }),
            })

          const read: Interface["read"] = <T>(key: string[]) =>
            Effect.tryPromise({
              try: () => adapter.read<T>(key),
              catch: (err) => new AppFileSystem.FileSystemError({ method: "read", cause: err }),
            }).pipe(
              Effect.flatMap((entry) =>
                entry
                  ? Effect.succeed(entry.value)
                  : Effect.fail(new NotFoundError({ message: `Resource not found: ${key.join("/")}` })),
              ),
            )

          const update: Interface["update"] = <T>(key: string[], fn: (draft: T) => void) =>
            Effect.tryPromise({
              try: () =>
                adapter.update<T>(key, (draft) => {
                  fn(draft)
                  return draft
                }),
              catch: (err) => {
                if (err && typeof err === "object" && "name" in err && err.name === "ConcurrencyConflictError") {
                  return new NotFoundError({ message: `Resource not found: ${key.join("/")}` })
                }
                return new AppFileSystem.FileSystemError({ method: "update", cause: err })
              },
            }).pipe(Effect.map((entry) => entry.value))

          const write: Interface["write"] = (key, content) =>
            Effect.tryPromise({
              try: () => adapter.write(key, content),
              catch: (err) => new AppFileSystem.FileSystemError({ method: "write", cause: err }),
            }).pipe(Effect.map(() => void 0 as void))

          const list: Interface["list"] = (prefix) =>
            Effect.tryPromise({
              try: () => adapter.list(prefix),
              catch: (err) => new AppFileSystem.FileSystemError({ method: "list", cause: err }),
            })

          return StorageService.of({ remove, read, update, write, list })
        }),
        Effect.catch(() => Effect.die(new Error("Failed to initialize MySQL storage adapter"))),
      ),
    )
  }

  /**
   * Resolves the appropriate Storage.Service layer based on OPENCODE_STORAGE_ADAPTER.
   * - "file" or unset: returns the original file-based layer (no change in behavior)
   * - "mysql": returns a layer backed by MysqlStorageAdapter
   */
  export function resolve(): Layer.Layer<StorageService> {
    const adapter = process.env.OPENCODE_STORAGE_ADAPTER
    if (!adapter || adapter === "file") {
      return fileLayer.pipe(Layer.provide(AppFileSystem.defaultLayer), Layer.provide(Git.defaultLayer))
    }
    const config = HaConfig.load()
    return mysqlLayer(config)
  }
}
