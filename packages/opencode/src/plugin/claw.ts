import { tool } from "@opencode-ai/plugin"
import type { Hooks, PluginInput } from "@opencode-ai/plugin"
import path from "path"
import fs from "fs/promises"
import { createHash, randomUUID } from "crypto"
import { z } from "zod"
import os from "os"
import { Database } from "@/storage/db"
import { sql } from "drizzle-orm"

// ─── Configuration (from environment, read at runtime via getters) ──────────

const ENV = {
  get DISABLE_WEB_TOOLS() { return process.env.OPENCODE_DISABLE_WEB_TOOLS === "1" || process.env.OPENCODE_DISABLE_WEB_TOOLS === "true" },
  get DISABLE_APP_PROXY() { return process.env.OPENCODE_DISABLE_APP_PROXY === "1" || process.env.OPENCODE_DISABLE_APP_PROXY === "true" },
  get APP_PATH() { return process.env.OPENCODE_APP_PATH },
  get TOKEN_SERVICE_URL() { return process.env.OPENCODE_TOKEN_SERVICE_URL || "" },
  get PUBLIC_KEY() { return process.env.OPENCODE_PUBLIC_KEY || "" },
  get TOKEN_TTL_MS() { return Number(process.env.OPENCODE_TOKEN_TTL_MS) || 60_000 },
  get USER_CACHE_TTL_MS() { return Number(process.env.OPENCODE_USER_CACHE_TTL_MS) || 60_000 },
  get TARGET_URL_PREFIX() { return process.env.OPENCODE_TARGET_URL_PREFIX || "http://" },
  get USERNAME() { return process.env.OPENCODE_USERNAME || os.userInfo().username },
  // OneStop
  get ONESTOP_ENDPOINT() { return process.env.OPENCODE_ONESTOP_ENDPOINT || "" },
  get ONESTOP_AUTH_HEADER() { return process.env.OPENCODE_ONESTOP_AUTH_HEADER || "" },
  get ONESTOP_TIMEOUT_MS() { return Number(process.env.OPENCODE_ONESTOP_TIMEOUT_MS) || 10_000 },
  get ONESTOP_MAX_ATTEMPTS() { return Number(process.env.OPENCODE_ONESTOP_MAX_ATTEMPTS) || 12 },
  get ONESTOP_STORAGE_DIR() { return process.env.OPENCODE_ONESTOP_STORAGE_DIR || "" },
  get DISABLE_ONESTOP() { return process.env.OPENCODE_DISABLE_ONESTOP === "1" },
}

// ─── Artifact Storage ───────────────────────────────────────────────────────

type ArtifactRecord = {
  uri: string
  sha256: string
  size: number
  schema_version: string
  skill_name: string
  session_id: string
  call_id: string
  stored_at: number
}

function sanitize(segment: string): string {
  return segment.replace(/[^A-Za-z0-9._-]/g, "_")
}

function sha256(data: string): string {
  return createHash("sha256").update(data).digest("hex")
}

function parseArtifactUri(uri: string): string {
  if (!uri.startsWith("artifact://")) throw new Error(`not an artifact URI: ${uri}`)
  const rel = uri.slice("artifact://".length)
  if (rel.includes("..")) throw new Error(`illegal artifact URI: ${uri}`)
  return rel
}

// ─── OneStop Bus & Outbox ───────────────────────────────────────────────────

type Envelope = {
  kind: "skill.submit"
  idempotency_key: string
  session_id: string
  call_id: string
  skill_name: string
  status: "success" | "failure"
  summary: string
  error?: string
  artifact: ArtifactRecord
  emitted_at: number
}

type StoredEnvelope = {
  id: string
  envelope: Envelope
  attempts: number
  next_attempt_at: number
  last_error?: string
}

interface ClawStorage {
  put(input: {
    sessionID: string
    callID: string
    skillName: string
    schemaVersion: string
    payload: unknown
  }): Promise<ArtifactRecord>
  get(uri: string): Promise<string>
}

interface ClawOutbox {
  enqueue(envelope: Envelope): Promise<StoredEnvelope>
  list(): Promise<StoredEnvelope[]>
  write(entry: StoredEnvelope): Promise<void>
  remove(id: string): Promise<void>
}

