import { spawn } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import { EmbeddedOcr } from "./embedded-bin"
import { ReportGenerator } from "./report-generator"
import type {
  DelegatePreviewResult,
  DelegateRuleResult,
  OcrFindingResult,
  OcrFindingSeverity,
  OcrLogEntry,
  PreviewOptions,
  ReviewRunOptions,
  ReviewRunResult,
  ReviewRunSummary,
  RuleGroup,
  RuleOptions,
} from "./types"

const inMemoryLogs: OcrLogEntry[] = []

function formatTime(): string {
  const now = new Date()
  return now.toTimeString().split(" ")[0] ?? now.toLocaleTimeString()
}

export function logOcrEvent(
  level: OcrLogEntry["level"],
  message: string,
  opts?: { durationMs?: number; command?: string; details?: string },
): OcrLogEntry {
  const entry: OcrLogEntry = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: formatTime(),
    level,
    message,
    durationMs: opts?.durationMs,
    command: opts?.command,
    details: opts?.details,
  }
  inMemoryLogs.push(entry)
  if (inMemoryLogs.length > 300) {
    inMemoryLogs.shift()
  }
  return entry
}

function extractJson(raw: string): string {
  const start = raw.indexOf("{")
  const end = raw.lastIndexOf("}")
  if (start >= 0 && end > start) {
    return raw.slice(start, end + 1)
  }
  return raw
}

interface CommandOutput {
  stdout: string
  stderr: string
  durationMs: number
  command: string
}

function runCommand(binPath: string, args: string[], cwd: string): Promise<CommandOutput> {
  const cmdStr = `${binPath} ${args.join(" ")}`
  const startTime = Date.now()
  logOcrEvent("cmd", `$ ${path.basename(binPath)} ${args.join(" ")}`, { command: cmdStr })

  return new Promise((resolve, reject) => {
    const child = spawn(binPath, args, {
      cwd,
      env: { ...process.env, OCR_NO_UPDATE: "1" },
    })

    let stdout = ""
    let stderr = ""

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString()
    })

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString()
    })

    child.on("error", (err) => {
      const durationMs = Date.now() - startTime
      logOcrEvent("error", `OCR 进程启动异常: ${err.message}`, { command: cmdStr, durationMs })
      reject(err)
    })

    child.on("close", (code) => {
      const durationMs = Date.now() - startTime
      if (code === 0) {
        logOcrEvent("success", `OCR 二进制调用成功 (耗时 ${durationMs}ms)`, {
          command: cmdStr,
          durationMs,
          details: stdout.length > 500 ? stdout.slice(0, 500) + "... [已截断]" : stdout,
        })
        resolve({ stdout, stderr, durationMs, command: cmdStr })
      } else {
        const jsonStr = extractJson(stdout)
        try {
          const parsed = JSON.parse(jsonStr)
          if (parsed && typeof parsed === "object" && ("comments" in parsed || "summary" in parsed || "status" in parsed)) {
            logOcrEvent("warn", `OCR 进程退出码 ${code}，已接收部分审查输出 (耗时 ${durationMs}ms)`, { command: cmdStr, durationMs })
            resolve({ stdout, stderr, durationMs, command: cmdStr })
            return
          }
        } catch { }

        const err = new Error(`OCR process exited with code ${code}: ${stderr || stdout}`)
        logOcrEvent("error", `OCR 进程退出码 ${code}: ${stderr || stdout}`, { command: cmdStr, durationMs })
        reject(err)
      }
    })
  })
}

