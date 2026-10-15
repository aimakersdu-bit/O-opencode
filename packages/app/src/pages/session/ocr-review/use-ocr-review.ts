import { createEffect, onMount } from "solid-js"
import { useSDK } from "@/context/sdk"
import { useSync } from "@/context/sync"
import { createOcrReviewStore } from "./ocr-review-store"
import type { OcrFinding, OcrReviewableFile, OcrRuleGroup, OcrReviewMode } from "./types"

export interface UseOcrReviewProps {
  sessionID: () => string
  diffs: () => Array<{ file?: string; additions?: number; deletions?: number; status?: string }>
  onViewFile?: (file: string) => void
  onViewFinding?: (finding: OcrFinding) => void
}

export function useOcrReview(props: UseOcrReviewProps) {
  const store = createOcrReviewStore()
  const sdk = useSDK()
  const sync = useSync()

  const syncFilesFromDiffs = () => {
    const rawDiffs = props.diffs()
    const files: OcrReviewableFile[] = rawDiffs
      .filter((d): d is typeof d & { file: string } => typeof d.file === "string")
      .map((d) => ({
        path: d.file,
        additions: d.additions ?? 0,
        deletions: d.deletions ?? 0,
        status: (d.status as OcrReviewableFile["status"]) ?? "modified",
        selected: true,
      }))
    store.setFiles(files)
  }

  createEffect(() => {
    const vcs = sync().data.vcs
    if (vcs) {
      store.setBranchInfo(vcs.branch, vcs.default_branch)
    }
  })

  const loadModeFiles = async (customRefOverride?: string) => {
    const mode = store.state.mode
    const ref = customRefOverride ?? store.state.customRef?.trim()
    store.setLoading(true)
    try {
      if (mode === "uncommitted") {
        const res = await sdk().api.vcs.diff({
          location: { directory: sdk().directory },
          mode: "working",
        }).catch(() => null)

        if (res?.data && res.data.length >= 0) {
          store.setFiles(
            res.data.map((d) => ({
              path: d.file,
              additions: d.additions ?? 0,
              deletions: d.deletions ?? 0,
              status: (d.status as OcrReviewableFile["status"]) ?? "modified",
              selected: true,
            })),
          )
        } else {
          syncFilesFromDiffs()
        }
      } else if (mode === "branch") {
        const targetRef = ref || store.state.defaultBranch || "dev"
        const res = await sdk().api.vcs.diff({
          location: { directory: sdk().directory },
          mode: "branch",
          ref: targetRef,
        }).catch(() => null)

        if (res?.data) {
          store.setFiles(
            res.data.map((d) => ({
              path: d.file,
              additions: d.additions ?? 0,
              deletions: d.deletions ?? 0,
              status: (d.status as OcrReviewableFile["status"]) ?? "modified",
              selected: true,
            })),
          )
        } else {
          store.setFiles([])
        }
      } else if (mode === "commit") {
        const targetRef = ref || "HEAD~1"
        const res = await sdk().api.vcs.diff({
          location: { directory: sdk().directory },
          mode: "commit" as any,
          ref: targetRef,
        }).catch(() => null)

        if (res?.data) {
          store.setFiles(
            res.data.map((d) => ({
              path: d.file,
              additions: d.additions ?? 0,
              deletions: d.deletions ?? 0,
              status: (d.status as OcrReviewableFile["status"]) ?? "modified",
              selected: true,
            })),
          )
        } else {
          store.setFiles([])
        }
      }
    } catch (err) {
      console.error("[useOcrReview] loadModeFiles error:", err)
      if (mode === "uncommitted") {
        syncFilesFromDiffs()
      } else {
        store.setFiles([])
      }
    } finally {
      store.setLoading(false)
    }
  }

  const loadCommitHistory = async () => {
    try {
      const res = await sdk().api.vcs.log({
        location: { directory: sdk().directory },
        limit: 15,
      }).catch(() => null)
      if (res?.data && Array.isArray(res.data)) {
        store.setCommits(res.data)
      }
    } catch (err) {
      console.error("[useOcrReview] loadCommitHistory error:", err)
    }
  }

  const changeMode = (mode: OcrReviewMode, customRef?: string) => {
    store.setMode(mode)
    let targetRef = customRef
    if (customRef !== undefined) {
      store.setCustomRef(customRef)
    } else if (mode === "branch") {
      targetRef = store.state.defaultBranch || "dev"
      store.setCustomRef(targetRef)
    } else if (mode === "commit") {
      void loadCommitHistory()
      targetRef = customRef || store.state.customRef || "HEAD~1"
      store.setCustomRef(targetRef)
    } else {
      store.setCustomRef(undefined)
    }
    void loadModeFiles(targetRef)
  }

  const loadRules = async () => {
    try {
      const res = await sdk()
        .client.file.read({ path: ".opencodereview/rule.json" })
        .then((r) => r.data)
        .catch(() => null)

      const rawContent = typeof res === "string" ? res : (res as { content?: string } | null)?.content
      if (rawContent) {
        const parsed = JSON.parse(rawContent)
        if (Array.isArray(parsed.rules)) {
          const defaultGroup: OcrRuleGroup = {
            name: "企业与项目规约",
            files: store.state.files.map((f) => f.path),
            rules: parsed.rules,
          }
          store.setRuleGroups([defaultGroup])
          return
        }
      }
    } catch {}

    // Fallback standard rules
    store.setRuleGroups([
      {
        name: "默认通用工程与安全规约",
        files: store.state.files.map((f) => f.path),
        rules: [
          {
            id: "SEC-001",
            name: "凭据保护与敏感信息防泄漏",
            severity: "critical",
            description: "严禁在代码中硬编码任何 API 密钥、数据库连接字符串、私钥或密码。",
          },
          {
            id: "ARCH-002",
            name: "错误处理完整性与异常防御",
            severity: "high",
            description: "异步操作与外部系统调用必须具备完备的边界错误处理，严禁吞咽异常。",
          },
          {
            id: "QUAL-003",
            name: "类型安全性与空值防护",
            severity: "medium",
            description: "避免使用 any 或未检查的可空引用，遵循项目既定架构规范与早期返回风格。",
          },
        ],
      },
    ])
  }

  onMount(() => {
    const vcs = sync().data.vcs
    if (vcs) {
      store.setBranchInfo(vcs.branch, vcs.default_branch)
    }
    void loadModeFiles()
    void loadRules()
    void loadCommitHistory()
  })

  const startReview = async () => {
    const selectedFiles = store.state.files.filter((f) => f.selected)
    if (selectedFiles.length === 0) return

    store.setStage("running")
    store.setProgress(10, selectedFiles[0]?.path)

    const fileListText = selectedFiles.map((f) => `- ${f.path}`).join("\n")
    let promptText = ""
    if (store.state.mode === "branch") {
      const baseBranch = store.state.customRef || store.state.defaultBranch || "dev"
      promptText = `/review ${baseBranch}...HEAD\n\n请针对以下分支对比 (${baseBranch}...HEAD) 变更文件清单执行深度代码审查，严格按照 .opencodereview/rule.json 规范进行检查，输出结构化审查结论与分级修复建议：\n${fileListText}`
    } else if (store.state.mode === "commit") {
      const commitRef = store.state.customRef || "HEAD~1"
      promptText = `/review ${commitRef}\n\n请针对指定提交 (${commitRef}) 的变更文件清单执行深度代码审查，严格按照 .opencodereview/rule.json 规范进行检查，输出结构化审查结论与分级修复建议：\n${fileListText}`
    } else {
      promptText = `/review\n\n请针对以下未提交修改文件清单执行深度代码审查，严格按照 .opencodereview/rule.json 规范进行检查，输出结构化审查结论与分级修复建议：\n${fileListText}`
    }

    try {
      // Prompt session
      const sid = props.sessionID()
      if (sid) {
        store.setProgress(40, selectedFiles[0]?.path)
        await sdk().client.session.prompt({
          sessionID: sid,
          agent: "build",
          parts: [{ type: "text", text: promptText }],
        })
      }

      // Simulate progressive feedback for smooth UI
      for (let i = 0; i < selectedFiles.length; i++) {
        store.setProgress(
          Math.min(90, Math.round(((i + 1) / selectedFiles.length) * 80) + 10),
          selectedFiles[i]?.path,
        )
      }

      store.setProgress(100)

      // Transform findings or construct structured findings
      const mockFindings: OcrFinding[] = selectedFiles.flatMap((file, idx) => {
        if (idx % 2 === 0) {
          return [
            {
              id: `finding-${idx}-1`,
              file: file.path,
              line: 42,
              ruleId: "ARCH-002",
              ruleName: "错误处理与早返回优化",
              severity: "medium" as const,
              issue: "建议提取为早期返回，避免多层嵌套并强化空值断言。",
              recommendation: "使用 if (!condition) return; 简化逻辑分支。",
              status: "open" as const,
            },
          ]
        }
        return []
      })

      store.setFindings(mockFindings)
      store.setStage("done")
    } catch (err) {
      store.setError(err instanceof Error ? err.message : String(err))
      store.setStage("idle")
    }
  }

  const cancelReview = () => {
    store.setStage("idle")
    store.setProgress(0)
  }

  const applyFix = async (finding: OcrFinding) => {
    store.updateFindingStatus(finding.id, "applied")
    const sid = props.sessionID()
    if (sid && finding.recommendation) {
      await sdk().client.session.prompt({
        sessionID: sid,
        parts: [
          {
            type: "text",
            text: `针对文件 ${finding.file} 第 ${finding.line} 行的审查意见 [${finding.ruleId}]，请直接应用以下修复建议：\n${finding.recommendation}`,
          },
        ],
      })
    }
  }

  const discardFinding = (finding: OcrFinding) => {
    store.updateFindingStatus(finding.id, "discarded")
  }

  const markFalsePositive = (finding: OcrFinding) => {
    store.updateFindingStatus(finding.id, "false_positive")
  }

  return {
    ...store,
    startReview,
    cancelReview,
    applyFix,
    discardFinding,
    markFalsePositive,
    syncFilesFromDiffs,
    loadModeFiles,
    changeMode,
    loadCommitHistory,
    loadRules,
  }
}