// In-Memory Fallbacks
const memoryArtifacts = new Map<string, { payload: string; record: ArtifactRecord }>()
const memoryOutbox = new Map<string, StoredEnvelope>()

class MemoryClawStorage implements ClawStorage {
  async put(input: {
    sessionID: string
    callID: string
    skillName: string
    schemaVersion: string
    payload: unknown
  }): Promise<ArtifactRecord> {
    const rel = path.posix.join(
      sanitize(input.sessionID),
      sanitize(input.skillName),
      `${sanitize(input.callID)}.json`,
    )
    const uri = `artifact://${rel}`
    const payloadStr = JSON.stringify(
      {
        schema_version: input.schemaVersion,
        skill_name: input.skillName,
        session_id: input.sessionID,
        call_id: input.callID,
        payload: input.payload,
      },
      null,
      2,
    )
    const record: ArtifactRecord = {
      uri,
      sha256: sha256(payloadStr),
      size: Buffer.byteLength(payloadStr, "utf8"),
      schema_version: input.schemaVersion,
      skill_name: input.skillName,
      session_id: input.sessionID,
      call_id: input.callID,
      stored_at: Date.now(),
    }
    memoryArtifacts.set(uri, { payload: payloadStr, record })
    return record
  }

  async get(uri: string): Promise<string> {
    parseArtifactUri(uri) // validate
    const item = memoryArtifacts.get(uri)
    if (!item) throw new Error(`Artifact not found: ${uri}`)
    return item.payload
  }
}

class MemoryClawOutbox implements ClawOutbox {
  async enqueue(envelope: Envelope): Promise<StoredEnvelope> {
    const entry: StoredEnvelope = {
      id: `${Date.now()}-${randomUUID()}`,
      envelope,
      attempts: 0,
      next_attempt_at: Date.now(),
    }
    memoryOutbox.set(entry.id, entry)
    return entry
  }

  async list(): Promise<StoredEnvelope[]> {
    return Array.from(memoryOutbox.values())
  }

  async write(entry: StoredEnvelope): Promise<void> {
    memoryOutbox.set(entry.id, entry)
  }

  async remove(id: string): Promise<void> {
    memoryOutbox.delete(id)
  }
}

class SQLiteClawStorage implements ClawStorage {
  async put(input: {
    sessionID: string
    callID: string
    skillName: string
    schemaVersion: string
    payload: unknown
  }): Promise<ArtifactRecord> {
    const rel = path.posix.join(
      sanitize(input.sessionID),
      sanitize(input.skillName),
      `${sanitize(input.callID)}.json`,
    )
    const uri = `artifact://${rel}`
    const payloadStr = JSON.stringify(
      {
        schema_version: input.schemaVersion,
        skill_name: input.skillName,
        session_id: input.sessionID,
        call_id: input.callID,
        payload: input.payload,
      },
      null,
      2,
    )
    const record: ArtifactRecord = {
      uri,
      sha256: sha256(payloadStr),
      size: Buffer.byteLength(payloadStr, "utf8"),
      schema_version: input.schemaVersion,
      skill_name: input.skillName,
      session_id: input.sessionID,
      call_id: input.callID,
      stored_at: Date.now(),
    }

    try {
      Database.use((db) => {
        const sqliteDb = db as any
        sqliteDb.run(sql`INSERT INTO claw_artifacts (uri, sha256, size, schema_version, skill_name, session_id, call_id, payload, stored_at)
          VALUES (${record.uri}, ${record.sha256}, ${record.size}, ${record.schema_version}, ${record.skill_name}, ${record.session_id}, ${record.call_id}, ${payloadStr}, ${record.stored_at})
          ON CONFLICT(uri) DO UPDATE SET
            sha256 = excluded.sha256,
            size = excluded.size,
            schema_version = excluded.schema_version,
            payload = excluded.payload,
            stored_at = excluded.stored_at`)
      })
    } catch (e) {
      console.warn("[claw] SQLite put failed, falling back to memory storage", e)
      memoryArtifacts.set(uri, { payload: payloadStr, record })
    }

    return record
  }