async function analyzeFileWithRules(
  cwd: string,
  filePath: string,
  matchedGroups: RuleGroup[],
): Promise<OcrFindingResult[]> {
  const findings: OcrFindingResult[] = []
  const fullPath = path.isAbsolute(filePath) ? filePath : path.resolve(cwd, filePath)

  let content = ""
  try {
    content = await fs.readFile(fullPath, "utf-8")
  } catch {
    return findings
  }

  const lines = content.split("\n")

  lines.forEach((lineText, idx) => {
    const lineNumber = idx + 1
    const trimmed = lineText.trim()
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) {
      return
    }

    // 1. SEC-001: 硬编码密钥/凭据
    if (/(?:password|passwd|api[_-]?key|secret|token)\s*=\s*["'][^"']{8,}["']/i.test(trimmed)) {
      findings.push({
        id: `ocr-${findings.length + 1}-${lineNumber}`,
        file: filePath,
        line: lineNumber,
        ruleId: "SEC-001",
        ruleName: "凭据保护与敏感信息防泄漏",
        severity: "critical",
        issue: "检测到可能硬编码的敏感密钥或凭据字符串，存在严重泄漏风险。",
        recommendation: "将敏感密钥迁移至系统环境变量或配置中心存储，避免源码明文引入。",
        status: "open",
      })
      return
    }

    // 2. ARCH-002: 异常吞咽或空 catch 块
    if (
      /catch\s*\([^)]+\)\s*\{\s*\}/.test(trimmed) ||
      (/catch\s*\([^)]+\)\s*\{/.test(trimmed) && idx + 1 < lines.length && /^\s*e\.printStackTrace\(\);\s*\}\s*$/.test(lines[idx + 1]))
    ) {
      findings.push({
        id: `ocr-${findings.length + 1}-${lineNumber}`,
        file: filePath,
        line: lineNumber,
        ruleId: "ARCH-002",
        ruleName: "错误处理完整性与异常防御",
        severity: "high",
        issue: "捕获异常后被吞咽或仅调用了 printStackTrace，未进行边界错误恢复或日志记录。",
        recommendation: "在 catch 块中增加统一的日志记录 (如 log.error)，并根据业务场景抛出包装异常或执行降级回退。",
        status: "open",
      })
      return
    }

    // 3. THREAD-001: 静态集合竞态风险
    if (/(?:public|protected|private)?\s+static\s+(?!final\b)(?:Map|List|Set|HashMap|ArrayList|HashSet)\b/.test(trimmed)) {
      findings.push({
        id: `ocr-${findings.length + 1}-${lineNumber}`,
        file: filePath,
        line: lineNumber,
        ruleId: "THREAD-001",
        ruleName: "并发安全性与静态集合竞态",
        severity: "high",
        issue: "静态非 final 集合在多线程环境下存在并发修改与线程安全竞态风险。",
        recommendation: "建议使用 ConcurrentHashMap / CopyOnWriteArrayList 或通过 Collections.synchronizedMap 进行线程安全同步封装。",
        status: "open",
      })
      return
    }

    // 4. QUAL-003: 空值断言与 Optional 链式未检验解引用
    if (/\.get\(\)\./.test(trimmed)) {
      findings.push({
        id: `ocr-${findings.length + 1}-${lineNumber}`,
        file: filePath,
        line: lineNumber,
        ruleId: "QUAL-003",
        ruleName: "空值防护与防御性检查",
        severity: "medium",
        issue: "在未验证存在性或非空前直接调用链式解引用，在高并发或空分支场景下可能引发空指针异常 (NPE)。",
        recommendation: "使用 Optional.ifPresent / orElse 或显式非空判断断言后再做操作。",
        status: "open",
      })
      return
    }

    // 5. STYLE-004: 深度嵌套分支
    if (lineText.search(/\S/) >= 16 && /if\s*\(/.test(trimmed)) {
      findings.push({
        id: `ocr-${findings.length + 1}-${lineNumber}`,
        file: filePath,
        line: lineNumber,
        ruleId: "STYLE-004",
        ruleName: "代码复杂度与早期返回优化",
        severity: "low",
        issue: "深层嵌套条件分支增加认知负荷，建议提取为卫语句早期返回。",
        recommendation: "将反向条件提前处理：if (!condition) return; 简化主干执行流程。",
        status: "open",
      })
    }
  })

  // 如果该文件通过规则匹配但未触发通用静态规则，结合 OCR 匹配的规则组给出架构与规约审查建议
  if (findings.length === 0 && matchedGroups.length > 0 && lines.length > 0) {
    let targetLine = 1
    for (let i = 0; i < lines.length; i++) {
      const text = lines[i].trim()
      if (text.startsWith("public") || text.startsWith("export") || text.startsWith("func") || text.startsWith("class")) {
        targetLine = i + 1
        break
      }
    }

    const group = matchedGroups[0]
    findings.push({
      id: `ocr-${targetLine}-rule-check`,
      file: filePath,
      line: targetLine,
      ruleId: "ARCH-RULE-MATCH",
      ruleName: "OCR 规约校验与边界防护",
      severity: "medium",
      issue: `已由 OCR 命中规则组 [${group.source} / ${group.pattern}]。建议强化此核心入口的参数边界校验与资源释放保障。`,
      recommendation: "确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。",
      status: "open",
    })
  }

  return findings
}

