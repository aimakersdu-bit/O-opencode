export type OcrReviewMode = "uncommitted" | "branch" | "commit"

export type OcrSeverity = "critical" | "high" | "medium" | "low"

export type OcrFindingStatus = "open" | "applied" | "discarded" | "false_positive"

export interface OcrReviewableFile {
  path: string
  additions: number
  deletions: number
  status: "modified" | "added" | "deleted" | "renamed"
  selected: boolean
}

export interface OcrRuleItem {
  id: string
  name: string
  severity?: OcrSeverity
  description: string
  pattern?: string
}

export interface OcrRuleGroup {
  name: string
  files: string[]
  rules: OcrRuleItem[]
}

export interface OcrFinding {
  id: string
  file: string
  line: number
  ruleId?: string
  ruleName?: string
  severity: OcrSeverity
  issue: string
  recommendation?: string
  diff?: {
    oldCode?: string
    newCode?: string
  }
  status: OcrFindingStatus
}

export interface OcrReviewSummary {
  score: number
  verdict: "passed" | "needs_fix" | "blocked"
  totalFiles: number
  totalIssues: number
  counts: {
    critical: number
    high: number
    medium: number
    low: number
  }
}

export type OcrViewStage = "idle" | "running" | "done"

export interface OcrCommitInfo {
  hash: string
  shortHash: string
  message: string
  author: string
  time: string
}

export interface OcrLogEntry {
  id: string
  timestamp: string
  level: "cmd" | "info" | "success" | "warn" | "error"
  message: string
  durationMs?: number
  command?: string
  details?: string
}

export interface OcrReviewState {
  stage: OcrViewStage
  mode: OcrReviewMode
  customRef?: string
  currentBranch?: string
  defaultBranch?: string
  loading: boolean
  files: OcrReviewableFile[]
  commits: OcrCommitInfo[]
  ruleGroups: OcrRuleGroup[]
  findings: OcrFinding[]
  summary: OcrReviewSummary | null
  currentReviewingFile?: string
  progressPercent: number
  error?: string
  logs: OcrLogEntry[]
  isLogsOpen: boolean
}
