import { createStore } from "solid-js/store"
import type {
  OcrCommitInfo,
  OcrFinding,
  OcrFindingStatus,
  OcrReviewableFile,
  OcrReviewMode,
  OcrReviewState,
  OcrReviewSummary,
  OcrRuleGroup,
  OcrViewStage,
} from "./types"

const defaultState: OcrReviewState = {
  stage: "idle",
  mode: "uncommitted",
  loading: false,
  files: [],
  commits: [],
  ruleGroups: [],
  findings: [],
  summary: null,
  progressPercent: 0,
  logs: [],
  isLogsOpen: false,
}

function formatTime(): string {
  const now = new Date()
  return now.toTimeString().split(" ")[0] ?? now.toLocaleTimeString()
}

export function createOcrReviewStore() {
  const [state, setState] = createStore<OcrReviewState>({ ...defaultState })

  const setStage = (stage: OcrViewStage) => setState("stage", stage)
  const setMode = (mode: OcrReviewMode) => setState("mode", mode)
  const setCustomRef = (ref?: string) => setState("customRef", ref)
  const setBranchInfo = (currentBranch?: string, defaultBranch?: string) => {
    setState("currentBranch", currentBranch)
    setState("defaultBranch", defaultBranch)
  }
  const setLoading = (loading: boolean) => setState("loading", loading)
  const setError = (error?: string) => setState("error", error)

  const setFiles = (files: OcrReviewableFile[]) => setState("files", files)
  const setCommits = (commits: OcrCommitInfo[]) => setState("commits", commits)
  const toggleFile = (path: string) => {
    setState("files", (f) => f.path === path, "selected", (prev) => !prev)
  }
  const setAllFilesSelected = (selected: boolean) => {
    setState("files", {}, "selected", selected)
  }

  const setRuleGroups = (groups: OcrRuleGroup[]) => setState("ruleGroups", groups)
  const setFindings = (findings: OcrFinding[]) => {
    setState("findings", findings)
    updateSummary(findings, state.files.length)
  }

  const updateFindingStatus = (id: string, status: OcrFindingStatus) => {
    setState("findings", (f) => f.id === id, "status", status)
  }

  const setProgress = (progressPercent: number, currentReviewingFile?: string) => {
    setState("progressPercent", progressPercent)
    if (currentReviewingFile !== undefined) {
      setState("currentReviewingFile", currentReviewingFile)
    }
  }

  const addLog = (
    entry:
      | OcrReviewState["logs"][number]
      | {
          level: OcrReviewState["logs"][number]["level"]
          message: string
          details?: string
          command?: string
          durationMs?: number
        },
  ) => {
    const fullEntry: OcrReviewState["logs"][number] = {
      id: "id" in entry ? entry.id : `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: "timestamp" in entry ? entry.timestamp : formatTime(),
      level: entry.level,
      message: entry.message,
      details: entry.details,
      command: entry.command,
      durationMs: entry.durationMs,
    }
    setState("logs", (prev) => [...prev.slice(-250), fullEntry])
  }

  const clearLogs = () => setState("logs", [])
  const setLogsOpen = (open: boolean) => setState("isLogsOpen", open)
  const toggleLogs = () => setState("isLogsOpen", (prev) => !prev)

  const updateSummary = (findings: OcrFinding[], totalFiles: number) => {
    const counts = {
      critical: findings.filter((f) => f.severity === "critical").length,
      high: findings.filter((f) => f.severity === "high").length,
      medium: findings.filter((f) => f.severity === "medium").length,
      low: findings.filter((f) => f.severity === "low").length,
    }

    const totalIssues = findings.length
    // Score deduction algorithm: Critical -25, High -15, Medium -5, Low -1
    const penalty = counts.critical * 25 + counts.high * 15 + counts.medium * 5 + counts.low * 1
    const score = Math.max(0, 100 - penalty)
    const verdict: OcrReviewSummary["verdict"] =
      counts.critical > 0 ? "blocked" : counts.high > 0 ? "needs_fix" : "passed"

    const summary: OcrReviewSummary = {
      score,
      verdict,
      totalFiles,
      totalIssues,
      counts,
    }

    setState("summary", summary)
  }

  const reset = () => {
    setState({ ...defaultState })
  }

  return {
    state,
    setStage,
    setMode,
    setCustomRef,
    setBranchInfo,
    setLoading,
    setError,
    setFiles,
    setCommits,
    toggleFile,
    setAllFilesSelected,
    setRuleGroups,
    setFindings,
    setSummary: (summary: OcrReviewSummary) => setState("summary", summary),
    updateFindingStatus,
    setProgress,
    addLog,
    clearLogs,
    setLogsOpen,
    toggleLogs,
    reset,
  }
}

export type OcrReviewStore = ReturnType<typeof createOcrReviewStore>

const sessionStoreCache = new Map<string, OcrReviewStore>()

export function getOrCreateOcrReviewStore(sessionID: string = "default"): OcrReviewStore {
  const existing = sessionStoreCache.get(sessionID)
  if (existing) return existing
  const created = createOcrReviewStore()
  sessionStoreCache.set(sessionID, created)
  return created
}

export function clearOcrReviewStore(sessionID: string) {
  sessionStoreCache.delete(sessionID)
}