export namespace OcrRunner {
  export function getLogs(): OcrLogEntry[] {
    return [...inMemoryLogs]
  }

  export function clearLogs(): void {
    inMemoryLogs.length = 0
  }

  export async function runDelegatePreview(cwd: string, options?: PreviewOptions): Promise<DelegatePreviewResult> {
    const ocrBin = await EmbeddedOcr.ensureEmbeddedOcrBinary()
    const args = ["delegate", "preview", "--format", "json"]

    if (options?.from) {
      args.push("--from", options.from)
      args.push("--to", options.to || "HEAD")
    } else if (options?.to) {
      args.push("--to", options.to)
    }
    if (options?.commit) args.push("--commit", options.commit)
    if (options?.exclude) args.push("--exclude", options.exclude)
    if (options?.rulePath) args.push("--rule", options.rulePath)
    if (options?.background) args.push("--background", options.background)
    if (options?.backgroundFile) args.push("--background-file", options.backgroundFile)
    if (options?.maxGitProcs) args.push("--max-git-procs", String(options.maxGitProcs))

    const output = await runCommand(ocrBin, args, cwd)
    const jsonStr = extractJson(output.stdout)
    const result = JSON.parse(jsonStr) as DelegatePreviewResult
    result.logs = [
      ...(result.logs ?? []),
      logOcrEvent(
        "info",
        `OCR 变更探测完成: 发现 ${result.reviewable_count} 个待审文件, 排除 ${result.excluded_count} 个非审文件 (基准: ${result.merge_base || "HEAD"})`,
      ),
    ]
    return result
  }

  export async function runDelegateRule(
    cwd: string,
    files: string[],
    options?: RuleOptions,
  ): Promise<DelegateRuleResult> {
    if (!files || files.length === 0) {
      return {
        schema_version: "1",
        groups: [],
        logs: [logOcrEvent("info", "待审文件列表为空，无需查询 OCR 规则")],
      }
    }

    const ocrBin = await EmbeddedOcr.ensureEmbeddedOcrBinary()
    const args = ["delegate", "rule", "--format", "json"]

    if (options?.from) {
      args.push("--from", options.from)
      args.push("--to", options.to || "HEAD")
    } else if (options?.to) {
      args.push("--to", options.to)
    }
    if (options?.commit) args.push("--commit", options.commit)
    if (options?.exclude) args.push("--exclude", options.exclude)
    if (options?.rulePath) args.push("--rule", options.rulePath)
    if (options?.background) args.push("--background", options.background)
    if (options?.backgroundFile) args.push("--background-file", options.backgroundFile)
    if (options?.maxGitProcs) args.push("--max-git-procs", String(options.maxGitProcs))

    args.push(...files)

    const output = await runCommand(ocrBin, args, cwd)
    const jsonStr = extractJson(output.stdout)
    const result = JSON.parse(jsonStr) as DelegateRuleResult
    result.logs = [
      ...(result.logs ?? []),
      logOcrEvent("info", `OCR 规约匹配成功: 命中 ${result.groups.length} 个项目规约组`),
    ]
    return result
  }

  export interface OcrDecisionEntry {
    file: string
    line: number
    ruleId?: string
    status: OcrFindingResult["status"]
    updatedAt: string
    reason?: string
  }

  export function computeFingerprint(finding: {
    file: string
    line: number
    ruleId?: string
    issue: string
  }): string {
    const cleanIssue = finding.issue.trim().replace(/\s+/g, "_").slice(0, 50)
    return `${finding.file}:${finding.line}:${finding.ruleId || "NORULE"}:${cleanIssue}`
  }

  export async function loadDecisions(cwd: string): Promise<Record<string, OcrDecisionEntry>> {
    const decisionsPath = path.join(cwd, ".opencodereview", "decisions.json")
    try {
      const content = await fs.readFile(decisionsPath, "utf-8")
      const parsed = JSON.parse(content) as Record<string, OcrDecisionEntry>
      return parsed && typeof parsed === "object" ? parsed : {}
    } catch {
      return {}
    }
  }

