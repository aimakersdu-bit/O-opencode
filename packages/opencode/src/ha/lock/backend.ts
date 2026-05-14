export namespace LockBackend {
  export interface LockHandle extends Disposable {
    release(): Promise<void>
    renew(): Promise<boolean>
    [Symbol.dispose](): void
  }

  export interface Backend {
    acquireRead(key: string, opts?: { ttlMs?: number }): Promise<LockHandle>
    acquireWrite(key: string, opts?: { ttlMs?: number }): Promise<LockHandle>
  }
}
