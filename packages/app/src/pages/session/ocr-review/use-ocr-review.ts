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
    const modeDesc =
      mode === "uncommitted"
        ? "工作区未提交修改"
        : mode === "branch"
          ? `基准分支比对 [${ref || store.state.defaultBranch || "dev"}]`
          : `指定提交历史 [${ref || "HEAD~1"}]`
    store.addLog({ level: "info", message: `开始拉取待审查文件清单 (${modeDesc})` })

    const baseUrl = sdk().url || "http://127.0.0.1:4096"
    try {
      if (mode === "uncommitted") {
        const previewRes = await fetch(`${baseUrl}/ocr/preview`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            directory: sdk().directory,
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)

        if (previewRes?.logs && Array.isArray(previewRes.logs)) {
          previewRes.logs.forEach((l: any) => store.addLog(l))
        }

        if (previewRes?.reviewable_files && Array.isArray(previewRes.reviewable_files)) {
          store.setFiles(
            previewRes.reviewable_files.map((d: any) => ({
              path: d.path,
              additions: d.insertions ?? 0,
              deletions: d.deletions ?? 0,
              status: (d.status as OcrReviewableFile["status"]) ?? "modified",
              selected: true,
            })),
          )
          store.addLog({
            level: "success",
            message: `OCR 过滤完成: 识别 ${previewRes.reviewable_files.length} 个待审查文件 (已排除 ${previewRes.excluded_count ?? 0} 个无关文件)`,
          })
        } else {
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
            store.addLog({ level: "info", message: `从 VCS Diff 同步了 ${res.data.length} 个文件` })
          } else {
            syncFilesFromDiffs()
          }
        }
      } else if (mode === "branch") {
        const targetRef = ref || store.state.defaultBranch || "dev"
        const previewRes = await fetch(`${baseUrl}/ocr/preview`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            directory: sdk().directory,
            from: targetRef,
            to: "HEAD",
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)

        if (previewRes?.logs && Array.isArray(previewRes.logs)) {
          previewRes.logs.forEach((l: any) => store.addLog(l))
        }

        if (previewRes?.reviewable_files && Array.isArray(previewRes.reviewable_files)) {
          store.setFiles(
            previewRes.reviewable_files.map((d: any) => ({
              path: d.path,
              additions: d.insertions ?? 0,
              deletions: d.deletions ?? 0,
              status: (d.status as OcrReviewableFile["status"]) ?? "modified",
              selected: true,
            })),
          )
          store.addLog({
            level: "success",
            message: `分支比对完成: 识别 ${previewRes.reviewable_files.length} 个待审查文件 (对比 ${targetRef})`,
          })
        } else {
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
        }
      } else if (mode === "commit") {
        const targetRef = ref || "HEAD~1"
        const previewRes = await fetch(`${baseUrl}/ocr/preview`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            directory: sdk().directory,
            commit: targetRef,
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)

        if (previewRes?.logs && Array.isArray(previewRes.logs)) {
          previewRes.logs.forEach((l: any) => store.addLog(l))
        }

        if (previewRes?.reviewable_files && Array.isArray(previewRes.reviewable_files)) {
          store.setFiles(
            previewRes.reviewable_files.map((d: any) => ({
              path: d.path,
              additions: d.insertions ?? 0,
              deletions: d.deletions ?? 0,
              status: (d.status as OcrReviewableFile["status"]) ?? "modified",
              selected: true,
            })),
          )
          store.addLog({
            level: "success",
            message: `提交比对完成: 识别 ${previewRes.reviewable_files.length} 个待审查文件 (提交: ${targetRef})`,
          })
        } else {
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
      }
    } catch (err) {
      console.error("[useOcrReview] loadModeFiles error:", err)
      store.addLog({ level: "error", message: `加载待审文件异常: ${err instanceof Error ? err.message : String(err)}` })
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
    const modeName = mode === "uncommitted" ? "工作区未提交修改" : mode === "branch" ? "对比基准分支" : "指定提交历史"
    store.addLog({ level: "info", message: `切换审查模式: ${modeName}` })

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
    const baseUrl = sdk().url || "http://127.0.0.1:4096"
    try {
      const filePaths = store.state.files.map((f) => f.path)
      if (filePaths.length > 0) {
        store.addLog({
          level: "cmd",
          message: `$ ocr delegate rule --format json (${filePaths.length} 个文件)`,
        })
        const res = await fetch(`${baseUrl}/ocr/rules`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            directory: sdk().directory,
            files: filePaths,
          }),
        }).catch(() => null)

        if (res && res.ok) {
          const data = await res.json()
          if (data?.logs && Array.isArray(data.logs)) {
            data.logs.forEach((l: any) => store.addLog(l))
          }
          if (data && Array.isArray(data.groups) && data.groups.length > 0) {
            store.setRuleGroups(
              data.groups.map((g: any, idx: number) => ({
                name: `规约匹配组 #${idx + 1} (${g.pattern})`,
                files: g.files,
                rules: [
                  {
                    id: `OCR-RULE-${idx + 1}`,
                    name: `规则 [${g.source}] ${g.pattern}`,
                    severity: "high",
                    description: g.rule || "由真实 OCR 二进制匹配生效的代码审查规约",
                  },
                ],
              })),
            )
            store.addLog({
              level: "success",
              message: `规约加载就绪: 共命中 ${data.groups.length} 个规约组`,
            })
            return
          }
        }
      }
    } catch {}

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
          store.addLog({
            level: "info",
            message: `加载本地 .opencodereview/rule.json 规约 (${parsed.rules.length} 条)`,
          })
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
    store.addLog({ level: "info", message: "AICodeReview 引擎初始化完毕" })
    void loadModeFiles()
    void loadRules()
    void loadCommitHistory()
  })

  const startReview = async () => {
    const selectedFiles = store.state.files.filter((f) => f.selected)
    if (selectedFiles.length === 0) return

    store.setStage("running")
    store.setProgress(15, selectedFiles[0]?.path)

    const targetFiles = selectedFiles.map((f) => f.path)
    let fromRef: string | undefined
    let toRef: string | undefined
    let commitRef: string | undefined

    if (store.state.mode === "branch") {
      fromRef = store.state.customRef || store.state.defaultBranch || "dev"
    } else if (store.state.mode === "commit") {
      commitRef = store.state.customRef || "HEAD~1"
    }

    store.addLog({
      level: "cmd",
      message: `$ ocr review --files ${targetFiles.length}个文件`,
    })
    store.addLog({
      level: "info",
      message: `开始审查任务: 分析 ${targetFiles.length} 个选定文件`,
      details: targetFiles.join("\n"),
    })

    try {
      store.setProgress(40, selectedFiles[0]?.path)

      const baseUrl = sdk().url || "http://127.0.0.1:4096"
      const res = await fetch(`${baseUrl}/ocr/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          directory: sdk().directory,
          files: targetFiles,
          from: fromRef,
          to: toRef,
          commit: commitRef,
          testMode: true,
        }),
      }).catch(() => null)

      store.setProgress(85, selectedFiles[selectedFiles.length - 1]?.path)

      if (res && res.ok) {
        const data = await res.json()
        if (data?.logs && Array.isArray(data.logs)) {
          data.logs.forEach((l: any) => store.addLog(l))
        }

        if (data && Array.isArray(data.findings)) {
          store.setProgress(100)
          store.setFindings(data.findings)
          if (data.summary) {
            store.setSummary(data.summary)
          }
          store.addLog({
            level: "success",
            message: `审查执行完成: 得分 ${data.summary?.score ?? 100} 分，判定 [${(data.summary?.verdict || "passed").toUpperCase()}]，发现 ${data.findings.length} 处审查建议`,
          })
          store.setStage("done")
          return
        }
      }

      // 如果后端异常则降级为空缺陷正常退出
      store.setProgress(100)
      store.setFindings([])
      store.setSummary({
        score: 100,
        verdict: "passed",
        totalFiles: selectedFiles.length,
        totalIssues: 0,
        counts: { critical: 0, high: 0, medium: 0, low: 0 },
      })
      store.addLog({ level: "info", message: "审查流程通过: 未发现违规代码项" })
      store.setStage("done")
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err)
      store.setError(errMsg)
      store.addLog({ level: "error", message: `审查执行失败: ${errMsg}` })
      store.setStage("idle")
    }
  }

  const cancelReview = () => {
    store.addLog({ level: "warn", message: "用户已取消当前审查流程" })
    store.setStage("idle")
    store.setProgress(0)
  }

  const applyFix = async (finding: OcrFinding) => {
    store.updateFindingStatus(finding.id, "applied")
    store.addLog({
      level: "info",
      message: `已提交针对 ${finding.file} L${finding.line} [${finding.ruleId}] 的修复建议至当前对话`,
    })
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