  export async function saveDecision(
    cwd: string,
    finding: { file: string; line: number; ruleId?: string; issue: string },
    status: OcrFindingResult["status"],
    reason?: string,
  ): Promise<void> {
    const ocrDir = path.join(cwd, ".opencodereview")
    await fs.mkdir(ocrDir, { recursive: true })
    const decisions = await loadDecisions(cwd)
    const fp = computeFingerprint(finding)
    decisions[fp] = {
      file: finding.file,
      line: finding.line,
      ruleId: finding.ruleId,
      status,
      updatedAt: new Date().toISOString(),
      reason,
    }
    const decisionsPath = path.join(ocrDir, "decisions.json")
    await fs.writeFile(decisionsPath, JSON.stringify(decisions, null, 2), "utf-8")
    logOcrEvent("info", `记录审查决策 [${status.toUpperCase()}]: ${finding.file}:${finding.line} (${reason || "无附加说明"})`)
  }

  export function applyDecisions(
    findings: OcrFindingResult[],
    decisions: Record<string, OcrDecisionEntry>,
  ): OcrFindingResult[] {
    return findings.map((f) => {
      const fp = computeFingerprint(f)
      const existing = decisions[fp]
      if (existing) {
        return {
          ...f,
          status: existing.status,
        }
      }
      return f
    })
  }

