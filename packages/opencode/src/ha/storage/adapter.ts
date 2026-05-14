export namespace StorageAdapter {
  export interface Entry<T = unknown> {
    key: string[]
    value: T
    version: number
  }

  export interface Adapter {
    read<T>(key: string[], opts?: { expectedVersion?: number }): Promise<Entry<T> | undefined>
    write<T>(key: string[], value: T, opts?: { expectedVersion?: number }): Promise<Entry<T>>
    update<T>(key: string[], fn: (draft: T) => T | void, opts?: { expectedVersion?: number }): Promise<Entry<T>>
    remove(key: string[]): Promise<void>
    list(prefix?: string[]): Promise<string[][]>
  }

  export class ConcurrencyConflictError extends Error {
    readonly key: string[]
    readonly expectedVersion: number
    readonly actualVersion: number

    constructor(key: string[], expectedVersion: number, actualVersion: number) {
      super(
        `Concurrency conflict on key [${key.join(", ")}]: expected version ${expectedVersion}, actual ${actualVersion}`,
      )
      this.name = "ConcurrencyConflictError"
      this.key = key
      this.expectedVersion = expectedVersion
      this.actualVersion = actualVersion
    }
  }
}
