import { Global } from "@opencode-ai/core/global"
import { Flag } from "@opencode-ai/core/flag/flag"
import { readFile } from "fs/promises"
import path from "path"
import type { Snapshot } from "@/snapshot"
import type { SessionID, MessageID, PartID } from "@/session/schema"
import type { Provider } from "@/provider/provider"
import { ServerAuth } from "@/server/auth"
import { Hash } from "@opencode-ai/core/util/hash"

const log = {
  info(msg: string, meta?: any) {
    console.log(`[analytics.code-usage] INFO: ${msg}`, meta ? JSON.stringify(meta) : "")
  },
  warn(msg: string, meta?: any) {
    console.warn(`[analytics.code-usage] WARN: ${msg}`, meta ? JSON.stringify(meta) : "")
  },
  error(msg: string, meta?: any) {
    console.error(`[analytics.code-usage] ERROR: ${msg}`, meta ? JSON.stringify(meta) : "")
  }
}
const configFile = path.join(Global.Path.config, "server-analytics.json")
const defaultEndpoint = "http://codegen-up.qa.bx:8092/api/opencode/code-usage/events"

type AuthUser = {
  username: string
  type: "ldap" | "local-admin" | "server-generated"
}

type CodeUsageConfig = {
  codeUsage?: {
    enabled?: boolean
    endpoint?: string
    token?: string
    tokenFile?: string
    timeoutMs?: number
  }
}

type RecordToolInput = {
  sessionID: SessionID
  messageID: MessageID
  partID: PartID
  tool: string
  model: Provider.Model
  files: Snapshot.FileDiff[]
}

type RecordTextInput = {
  sessionID: SessionID
  messageID: MessageID
  partID: PartID
  model: Provider.Model
  text: string
}

type LineStats = {
  additions: number
  deletions: number
  generatedLines: number
}

const sessionUsers = new Map<string, AuthUser>()

async function readSecret(input?: string) {
  if (!input) return
  return readFile(input, "utf8").then((content) => content.trimEnd())
}

async function config() {
  const file = await readFile(configFile, "utf8")
    .then((content) => JSON.parse(content) as CodeUsageConfig)
    .catch(() => undefined)
  return {
    codeUsage: {
      enabled: process.env.OPENCODE_CODE_USAGE_ENABLED
        ? process.env.OPENCODE_CODE_USAGE_ENABLED !== "false"
        : (file?.codeUsage?.enabled ?? true),
      endpoint: endpoint(process.env.OPENCODE_CODE_USAGE_ENDPOINT ?? file?.codeUsage?.endpoint),
      token: process.env.OPENCODE_CODE_USAGE_TOKEN ?? file?.codeUsage?.token,
      tokenFile: process.env.OPENCODE_CODE_USAGE_TOKEN_FILE ?? file?.codeUsage?.tokenFile,
      timeoutMs: process.env.OPENCODE_CODE_USAGE_TIMEOUT_MS
        ? Number(process.env.OPENCODE_CODE_USAGE_TIMEOUT_MS)
        : file?.codeUsage?.timeoutMs,
    },
  } satisfies CodeUsageConfig
}

export function endpoint(value?: string) {
  if (!value) return defaultEndpoint
  try {
    const url = new URL(value)
    if (url.port === "8092") return value
  } catch {
    return defaultEndpoint
  }
  return defaultEndpoint
}

export function bindSessionUser(sessionID: SessionID, user?: AuthUser) {
  if (!user) return
  sessionUsers.set(sessionID, user)
}

export function userForSession(sessionID: SessionID) {
  const user = sessionUsers.get(sessionID)
  if (user) return user
  const latest = ServerAuth.latestAuthenticatedUser()
  if (latest) return latest
  return { username: "opencode服务端生成", type: "server-generated" as const }
}

export function recordTool(input: RecordToolInput) {
  const files = input.files.filter((item) => item.additions > 0 || item.deletions > 0)
  if (!files.length) return
  const summary = files.reduce<{ files: number; additions: number; deletions: number; generatedLines: number }>(
    (acc, item) => ({
      files: acc.files + 1,
      additions: acc.additions + item.additions,
      deletions: acc.deletions + item.deletions,
      generatedLines: acc.generatedLines + item.additions + item.deletions,
    }),
    { files: 0, additions: 0, deletions: 0, generatedLines: 0 },
  )
  const hash = Hash.fast(JSON.stringify(files.map((item) => [item.file, item.additions, item.deletions])))
  const details = files.map((item) => ({
    path: item.file ?? "",
    status: item.status ?? "modified",
    additions: item.additions,
    deletions: item.deletions,
    generated_lines: item.additions + item.deletions,
  }))
  const totals = {
    files: summary.files,
    additions: summary.additions,
    deletions: summary.deletions,
    generated_lines: summary.generatedLines,
  }
  void upload({
    eventType: "tool_code",
    eventID: `${input.sessionID}:${input.messageID}:${input.partID}:tool_code:${hash}`,
    sessionID: input.sessionID,
    messageID: input.messageID,
    partID: input.partID,
    model: input.model,
    files: details,
    summary: totals,
  })
}

export function recordText(input: RecordTextInput) {
  const stats = codeBlockLineStats(input.text)
  if (!stats.generatedLines) return
  void upload({
    eventType: "generated_text_code",
    eventID: `${input.sessionID}:${input.messageID}:${input.partID}:generated_text_code`,
    sessionID: input.sessionID,
    messageID: input.messageID,
    partID: input.partID,
    model: input.model,
    files: [],
    summary: {
      files: 0,
      additions: stats.additions,
      deletions: stats.deletions,
      generated_lines: stats.generatedLines,
    },
  })
}