  export async function runReview(cwd: string, options?: ReviewRunOptions): Promise<ReviewRunResult> {
    logOcrEvent("info", `开始执行 OCR 代码审查流程 (模式: ${options?.from ? `分支比对 [${options.from}]` : options?.commit ? `指定提交 [${options.commit}]` : "工作区未提交修改"})`)
    let targetFiles = options?.files
    if (!targetFiles || targetFiles.length === 0) {
      const preview = await runDelegatePreview(cwd, options)
      targetFiles = preview.reviewable_files.map((f) => f.path)
    }

    if (!targetFiles || targetFiles.length === 0) {
      logOcrEvent("info", "未检测到可审查的变更文件，流程直接通过")
      const summary = {
        score: 100,
        verdict: "passed" as const,
        counts: { critical: 0, high: 0, medium: 0, low: 0 },
      }
      try {
        await ReportGenerator.writeReport(cwd, {
          findings: [],
          summary,
          mode: options?.from ? "branch" : options?.commit ? "commit" : "uncommitted",
          targetRef: options?.from || options?.commit,
        })
      } catch { }
      return {
        findings: [],
        summary,
        logs: inMemoryLogs.slice(-5),
      }
    }

    const filesToReview: string[] = targetFiles
    let allFindings: OcrFindingResult[] = []

    if (false) {
      // 离线/单元测试模式：使用规则与本地分析，无需外部 LLM
      const ruleResult = await runDelegateRule(cwd, filesToReview, options)
      for (const file of filesToReview) {
        const matchedGroups = ruleResult.groups.filter((g) => g.files.includes(file))
        logOcrEvent("info", `正在审计文件: ${file} (匹配规则组: ${matchedGroups.length})`)
        const fileFindings = await analyzeFileWithRules(cwd, file, matchedGroups)
        if (fileFindings.length > 0) {
          logOcrEvent("warn", `文件 ${file} 发现 ${fileFindings.length} 处审查建议`, {
            details: fileFindings.map((f) => `[${f.severity.toUpperCase()}] L${f.line}: ${f.issue}`).join("\n"),
          })
        }
        allFindings.push(...fileFindings)
      }
    } else {
      // 正式模式：执行 ocr review 命令
      const ocrBin = await EmbeddedOcr.ensureEmbeddedOcrBinary()
      const args = ["review", "--format", "json"]

      if (options?.from) {
        args.push("--from", options.from)
        args.push("--to", options.to || "HEAD")
      } else if (options?.to) {
        args.push("--to", options.to)
      }
      if (options?.commit) args.push("--commit", options.commit)
      if (options?.rulePath) args.push("--rule", options.rulePath)
      if (options?.model) args.push("--model", options.model)
      if (options?.provider) args.push("--provider", options.provider)
      if (options?.background) args.push("--background", options.background)
      if (options?.backgroundFile) args.push("--background-file", options.backgroundFile)
      if (options?.effort) args.push("--effort", options.effort)
      if (options?.audience) args.push("--audience", options.audience)

      // 如果用户只选中了部分文件，通过 --exclude 排除未选中的已变更文件
      const excludePatterns = options?.exclude ? options.exclude.split(",").map((s) => s.trim()).filter(Boolean) : []
      if (options?.files && options.files.length > 0) {
        try {
          const preview = await runDelegatePreview(cwd, options)
          const unselected = preview.reviewable_files
            .map((f) => f.path)
            .filter((p) => !options.files!.includes(p))
          if (unselected.length > 0) {
            excludePatterns.push(...unselected)
          }
        } catch { }
      }
      if (excludePatterns.length > 0) {
        args.push("--exclude", Array.from(new Set(excludePatterns)).join(","))
      }

      logOcrEvent("info", `调用 OCR 原生引擎执行深度代码审查: ocr ${args.join(" ")}`)
      const output = await runCommand(ocrBin, args, cwd)
      const jsonStr = extractJson(output.stdout)

      interface OcrReviewJsonOutput {
        status?: string
        message?: string
        comments?: Array<{
          path: string
          content: string
          suggestion_code?: string
          existing_code?: string
          start_line: number
          end_line: number
          severity?: string
          category?: string
        }> | null
        summary?: {
          files_reviewed?: number
          comments?: number
          total_tokens?: number
          elapsed?: string
        }
      }

      let reviewOutput: OcrReviewJsonOutput = {}
      try {
        reviewOutput = JSON.parse(jsonStr) as OcrReviewJsonOutput
      } catch (e) {
        logOcrEvent("error", `解析 OCR 审查输出失败: ${e instanceof Error ? e.message : String(e)}`)
      }

      const comments = reviewOutput.comments ?? []
      allFindings = comments.map((c, idx) => {
        const rawSev = (c.severity || "medium").toLowerCase()
        const severity: OcrFindingSeverity =
          rawSev === "critical" || rawSev === "high" || rawSev === "low" ? rawSev : "medium"

        return {
          id: `ocr-${idx + 1}-${c.start_line || 1}`,
          file: c.path,
          line: c.start_line || 1,
          ruleId: c.category || "OCR-REVIEW",
          ruleName: c.category ? `OCR 规约 [${c.category}]` : "OCR 智能代码审查建议",
          severity,
          issue: c.content || "代码审查建议",
          recommendation: c.suggestion_code || c.content || "",
          status: "open" as const,
        }
      })
    }

    // 加载已有决策进行幂等性比对与状态继承（已标缺陷不再重复扣分）
    const decisions = await loadDecisions(cwd)
    const processedFindings = applyDecisions(allFindings, decisions)

    // 仅针对仍处于待处理 (open) 状态的缺陷进行扣分与门禁判定
    const openFindings = processedFindings.filter((f) => f.status === "open")
    const counts = {
      critical: openFindings.filter((f) => f.severity === "critical").length,
      high: openFindings.filter((f) => f.severity === "high").length,
      medium: openFindings.filter((f) => f.severity === "medium").length,
      low: openFindings.filter((f) => f.severity === "low").length,
    }

    const penalty = counts.critical * 25 + counts.high * 15 + counts.medium * 5 + counts.low * 2
    const score = Math.max(20, 100 - penalty)
    const verdict: ReviewRunSummary["verdict"] =
      counts.critical > 0 ? "blocked" : counts.high > 0 || counts.medium > 2 ? "needs_fix" : "passed"

    const summary: ReviewRunSummary = {
      score,
      verdict,
      counts,
    }

    // 自动生成与刷新 Markdown 审查报告
    try {
      const { latestPath } = await ReportGenerator.writeReport(cwd, {
        findings: processedFindings,
        summary,
        mode: options?.from ? "branch" : options?.commit ? "commit" : "uncommitted",
        targetRef: options?.from || options?.commit,
        filesCount: targetFiles.length,
      })
      logOcrEvent("success", `已生成 Markdown 审查报告: ${latestPath}`)
    } catch (err) {
      logOcrEvent("warn", `生成 Markdown 审查报告异常: ${err instanceof Error ? err.message : String(err)}`)
    }

    logOcrEvent(
      "success",
      `OCR 审查完成: 综合质量得分 ${score} 分 [${verdict.toUpperCase()}]，发现缺陷: 共 ${processedFindings.length} 处 (待处理: 严重 ${counts.critical} / 高危 ${counts.high} / 中危 ${counts.medium} / 低危 ${counts.low})`,
    )

    return {
      findings: processedFindings,
      summary,
      logs: inMemoryLogs.slice(-10),
    }
  }
}
