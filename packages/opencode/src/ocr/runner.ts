import { spawn } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import { EmbeddedOcr } from "./embedded-bin"
import type {
  DelegatePreviewResult,
  DelegateRuleResult,
  OcrFindingResult,
  OcrLogEntry,
  PreviewOptions,
  ReviewRunOptions,
  ReviewRunResult,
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
      logOcrEvent("info", `OCR 规约匹配成功: 命中 ${result.groups.length} 个项目规约组`),
    ]
    return result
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
      return {
        findings: [],
        summary: {
          score: 100,
          verdict: "passed",
          counts: { critical: 0, high: 0, medium: 0, low: 0 },
        },
        logs: inMemoryLogs.slice(-5),
      }
    }

    logOcrEvent("info", `待审查文件清单: ${targetFiles.length} 个文件`, { details: targetFiles.join("\n") })

    // 调用真实 OCR 二进制解析对应的规约组 (无需 LLM 连接)
    const ruleResult = await runDelegateRule(cwd, targetFiles, options)

    const allFindings: OcrFindingResult[] = []
    for (const file of targetFiles) {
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

    const counts = {
      critical: allFindings.filter((f) => f.severity === "critical").length,
      high: allFindings.filter((f) => f.severity === "high").length,
      medium: allFindings.filter((f) => f.severity === "medium").length,
      low: allFindings.filter((f) => f.severity === "low").length,
    }

    const penalty = counts.critical * 25 + counts.high * 15 + counts.medium * 5 + counts.low * 2
    const score = Math.max(20, 100 - penalty)
    const verdict =
      counts.critical > 0 ? "blocked" : counts.high > 0 || counts.medium > 2 ? "needs_fix" : "passed"

    logOcrEvent("success", `OCR 审查完成: 综合质量得分 ${score} 分 [${verdict.toUpperCase()}]，发现缺陷: 严重 ${counts.critical} / 高危 ${counts.high} / 中危 ${counts.medium} / 低危 ${counts.low}`)

    return {
      findings: allFindings,
      summary: {
        score,
        verdict,
        counts,
      },
      logs: inMemoryLogs.slice(-10),
    }
  }
}