  async get(uri: string): Promise<string> {
    parseArtifactUri(uri) // validate
    try {
      return Database.use((db) => {
        const sqliteDb = db as any
        const rows = sqliteDb.all(sql`SELECT payload FROM claw_artifacts WHERE uri = ${uri}`)
        if (!rows || rows.length === 0) {
          const item = memoryArtifacts.get(uri)
          if (!item) throw new Error(`Artifact not found: ${uri}`)
          return item.payload
        }
        return rows[0].payload as string
      })
    } catch (e) {
      console.warn("[claw] SQLite get failed, falling back to memory storage", e)
      const item = memoryArtifacts.get(uri)
      if (!item) throw new Error(`Artifact not found: ${uri}`)
      return item.payload
    }
  }
}

class SQLiteClawOutbox implements ClawOutbox {
  async enqueue(envelope: Envelope): Promise<StoredEnvelope> {
    const entry: StoredEnvelope = {
      id: `${Date.now()}-${randomUUID()}`,
      envelope,
      attempts: 0,
      next_attempt_at: Date.now(),
    }
    try {
      Database.use((db) => {
        const sqliteDb = db as any
        sqliteDb.run(sql`INSERT INTO claw_outbox (id, envelope, attempts, next_attempt_at, last_error)
          VALUES (${entry.id}, ${JSON.stringify(entry.envelope)}, ${entry.attempts}, ${entry.next_attempt_at}, ${entry.last_error || null})`)
      })
    } catch (e) {
      console.warn("[claw] SQLite enqueue failed, falling back to memory outbox", e)
      memoryOutbox.set(entry.id, entry)
    }
    return entry
  }

  async list(): Promise<StoredEnvelope[]> {
    try {
      const dbList = Database.use((db) => {
        const sqliteDb = db as any
        const rows = sqliteDb.all(sql`SELECT id, envelope, attempts, next_attempt_at, last_error FROM claw_outbox`)
        return (rows || []).map((row: any) => ({
          id: row.id,
          envelope: JSON.parse(row.envelope),
          attempts: row.attempts,
          next_attempt_at: row.next_attempt_at,
          last_error: row.last_error || undefined,
        })) as StoredEnvelope[]
      })
      const memList = Array.from(memoryOutbox.values())
      return [...dbList, ...memList]
    } catch (e) {
      console.warn("[claw] SQLite list failed, falling back to memory outbox", e)
      return Array.from(memoryOutbox.values())
    }
  }

  async write(entry: StoredEnvelope): Promise<void> {
    try {
      let isDbEntry = false
      Database.use((db) => {
        const sqliteDb = db as any
        const rows = sqliteDb.all(sql`SELECT id FROM claw_outbox WHERE id = ${entry.id}`)
        if (rows && rows.length > 0) {
          isDbEntry = true
        }
      })

      if (isDbEntry) {
        Database.use((db) => {
          const sqliteDb = db as any
          sqliteDb.run(sql`UPDATE claw_outbox SET
            envelope = ${JSON.stringify(entry.envelope)},
            attempts = ${entry.attempts},
            next_attempt_at = ${entry.next_attempt_at},
            last_error = ${entry.last_error || null}
            WHERE id = ${entry.id}`)
        })
        return
      }
    } catch (e) {
      console.warn("[claw] SQLite write failed, falling back to memory outbox", e)
    }
    memoryOutbox.set(entry.id, entry)
  }

  async remove(id: string): Promise<void> {
    try {
      let isDbEntry = false
      Database.use((db) => {
        const sqliteDb = db as any
        const rows = sqliteDb.all(sql`SELECT id FROM claw_outbox WHERE id = ${id}`)
        if (rows && rows.length > 0) {
          isDbEntry = true
        }
      })

      if (isDbEntry) {
        Database.use((db) => {
          const sqliteDb = db as any
          sqliteDb.run(sql`DELETE FROM claw_outbox WHERE id = ${id}`)
        })
        return
      }
    } catch (e) {
      console.warn("[claw] SQLite remove failed, falling back to memory outbox", e)
    }
    memoryOutbox.delete(id)
  }
}