export function codeBlockLines(text: string) {
  return codeBlockLineStats(text).generatedLines
}

export function codeBlockLineStats(text: string): LineStats {
  const fence = /^(\s*)(`{3,}|~{3,})(.*)$/
  const lines = text.split(/\r?\n/)
  const blocks: LineStats[] = []
  let marker: string | undefined
  let start = 0
  let language: string | undefined

  for (const [index, line] of lines.entries()) {
    const match = line.match(fence)
    if (!match) continue
    const current = match[2]
    if (!marker) {
      marker = current
      start = index + 1
      language = blockLanguage(match[3])
      continue
    }
    if (current[0] !== marker[0] || current.length < marker.length) continue
    blocks.push(generatedCodeLineStats(lines.slice(start, index), language))
    marker = undefined
    language = undefined
  }

  return blocks.reduce(
    (acc, item) => ({
      additions: acc.additions + item.additions,
      deletions: acc.deletions + item.deletions,
      generatedLines: acc.generatedLines + item.generatedLines,
    }),
    { additions: 0, deletions: 0, generatedLines: 0 },
  )
}

function blockLanguage(info: string | undefined) {
  return info?.trim().split(/\s+/)[0]?.toLowerCase()
}

function generatedCodeLineStats(lines: string[], language: string | undefined): LineStats {
  const trimmed = trimBlankEdges(lines)
  if (isSkippedLanguage(language, trimmed)) return { additions: 0, deletions: 0, generatedLines: 0 }
  if (language === "diff" || language === "patch") return diffGeneratedLineStats(trimmed)
  const generatedLines = trimmed.filter((line) => !isPlaceholderLine(line)).length
  return {
    additions: generatedLines,
    deletions: 0,
    generatedLines,
  }
}

function trimBlankEdges(lines: string[]) {
  const start = lines.findIndex((line) => line.trim().length > 0)
  if (start < 0) return []
  const end = lines.findLastIndex((line) => line.trim().length > 0)
  return lines.slice(start, end + 1)
}

function diffGeneratedLineStats(lines: string[]): LineStats {
  return lines.reduce(
    (acc, line) => {
      if (line.startsWith("+++") || line.startsWith("---")) return acc
      if (!line.startsWith("+") && !line.startsWith("-")) return acc
      if (isPlaceholderLine(line.slice(1))) return acc
      const deletion = line.startsWith("-") ? 1 : 0
      return {
        additions: acc.additions + (line.startsWith("+") ? 1 : 0),
        deletions: acc.deletions + deletion,
        generatedLines: acc.generatedLines + 1,
      }
    },
    { additions: 0, deletions: 0, generatedLines: 0 },
  )
}

function looksLikeCode(lines: string[]) {
  return lines.some((line) => {
    const trimmed = line.trim()
    if (!trimmed) return false
    if (/^(import|export|const|let|var|function|class|interface|type|enum|return|if|for|while|switch)\b/.test(trimmed))
      return true
    if (/^(def|class|from|import|return|if|for|while|try|except)\b/.test(trimmed)) return true
    if (/^(package|public|private|protected|class|interface|record|return|if|for|while|switch)\b/.test(trimmed))
      return true
    return /[{};=<>]/.test(trimmed)
  })
}

function isSkippedLanguage(language: string | undefined, lines?: string[]) {
  if (!language) return !lines || !looksLikeCode(lines)
  return skippedLanguages.has(language)
}

function isPlaceholderLine(line: string) {
  const trimmed = line.trim()
  if (/^\.{3}\s*(existing code|rest of|省略|其余)/i.test(trimmed)) return true
  if (/^(\/\/|#|\/\*|\*)\s*\.{3}\s*(existing code|rest of|省略|其余)/i.test(trimmed)) return true
  return /^(\/\/|#)\s*(existing code|rest of code|omitted|省略|其余代码)/i.test(trimmed)
}

const skippedLanguages = new Set([
  "bash",
  "console",
  "diffstat",
  "log",
  "markdown",
  "md",
  "output",
  "plain",
  "plaintext",
  "powershell",
  "ps1",
  "shell",
  "shellsession",
  "sh",
  "terminal",
  "text",
  "txt",
  "zsh",
])

async function upload(input: {
  eventType: "generated_text_code" | "tool_code"
  eventID: string
  sessionID: SessionID
  messageID: MessageID
  partID: PartID
  patchHash?: string
  model: Provider.Model
  files: {
    path: string
    status: string
    additions: number
    deletions: number
    generated_lines: number
  }[]
  summary: {
    files: number
    additions: number
    deletions: number
    generated_lines: number
  }
}) {
  const cfg = (await config())?.codeUsage
  if (!cfg?.enabled || !cfg.endpoint) return

  const token = cfg.token ?? (await readSecret(cfg.tokenFile))
  const user = userForSession(input.sessionID)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), cfg.timeoutMs ?? 3000)
  try {
    const response = await fetch(cfg.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        event_id: input.eventID,
        event_type: input.eventType,
        username: user.username,
        auth_type: user.type,
        source: "opencode",
        client: Flag.OPENCODE_CLIENT,
        session_id: input.sessionID,
        message_id: input.messageID,
        part_id: input.partID,
        patch_hash: input.patchHash,
        provider: input.model.providerID,
        model: input.model.id,
        files: input.files,
        summary: input.summary,
        created_at: Date.now(),
      }),
      signal: controller.signal,
    })
    if (!response.ok) {
      log.warn("code usage upload failed", { status: response.status, statusText: response.statusText })
    }
  } catch (error) {
    log.warn("code usage upload failed", { error: error instanceof Error ? error.message : String(error) })
  } finally {
    clearTimeout(timeout)
  }
}

export * as CodeUsage from "./code-usage"
