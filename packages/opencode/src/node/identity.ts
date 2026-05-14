export namespace NodeIdentity {
  const id = crypto.randomUUID()
  const raw = (process.env.OPENCODE_REGION ?? "").trim().slice(0, 128)
  const region = raw || "default"

  export function nodeId(): string {
    return id
  }

  export function nodeRegion(): string {
    return region
  }
}