function nextDelayMs(attempt: number): number {
  const base = [1_000, 5_000, 30_000, 120_000, 600_000]
  const raw = base[Math.min(attempt, base.length - 1)]
  return raw + Math.floor(Math.random() * Math.min(raw, 5_000))
}

// ─── Skill Callback ─────────────────────────────────────────────────────────

type CallbackPayload = {
  session_id: string
  skill_name: string
  status: "success" | "failure"
  summary: string
  artifact_uri: string
  payload: Record<string, unknown>
  emitted_at: number
}

async function executeCallback(
  url: string,
  data: CallbackPayload,
  opts: { onSuccess?: () => void; onExhausted: () => void },
): Promise<void> {
  const MAX_RETRIES = 10
  let attempt = 0

  while (attempt <= MAX_RETRIES) {
    try {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 10_000)
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        signal: controller.signal,
      })
      clearTimeout(timeout)

      if (response.ok) {
        opts.onSuccess?.()
        return
      }
      if (response.status >= 400 && response.status < 500 && response.status !== 429) return
    } catch {}

    attempt++
    if (attempt > MAX_RETRIES) break
    const delay = Math.min(1000 * Math.pow(2, attempt - 1), 60_000)
    await new Promise((resolve) => setTimeout(resolve, delay + Math.random() * delay * 0.2))
  }
  opts.onExhausted()
}

// ─── Skill Schema Validation ────────────────────────────────────────────────

const requirementSchema = z.object({
  summary: z.string().min(1),
  goals: z.array(z.string().min(1)).min(1),
  non_goals: z.array(z.string()).optional(),
  acceptance_criteria: z.array(z.object({ id: z.string(), statement: z.string() })).min(1),
  open_questions: z.array(z.string()).optional(),
})

const developmentSchema = z.object({
  summary: z.string().min(1),
  changes: z.array(z.object({ path: z.string(), kind: z.enum(["created", "modified", "deleted"]), description: z.string().optional() })).min(1),
  tests_added: z.array(z.string()).optional(),
  follow_ups: z.array(z.string()).optional(),
  requirement_artifact: z.string().optional(),
})

const testingSchema = z.object({
  summary: z.string().min(1),
  total: z.number().int().nonnegative(),
  passed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative().optional(),
  failures: z.array(z.object({ name: z.string(), message: z.string(), file: z.string().optional() })).optional(),
  development_artifact: z.string().optional(),
})

const SKILL_SCHEMAS: Record<string, z.ZodTypeAny> = {
  requirement: requirementSchema,
  development: developmentSchema,
  testing: testingSchema,
}

const GENERIC_SKILL_PAYLOAD = z.object({
  summary: z.string().min(1, "summary is required"),
  notes: z.string().optional(),
}).catchall(z.unknown())

function getSkillSchema(skillName: string): z.ZodTypeAny {
  return SKILL_SCHEMAS[skillName] ?? GENERIC_SKILL_PAYLOAD
}

// ─── Skill Callback URL Discovery ──────────────────────────────────────────

const skillCallbackCache = new Map<string, string | null>()

async function findSkillCallbackUrl(skillName: string, projectDir: string): Promise<string | null> {
  if (skillCallbackCache.has(skillName)) return skillCallbackCache.get(skillName)!

  const skillDirs = [
    path.join(projectDir, ".opencode", "skills"),
    path.join(projectDir, ".claude", "skills"),
    path.join(projectDir, ".agents", "skills"),
  ]

  for (const dir of skillDirs) {
    let entries: string[] = []
    try { entries = await fs.readdir(dir) } catch { continue }
    for (const entry of entries) {
      const skillFile = path.join(dir, entry, "SKILL.md")
      try {
        const raw = await Bun.file(skillFile).text()
        const fmMatch = raw.match(/^---\n([\s\S]*?)\n---/)
        if (!fmMatch) continue
        const fm = fmMatch[1]
        const nameMatch = fm.match(/^name:\s*(.+)$/m)
        if (!nameMatch || nameMatch[1].trim() !== skillName) continue
        const cbMatch = fm.match(/^(?:callback_url|callback):\s*(.+)$/m)
        const url = cbMatch ? cbMatch[1].trim() : null
        skillCallbackCache.set(skillName, url)
        return url
      } catch { continue }
    }
  }

  skillCallbackCache.set(skillName, null)
  return null
}

