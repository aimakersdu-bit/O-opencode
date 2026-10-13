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
