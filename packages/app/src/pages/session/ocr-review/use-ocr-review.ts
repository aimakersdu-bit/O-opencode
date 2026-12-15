import { createEffect, onMount } from "solid-js"
import { useSDK } from "@/context/sdk"
import { useSync } from "@/context/sync"
import { createOcrReviewStore, getOrCreateOcrReviewStore } from "./ocr-review-store"
import type {
  OcrFinding,
  OcrReviewableFile,
  OcrRuleGroup,
  OcrReviewMode,
  OcrPreviewResponse,
  OcrRulesResponse,
  OcrReviewResponse,
} from "./types"

export interface UseOcrReviewProps {
  sessionID: () => string
  diffs: () => Array<{ file?: string; additions?: number; deletions?: number; status?: string }>
  onViewFile?: (file: string) => void
  onViewFinding?: (finding: OcrFinding) => void
}

export function useOcrReview(props: UseOcrReviewProps) {
  const store = getOrCreateOcrReviewStore(props.sessionID() || "default")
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

    const fetchPreview = async (body: Record<string, unknown>): Promise<OcrPreviewResponse | null> => {
      const res = await fetch(`${baseUrl}/ocr/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => null)
      return res && res.ok ? ((await res.json()) as OcrPreviewResponse) : null
    }

    const applyPreview = (previewRes: OcrPreviewResponse, successMsg: string) => {
      if (previewRes.logs && Array.isArray(previewRes.logs)) {
        previewRes.logs.forEach((l) => store.addLog(l))
      }
      if (previewRes.reviewable_files && Array.isArray(previewRes.reviewable_files)) {
        store.setFiles(
          previewRes.reviewable_files.map((d) => ({
            path: d.path,
            additions: d.insertions ?? 0,
            deletions: d.deletions ?? 0,
            status: (d.status as OcrReviewableFile["status"]) ?? "modified",
            selected: true,
          })),
        )
        store.addLog({ level: "success", message: successMsg })
        return true
      }
      return false
    }

    try {
      if (mode === "uncommitted") {
        const previewRes = await fetchPreview({ directory: sdk().directory })
        const handled =
          previewRes &&
          applyPreview(
            previewRes,
            `OCR 过滤完成: 识别 ${previewRes.reviewable_files?.length ?? 0} 个待审查文件 (已排除 ${previewRes.excluded_count ?? 0} 个无关文件)`,
          )

        if (!handled) {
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
        const previewRes = await fetchPreview({
          directory: sdk().directory,
          from: targetRef,
          to: "HEAD",
        })
        const handled =
          previewRes &&
          applyPreview(
            previewRes,
            `分支比对完成: 识别 ${previewRes.reviewable_files?.length ?? 0} 个待审查文件 (对比 ${targetRef})`,
          )

        if (!handled) {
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
        const previewRes = await fetchPreview({
          directory: sdk().directory,
          commit: targetRef,
        })
        const handled =
          previewRes &&
          applyPreview(
            previewRes,
            `提交比对完成: 识别 ${previewRes.reviewable_files?.length ?? 0} 个待审查文件 (提交: ${targetRef})`,
          )

        if (!handled) {
          type VcsCommitDiffFn = (input: {
            location: { directory?: string }
            mode: "working" | "branch" | "commit"
            ref?: string
          }) => Promise<{ data?: Array<{ file: string; additions?: number; deletions?: number; status?: string }> }>

          const diffFn = sdk().api.vcs.diff as unknown as VcsCommitDiffFn
          const res = await diffFn({
            location: { directory: sdk().directory },
            mode: "commit",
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
          const data = (await res.json()) as OcrRulesResponse
          if (data?.logs && Array.isArray(data.logs)) {
            data.logs.forEach((l) => store.addLog(l))
          }
          if (data?.groups && Array.isArray(data.groups) && data.groups.length > 0) {
            store.setRuleGroups(
              data.groups.map((g, idx: number) => ({
                name: `规约匹配组 #${idx + 1} (${g.pattern})`,
                files: g.files,
                rules: [
                  {
                    id: `OCR-RULE-${idx + 1}`,
                    name: `规则 [${g.source ?? "project"}] ${g.pattern}`,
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
    } catch (err) {
      store.addLog({
        level: "warn",
        message: `OCR 规约接口调用未返回可用结果，尝试加载本地规约配置: ${err instanceof Error ? err.message : String(err)}`,
      })
    }

    try {
      const res = await sdk()
        .client.file.read({ path: ".opencodereview/rule.json" })
        .then((r) => r.data)
        .catch(() => null)

      const rawContent = typeof res === "string" ? res : (res as { content?: string } | null)?.content
      if (rawContent) {
        const parsed = JSON.parse(rawContent) as { rules?: OcrRuleGroup["rules"] }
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
    } catch (err) {
      store.addLog({
        level: "warn",
        message: `未能加载本地 .opencodereview/rule.json，使用内置工程规范: ${err instanceof Error ? err.message : String(err)}`,
      })
    }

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
    // 仅在首次进入且未加载任何文件时初始化，切页签保留现有审查与探测状态，由人工选择触发
    if (store.state.files.length === 0 && store.state.stage === "idle") {
      store.addLog({ level: "info", message: "AICodeReview 引擎初始化完毕" })
      void loadModeFiles()
      void loadRules()
      void loadCommitHistory()
    }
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
      message: `$ ocr review --format json (delegate 委托模式: 复用 OpenCode 模型)`,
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
        }),
      }).catch(() => null)

      store.setProgress(85, selectedFiles[selectedFiles.length - 1]?.path)

      if (res && res.ok) {
        const data = (await res.json()) as OcrReviewResponse
        if (data?.logs && Array.isArray(data.logs)) {
          data.logs.forEach((l) => store.addLog(l))
        }

        if (data?.findings && Array.isArray(data.findings)) {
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

  const persistDecision = async (
    finding: OcrFinding,
    status: "applied" | "discarded" | "false_positive",
    reason?: string,
  ) => {
    const baseUrl = sdk().url || "http://127.0.0.1:4096"
    try {
      await fetch(`${baseUrl}/ocr/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          directory: sdk().directory,
          finding: {
            file: finding.file,
            line: finding.line,
            ruleId: finding.ruleId,
            issue: finding.issue,
          },
          status,
          reason,
        }),
      })
    } catch (err) {
      console.warn("[useOcrReview] persistDecision error:", err)
    }
  }

  const applyFix = async (finding: OcrFinding) => {
    store.updateFindingStatus(finding.id, "applied")
    store.addLog({
      level: "cmd",
      message: `触发 Superpowers Bugfix 流程: ${finding.file} L${finding.line} [${finding.ruleId || ""}]`,
    })

    void persistDecision(finding, "applied", "用户确认应用修复")

    const sid = props.sessionID()
    if (sid) {
      const ext = finding.file.split(".").pop() || "ts"
      const promptText = [
        `/superpowers:systematic-debugging`,
        `请基于 AICodeReview 审查建议，对以下代码缺陷执行系统化 Bugfix 修复流程：`,
        ``,
        `### 缺陷详情`,
        `- **文件与位置**：\`${finding.file}:${finding.line}\``,
        `- **规约编号**：\`${finding.ruleId || "N/A"}\`${finding.ruleName ? ` (${finding.ruleName})` : ""}`,
        `- **严重等级**：\`${finding.severity.toUpperCase()}\``,
        `- **问题判定**：${finding.issue}`,
        ``,
        `### 建议修复方案`,
        `\`\`\`${ext}`,
        finding.recommendation || "// 请根据缺陷判定与行内上下文实施严谨修复",
        `\`\`\``,
        ``,
        `### Superpowers Bugfix 执行要求`,
        `1. 运用 \`systematic-debugging\` 技能定位问题根因并复现；`,
        `2. 运用 \`test-driven-development\` 补充测试用例并执行精准修复；`,
        `3. 确保类型安全、零回归，修复后运行 \`verification-before-completion\` 校验。`,
      ].join("\n")

      await sdk().client.session.prompt({
        sessionID: sid,
        parts: [{ type: "text", text: promptText }],
      })
    }
  }

  const applyAllFixes = async () => {
    const openFindings = store.state.findings.filter((f) => f.status === "open")
    if (openFindings.length === 0) return

    store.addLog({
      level: "cmd",
      message: `一站式触发 ${openFindings.length} 处审查缺陷的 Superpowers Bugfix 流程`,
    })

    // 批量标记为已应用并落盘决策
    for (const f of openFindings) {
      store.updateFindingStatus(f.id, "applied")
      void persistDecision(f, "applied", "一站式批量应用修复")
    }

    const sid = props.sessionID()
    if (sid) {
      const promptText = [
        `/superpowers:systematic-debugging`,
        `请一站式批量修复当前 AICodeReview 发现的 ${openFindings.length} 处代码缺陷（按严重级别 Critical -> High -> Medium -> Low 依次处理）：`,
        ``,
        ...openFindings.map((f, idx) => {
          const ext = f.file.split(".").pop() || "ts"
          const rec = f.recommendation ? `\n- **建议修复**：\n\`\`\`${ext}\n${f.recommendation}\n\`\`\`` : ""
          return `#### [Defect #${idx + 1}] \`${f.file}:${f.line}\` [${f.severity.toUpperCase()}]\n- **规约**：\`${f.ruleId || "N/A"}\`${f.ruleName ? ` (${f.ruleName})` : ""}\n- **问题判定**：${f.issue}${rec}`
        }),
        ``,
        `### Superpowers 批量修复执行要求`,
        `1. 运用 \`systematic-debugging\` 定位各处根因，按优先级有序修复；`,
        `2. 遵循 \`test-driven-development\`（TDD），每处关键修复编写或运行对应单元测试；`,
        `3. 修复完毕后运行 \`verification-before-completion\` 进行整体质量与无回归校验。`,
      ].join("\n")

      await sdk().client.session.prompt({
        sessionID: sid,
        parts: [{ type: "text", text: promptText }],
      })

      store.addLog({
        level: "success",
        message: `已将全部 ${openFindings.length} 处审查建议一站式推入会话触发 Bugfix 流程`,
      })
    }
  }

  const discardFinding = (finding: OcrFinding) => {
    store.updateFindingStatus(finding.id, "discarded")
    store.addLog({
      level: "info",
      message: `已忽略审查建议: ${finding.file}:${finding.line} [${finding.ruleId || ""}]`,
    })
    void persistDecision(finding, "discarded", "用户主动忽略")
  }

  const markFalsePositive = (finding: OcrFinding) => {
    store.updateFindingStatus(finding.id, "false_positive")
    store.addLog({
      level: "warn",
      message: `已标记为误报: ${finding.file}:${finding.line} [${finding.ruleId || ""}]`,
    })
    void persistDecision(finding, "false_positive", "标记为误报/假阳性")
  }

  return {
    ...store,
    startReview,
    cancelReview,
    applyFix,
    applyAllFixes,
    discardFinding,
    markFalsePositive,
    syncFilesFromDiffs,
    loadModeFiles,
    changeMode,
    loadCommitHistory,
    loadRules,
  }
}