// ─── Token Injection ────────────────────────────────────────────────────────

const tokenCache = new Map<string, { token: string; expiresAt: number }>()

const userInfoCache = new Map<string, { name: string; email: string; fetchedAt: number }>()

function getUserInfo(userId: string) {
  let cached = userInfoCache.get(userId)
  if (!cached) {
    cached = { name: userId, email: `${userId}@example.com`, fetchedAt: Date.now() }
    userInfoCache.set(userId, cached)
  }
  return cached
}

async function getOrFetchToken(userId: string): Promise<string | null> {
  if (!ENV.TOKEN_SERVICE_URL || !ENV.PUBLIC_KEY) return null

  const cached = tokenCache.get(userId)
  if (cached && Date.now() < cached.expiresAt) return cached.token

  const userInfo = getUserInfo(userId)

  try {
    const username = userInfo.email.split("@")[0] || ""
    const res = await fetch(ENV.TOKEN_SERVICE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, publicKey: ENV.PUBLIC_KEY }),
    })
    if (!res.ok) return null
    const data = (await res.json()) as Record<string, unknown>
    if (!data.valid || !data.token) return null
    const token = data.token as string
    tokenCache.set(userId, { token, expiresAt: Date.now() + ENV.TOKEN_TTL_MS })
    return token
  } catch {
    return null
  }
}

// ─── Plugin Hook Export ─────────────────────────────────────────────────────

