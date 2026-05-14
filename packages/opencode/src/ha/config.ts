import * as Log from "@opencode-ai/core/util/log"

const log = Log.create({ service: "ha-config" })

export namespace HaConfig {
  export interface Config {
    readonly bus: { readonly transport: "memory" | "redis"; readonly redisUrl?: string }
    readonly lock: { readonly backend: "memory" | "redis" | "mysql"; readonly ttlMs: number }
    readonly storage: {
      readonly adapter: "file" | "mysql"
      readonly mysqlUrl?: string
      readonly readReplicaUrl?: string
    }
    readonly circuitBreaker: {
      readonly enabled: boolean
      readonly threshold: number
      readonly windowMs: number
      readonly recoveryMs: number
    }
    readonly rateLimit: { readonly enabled: boolean; readonly rpm: number }
    readonly shutdown: { readonly graceSeconds: number; readonly timeoutSeconds: number }
    readonly metrics: { readonly enabled: boolean; readonly otelEndpoint?: string }
    readonly region: string
  }

  let cached: Config | undefined

  function parseEnum<T extends string>(
    envVar: string,
    value: string | undefined,
    valid: readonly T[],
    fallback: T,
  ): T {
    if (!value) return fallback
    if (valid.includes(value as T)) return value as T
    log.warn(`Invalid value for ${envVar}: "${value}", using default "${fallback}"`)
    return fallback
  }

  function parseBool(envVar: string, value: string | undefined, fallback: boolean): boolean {
    if (!value) return fallback
    if (value === "true") return true
    if (value === "false") return false
    log.warn(`Invalid value for ${envVar}: "${value}", using default "${fallback}"`)
    return fallback
  }

  function parseNumber(
    envVar: string,
    value: string | undefined,
    fallback: number,
    min: number,
    max: number,
  ): number {
    if (!value) return fallback
    const parsed = Number(value)
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < min || parsed > max) {
      log.warn(`Invalid value for ${envVar}: "${value}", using default "${fallback}"`)
      return fallback
    }
    return parsed
  }

  export function load(): Config {
    const transport = parseEnum(
      "OPENCODE_BUS_TRANSPORT",
      process.env.OPENCODE_BUS_TRANSPORT,
      ["memory", "redis"] as const,
      "memory",
    )
    const redisUrl = process.env.OPENCODE_REDIS_URL || undefined
    const lockBackend = parseEnum(
      "OPENCODE_LOCK_BACKEND",
      process.env.OPENCODE_LOCK_BACKEND,
      ["memory", "redis", "mysql"] as const,
      "memory",
    )
    const lockTtlMs = parseNumber("OPENCODE_LOCK_TTL_MS", process.env.OPENCODE_LOCK_TTL_MS, 30000, 1000, 300000)
    const storageAdapter = parseEnum(
      "OPENCODE_STORAGE_ADAPTER",
      process.env.OPENCODE_STORAGE_ADAPTER,
      ["file", "mysql"] as const,
      "file",
    )
    const mysqlUrl = process.env.OPENCODE_STORAGE_MYSQL_URL || undefined
    const readReplicaUrl = process.env.OPENCODE_STORAGE_READ_REPLICA_URL || undefined
    const circuitBreakerEnabled = parseBool(
      "OPENCODE_CIRCUIT_BREAKER_ENABLED",
      process.env.OPENCODE_CIRCUIT_BREAKER_ENABLED,
      false,
    )
    const circuitBreakerThreshold = parseNumber(
      "OPENCODE_CIRCUIT_BREAKER_THRESHOLD",
      process.env.OPENCODE_CIRCUIT_BREAKER_THRESHOLD,
      5,
      1,
      Number.MAX_SAFE_INTEGER,
    )
    const circuitBreakerWindowMs = parseNumber(
      "OPENCODE_CIRCUIT_BREAKER_WINDOW_MS",
      process.env.OPENCODE_CIRCUIT_BREAKER_WINDOW_MS,
      60000,
      1,
      Number.MAX_SAFE_INTEGER,
    )
    const circuitBreakerRecoveryMs = parseNumber(
      "OPENCODE_CIRCUIT_BREAKER_RECOVERY_MS",
      process.env.OPENCODE_CIRCUIT_BREAKER_RECOVERY_MS,
      30000,
      1,
      Number.MAX_SAFE_INTEGER,
    )
    const rateLimitEnabled = parseBool("OPENCODE_RATE_LIMIT_ENABLED", process.env.OPENCODE_RATE_LIMIT_ENABLED, false)
    const rateLimitRpm = parseNumber("OPENCODE_RATE_LIMIT_RPM", process.env.OPENCODE_RATE_LIMIT_RPM, 60, 1, 10000)
    const shutdownTimeoutSeconds = parseNumber(
      "OPENCODE_SHUTDOWN_TIMEOUT_SECONDS",
      process.env.OPENCODE_SHUTDOWN_TIMEOUT_SECONDS,
      60,
      1,
      600,
    )
    const shutdownGraceSeconds = parseNumber(
      "OPENCODE_SHUTDOWN_GRACE_SECONDS",
      process.env.OPENCODE_SHUTDOWN_GRACE_SECONDS,
      30,
      0,
      300,
    )
    const metricsEnabled = parseBool("OPENCODE_METRICS_ENABLED", process.env.OPENCODE_METRICS_ENABLED, false)
    const otelEndpoint = process.env.OPENCODE_OTEL_ENDPOINT || undefined
    const region = (process.env.OPENCODE_REGION?.trim() || "default").slice(0, 128)

    // Validate dependency rules
    if (transport === "redis" && !redisUrl)
      throw new Error("OPENCODE_REDIS_URL is required when OPENCODE_BUS_TRANSPORT=redis")
    if (lockBackend === "redis" && !redisUrl)
      throw new Error("OPENCODE_REDIS_URL is required when OPENCODE_LOCK_BACKEND=redis")
    if (storageAdapter === "mysql" && !mysqlUrl)
      throw new Error("OPENCODE_STORAGE_MYSQL_URL is required when OPENCODE_STORAGE_ADAPTER=mysql")
    if (lockBackend === "mysql" && !mysqlUrl)
      throw new Error("OPENCODE_STORAGE_MYSQL_URL is required when OPENCODE_LOCK_BACKEND=mysql")

    const config: Config = Object.freeze({
      bus: Object.freeze({ transport, redisUrl }),
      lock: Object.freeze({ backend: lockBackend, ttlMs: lockTtlMs }),
      storage: Object.freeze({ adapter: storageAdapter, mysqlUrl, readReplicaUrl }),
      circuitBreaker: Object.freeze({
        enabled: circuitBreakerEnabled,
        threshold: circuitBreakerThreshold,
        windowMs: circuitBreakerWindowMs,
        recoveryMs: circuitBreakerRecoveryMs,
      }),
      rateLimit: Object.freeze({ enabled: rateLimitEnabled, rpm: rateLimitRpm }),
      shutdown: Object.freeze({ graceSeconds: shutdownGraceSeconds, timeoutSeconds: shutdownTimeoutSeconds }),
      metrics: Object.freeze({ enabled: metricsEnabled, otelEndpoint }),
      region,
    })

    cached = config
    return config
  }

  export function get(): Config {
    if (!cached) throw new Error("HaConfig.load() must be called before HaConfig.get()")
    return cached
  }
}
