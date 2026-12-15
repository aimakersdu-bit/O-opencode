export interface ReviewableFile {
  path: string
  status: "added" | "modified" | "deleted" | "renamed" | "copied" | string
  insertions: number
  deletions: number
  old_path?: string
}

export interface ExcludedFile {
  path: string
  reason: string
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

export interface DelegatePreviewResult {
  schema_version: string
  mode: string
  repository: string
  from_ref?: string
  to_ref?: string
  commit?: string
  merge_base?: string
  total_files: number
  reviewable_count: number
  excluded_count: number
  total_insertions: number
  total_deletions: number
  reviewable_files: ReviewableFile[]
  excluded_files?: ExcludedFile[]
  logs?: OcrLogEntry[]
}

export interface RuleGroup {
  group_id: number
  source: "project" | "system" | "custom" | string
  pattern: string
  files: string[]
  rule: string
}

export interface DelegateRuleResult {
  schema_version: string
  groups: RuleGroup[]
  logs?: OcrLogEntry[]
}

export interface PreviewOptions {
  from?: string
  to?: string
  commit?: string
  exclude?: string
  rulePath?: string
  background?: string
  backgroundFile?: string
  maxGitProcs?: number
  model?: string
  provider?: string
  effort?: string
  audience?: string
}

export interface RuleOptions {
  from?: string
  to?: string
  commit?: string
  exclude?: string
  rulePath?: string
  background?: string
  backgroundFile?: string
  maxGitProcs?: number
}

export type OcrFindingSeverity = "critical" | "high" | "medium" | "low"

export interface OcrFindingResult {
  id: string
  file: string
  line: number
  ruleId: string
  ruleName: string
  severity: OcrFindingSeverity
  issue: string
  recommendation?: string
  status: "open" | "applied" | "discarded" | "false_positive"
}

export interface ReviewRunSummary {
  score: number
  verdict: "passed" | "needs_fix" | "blocked"
  counts: {
    critical: number
    high: number
    medium: number
    low: number
  }
}

export interface ReviewRunResult {
  findings: OcrFindingResult[]
  summary: ReviewRunSummary
  logs?: OcrLogEntry[]
}

export interface ReviewRunOptions extends PreviewOptions {
  files?: string[]
  testMode?: boolean
}