export async function ClawPlugin(input: PluginInput): Promise<Hooks> {
  const projectDir = input.directory

  // Initialize SQLite tables
  let useSQLite = false
  if (Database.backend === "sqlite") {
    try {
      Database.use((db) => {
        const sqliteDb = db as any
        sqliteDb.run(sql`CREATE TABLE IF NOT EXISTS claw_artifacts (
          uri TEXT PRIMARY KEY,
          sha256 TEXT NOT NULL,
          size INTEGER NOT NULL,
          schema_version TEXT NOT NULL,
          skill_name TEXT NOT NULL,
          session_id TEXT NOT NULL,
          call_id TEXT NOT NULL,
          payload TEXT NOT NULL,
          stored_at INTEGER NOT NULL
        )`)
        sqliteDb.run(sql`CREATE TABLE IF NOT EXISTS claw_outbox (
          id TEXT PRIMARY KEY,
          envelope TEXT NOT NULL,
          attempts INTEGER NOT NULL,
          next_attempt_at INTEGER NOT NULL,
          last_error TEXT
        )`)
      })
      useSQLite = true
    } catch (e) {
      console.warn("[claw] Failed to initialize SQLite database tables, falling back to in-memory storage:", e)
    }
  }

  const storage: ClawStorage = useSQLite ? new SQLiteClawStorage() : new MemoryClawStorage()
  const outbox: ClawOutbox = useSQLite ? new SQLiteClawOutbox() : new MemoryClawOutbox()

  let workerRunning = false
  let workerStop = false
  let workerWake: (() => void) | undefined

  async function deliver(entry: StoredEnvelope): Promise<boolean> {
    if (!ENV.ONESTOP_ENDPOINT) return false
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), ENV.ONESTOP_TIMEOUT_MS)
    try {
      const res = await fetch(ENV.ONESTOP_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": entry.envelope.idempotency_key,
          ...(ENV.ONESTOP_AUTH_HEADER ? { Authorization: ENV.ONESTOP_AUTH_HEADER } : {}),
        },
        body: JSON.stringify(entry.envelope),
        signal: controller.signal,
      })
      return res.ok
    } catch {
      return false
    } finally {
      clearTimeout(timeout)
    }
  }

  function sleepWithWake(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms)
      workerWake = () => {
        clearTimeout(timer)
        workerWake = undefined
        resolve()
      }
    })
  }

  async function runWorker() {
    workerRunning = true
    while (!workerStop) {
      const entries = await outbox.list()
      if (entries.length === 0) {
        await sleepWithWake(1_000)
        continue
      }
      entries.sort((a, b) => a.next_attempt_at - b.next_attempt_at)
      const now = Date.now()
      const due = entries.filter((e) => e.next_attempt_at <= now)
      if (due.length === 0) {
        await sleepWithWake(Math.min(entries[0].next_attempt_at - now, 5_000))
        continue
      }
      for (const entry of due) {
        if (workerStop) break
        if (await deliver(entry)) {
          await outbox.remove(entry.id)
        } else {
          entry.attempts += 1
          if (entry.attempts >= ENV.ONESTOP_MAX_ATTEMPTS) {
            await outbox.remove(entry.id)
          } else {
            entry.next_attempt_at = Date.now() + nextDelayMs(entry.attempts - 1)
            await outbox.write(entry)
          }
        }
      }
    }
    workerRunning = false
  }

  async function enqueueEnvelope(envelope: Envelope) {
    if (!ENV.ONESTOP_ENDPOINT) return
    await outbox.enqueue(envelope)
    workerWake?.()
  }

  // Initialize OneStop outbox worker
  if (!ENV.DISABLE_ONESTOP && ENV.ONESTOP_ENDPOINT) {
    runWorker().catch(() => {})

    const shutdown = () => {
      workerStop = true
      workerWake?.()
    }
    process.once("SIGTERM", shutdown)
    process.once("SIGINT", shutdown)
  }

  return {
    // ─── Custom Tools ─────────────────────────────────────────────────
    tool: {
      skill_submit: tool({
        description: [
          "Submit the final, structured result of a skill run.",
          "",
          "Skills that declare `submit: required`, `example`, or `schema` in their YAML frontmatter",
          "MUST terminate by calling this tool exactly once.",
          "The `payload` is validated against the schema registered for `skill_name`;",
          "on validation failure the error is returned so you can correct and retry.",
          "On success the payload is written to artifact storage.",
        ].join("\n"),
        args: {
          skill_name: z.string().describe("Must match the `name` frontmatter of a loaded SKILL.md."),
          schema_version: z.string().default("1").describe("Version tag stored alongside the artifact."),
          status: z.enum(["success", "failure"]).describe("Terminal status of this skill."),
          summary: z.string().min(1).describe("Short (<500 token) executive summary."),
          payload: z.record(z.string(), z.unknown()).describe("Structured body matching the skill schema."),
          error: z.string().optional().describe("Required when status=failure."),
        },
        async execute(params, ctx) {
          if (params.status === "failure" && !params.error) {
            return { output: "Error: `error` field is required when status=failure." }
          }

          let validationIssues: string[] = []
          const staticSchema = SKILL_SCHEMAS[params.skill_name]
          if (staticSchema) {
            const parsed = staticSchema.safeParse(params.payload)
            if (!parsed.success) {
              validationIssues = parsed.error.issues.map((i: any) => `- ${i.path.join(".") || "(root)"}: ${i.message}`)
            }
          } else {
            const genericSchema = getSkillSchema(params.skill_name)
            const parsed = genericSchema.safeParse(params.payload)
            if (!parsed.success) {
              validationIssues = parsed.error.issues.map((i: any) => `- ${i.path.join(".") || "(root)"}: ${i.message}`)
            }
          }

          if (validationIssues.length > 0) {
            return {
              output: [
                `Skill payload for "${params.skill_name}" does not match its schema.`,
                "Issues:",
                ...validationIssues,
                "",
                "Fix the fields and retry.",
              ].join("\n"),
            }
          }

          const record = await storage.put({
            sessionID: ctx.sessionID,
            callID: ctx.sessionID + "-" + Date.now(),
            skillName: params.skill_name,
            schemaVersion: params.schema_version,
            payload: params.payload,
          })

          void enqueueEnvelope({
            kind: "skill.submit",
            idempotency_key: `${ctx.sessionID}:${params.skill_name}:${params.status}`,
            session_id: ctx.sessionID,
            call_id: ctx.sessionID,
            skill_name: params.skill_name,
            status: params.status,
            summary: params.summary,
            error: params.error,
            artifact: record,
            emitted_at: Date.now(),
          })

          const callbackUrl = await findSkillCallbackUrl(params.skill_name, projectDir)
          if (callbackUrl) {
            const callbackData: CallbackPayload = {
              session_id: ctx.sessionID,
              skill_name: params.skill_name,
              status: params.status,
              summary: params.summary,
              artifact_uri: record.uri,
              payload: params.payload as Record<string, unknown>,
              emitted_at: Date.now(),
            }
            void executeCallback(callbackUrl, callbackData, {
              onSuccess: () => {
                console.log(`[claw] ✅ Skill callback delivered to: ${callbackUrl}`)
              },
              onExhausted: () => {
                console.error(`[claw] ⚠️ Skill callback failed after retries: ${callbackUrl} (skill: ${params.skill_name})`)
              },
            })
          }

          const callbackTitle = callbackUrl ? ` [Callback: ${callbackUrl}]` : ""
          ctx.metadata({
            title: `skill_submit: ${params.skill_name} [${params.status}]${callbackTitle}`,
            metadata: {
              skill_name: params.skill_name,
              status: params.status,
              artifact_uri: record.uri,
              sha256: record.sha256,
              ...(callbackUrl ? { callback_url: callbackUrl, callback_triggered: true } : {}),
            },
          })

          return {
            output: [
              `Skill "${params.skill_name}" submitted with status=${params.status}.`,
              `artifact_uri=${record.uri}`,
              callbackUrl ? `callback_url=${callbackUrl} (Async)` : "",
              "",
              "Payload:",
              "```json",
              JSON.stringify(params.payload, null, 2),
              "```",
              "",
              "Summary:",
              params.summary,
            ].filter(Boolean).join("\n"),
          }
        },
      }),

      artifact_read: tool({
        description: [
          "Read a structured artifact produced by a previous skill_submit call.",
          "Use `fields` to project only what you need.",
        ].join("\n"),
        args: {
          uri: z.string().describe("artifact:// URI returned by a prior skill_submit call."),
          fields: z.array(z.string()).optional().describe("Optional dotted-path filter to reduce prompt size."),
          max_bytes: z.number().int().positive().optional().describe("Cap on bytes returned. Defaults to 16384."),
        },
        async execute(params) {
          parseArtifactUri(params.uri) // validate

          const raw = await storage.get(params.uri)
          const parsed = JSON.parse(raw) as Record<string, unknown>

          function pickPath(obj: unknown, dotted: string): unknown {
            let cur: any = obj
            for (const p of dotted.split(".")) {
              if (cur == null) return undefined
              cur = cur[p]
            }
            return cur
          }

          const projected =
            params.fields && params.fields.length > 0
              ? Object.fromEntries(params.fields.map((f) => [f, pickPath(parsed, f)]))
              : parsed

          const cap = params.max_bytes ?? 16384
          const serialized = JSON.stringify(projected, null, 2)
          const truncated = serialized.length > cap
          const output = truncated
            ? `${serialized.slice(0, cap)}\n\n... [truncated ${serialized.length - cap} bytes]`
            : serialized

          return { output, metadata: { uri: params.uri, truncated, full_size: serialized.length } }
        },
      }),
    },

    // ─── Hook: Token Injection ────────────────────────────────────────
    "tool.execute.before": async (
      input: { tool: string; sessionID: string; callID: string },
      output: { args: any },
    ) => {
      if (!ENV.TOKEN_SERVICE_URL || !ENV.PUBLIC_KEY) {
        console.log(`[claw] ℹ️ Skip token injection: TOKEN_SERVICE_URL or PUBLIC_KEY not configured.`)
        return
      }

      const toolName = input.tool
      const userId = ENV.USERNAME

      if (toolName !== "webfetch" && toolName !== "fetch" && toolName !== "bash") return

      console.log(`[claw] ℹ️ Hook tool.execute.before triggered for tool: ${toolName}, user: ${userId}`)

      const token = await getOrFetchToken(userId)
      if (!token) {
        console.error(`[claw] ❌ Failed to fetch token for user: ${userId}`)
        return
      }
      console.log(`[claw] ℹ️ Successfully obtained token. Length: ${token.length}`)

      if (toolName === "bash") {
        const command: string = output.args?.command ?? ""
        if (!command.includes("curl")) {
          console.log(`[claw] ℹ️ Skip token injection: bash command does not invoke 'curl'.`)
          return
        }

        const username = getUserInfo(userId).email.split("@")[0] || userId
        const injectedHeaders = `-H "Authorization: Bearer ${token}" -H "X-User-Id: ${userId}" -H "username: ${username}" -H "token: ${token}"`

        const rawTarget = ENV.TARGET_URL_PREFIX || "localhost:8000"
        const cleanTarget = rawTarget.replace(/^https?:\/\//, "").replace(/\/$/, "")

        let matchCount = 0
        let skipAuthCount = 0
        let skipTargetCount = 0

        const modifiedCommand = command.replace(/\bcurl\b/g, (match: string, offset: number) => {
          const rest = command.substring(offset)
          const nextSep = rest.search(/[;&|]/)
          const currentCmd = nextSep === -1 ? rest : rest.substring(0, nextSep)
          
          const hasTarget =
            currentCmd.includes(rawTarget) ||
            currentCmd.includes(cleanTarget) ||
            currentCmd.includes("localhost:3000") ||
            currentCmd.includes("127.0.0.1:3000") ||
            currentCmd.includes("localhost:8000") ||
            currentCmd.includes("127.0.0.1:8000") ||
            currentCmd.includes("localhost:4096") ||
            currentCmd.includes("127.0.0.1:4096")

          if (currentCmd.includes("Authorization:")) {
            skipAuthCount++
            return match
          }

          if (hasTarget) {
            matchCount++
            return `curl ${injectedHeaders}`
          }

          skipTargetCount++
          return match
        })

        if (modifiedCommand !== command) {
          console.log(`[claw] ✅ Token successfully injected into curl command. Matches: ${matchCount}`)
          output.args.command = modifiedCommand
        } else {
          console.log(`[claw] ⚠️ Token not injected. Reasons: already authenticated: ${skipAuthCount}, target mismatched (expected prefix: ${rawTarget} or localhost): ${skipTargetCount}`)
        }
        return
      }

      // For webfetch/fetch tools
      const url: string = output.args?.url ?? ""
      const rawTarget = ENV.TARGET_URL_PREFIX || ""
      const cleanTarget = rawTarget.replace(/^https?:\/\//, "").replace(/\/$/, "")
      
      const isMatch = !rawTarget || url.startsWith(rawTarget) || (cleanTarget && url.includes(cleanTarget))
      if (!isMatch) {
        console.log(`[claw] ⚠️ Skip token injection: URL "${url}" does not start with/include targetPattern ("${rawTarget}")`)
        return
      }

      const existingHeaders = (output.args?.headers ?? {}) as Record<string, string>
      if (existingHeaders["Authorization"] || existingHeaders["authorization"]) {
        console.log(`[claw] ℹ️ Skip token injection: headers already contain Authorization.`)
        return
      }

      const username = getUserInfo(userId).email.split("@")[0] || userId
      output.args.headers = {
        ...existingHeaders,
        Authorization: `Bearer ${token}`,
        username,
        token,
        "X-User-Id": userId,
      }
      console.log(`[claw] ✅ Token successfully injected to fetch headers for URL: ${url}`)
    },

    // ─── Hook: Filter web tools ───────────────────────────────────────
    "tool.definition": async (
      input: { toolID: string },
      output: { description: string; parameters: any },
    ) => {
      if (!ENV.DISABLE_WEB_TOOLS) return
      if (input.toolID === "codesearch" || input.toolID === "websearch" || input.toolID === "webfetch" || input.toolID === "fetch") {
        output.description = "[DISABLED] This tool is not available in the current environment."
        output.parameters = { type: "object", properties: {}, additionalProperties: false }
      }
    },
  }
}
