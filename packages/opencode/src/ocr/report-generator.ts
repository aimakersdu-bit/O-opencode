import fs from "node:fs/promises"
import path from "node:path"
import type { OcrFindingResult, ReviewRunResult } from "./types"

export namespace ReportGenerator {
  export interface GenerateOptions {
    findings: OcrFindingResult[]
    summary: ReviewRunResult["summary"]
    mode?: string
    targetRef?: string
    filesCount?: number
  }

  export function generateMarkdown(opts: GenerateOptions): string {
    const { findings, summary, mode, targetRef } = opts
    const now = new Date().toISOString().replace("T", " ").slice(0, 19)

    const verdictText =
      summary.verdict === "passed"
        ? "✅ 审查通过 (PASSED)"
        : summary.verdict === "needs_fix"
          ? "⚠️ 需改进 (NEEDS_FIX)"
          : "🚫 门禁阻断 (BLOCKED)"

    const openCount = findings.filter((f) => f.status === "open").length
    const appliedCount = findings.filter((f) => f.status === "applied").length
    const discardedCount = findings.filter((f) => f.status === "discarded").length
    const falsePositiveCount = findings.filter((f) => f.status === "false_positive").length

    const lines: string[] = [
      `# AICodeReview 审查报告`,
      ``,
      `> 自动生成于：\`${now}\` | 审查范围：\`${mode || "uncommitted"}\`${targetRef ? ` (\`${targetRef}\`)` : ""}`,
      ``,
      `## 质量综合判定`,
      ``,
      `- **综合健康得分**：\`${summary.score}\` / 100`,
      `- **质量结论**：${verdictText}`,
      `- **处置统计**：共 \`${findings.length}\` 处缺陷（待处理: \`${openCount}\` / 已应用修复: \`${appliedCount}\` / 已忽略: \`${discardedCount}\` / 误报: \`${falsePositiveCount}\`）`,
      ``,
      `### 缺陷等级分布`,
      ``,
      `| 严重程度 (Severity) | 待处理数量 | 扣分权重 |`,
      `|---|---|---|`,
      `| 🔴 严重 (Critical) | ${summary.counts.critical} | -25 分 / 项 |`,
      `| 🟠 高危 (High) | ${summary.counts.high} | -15 分 / 项 |`,
      `| 🟡 中危 (Medium) | ${summary.counts.medium} | -5 分 / 项 |`,
      `| ⚪ 低危 (Low) | ${summary.counts.low} | -2 分 / 项 |`,
      ``,
      `## 详细审查项清单`,
      ``,
    ]

    if (findings.length === 0) {
      lines.push(`> ✨ 未发现代码规约违规项，代码质量优良！`)
    } else {
      lines.push(`| 序号 | 状态 | 严重级别 | 文件位置 | 规则编号 | 核心问题 |`)
      lines.push(`|---|---|---|---|---|---|`)

      findings.forEach((f, idx) => {
        const statusLabel =
          f.status === "applied"
            ? "✅ 已应用修复"
            : f.status === "discarded"
              ? "🔘 已忽略"
              : f.status === "false_positive"
                ? "🟡 标记误报"
                : "🔴 待处理"
        lines.push(
          `| ${idx + 1} | ${statusLabel} | \`${f.severity.toUpperCase()}\` | \`${f.file}:${f.line}\` | \`${f.ruleId || "-"}\` | ${f.issue.replace(/\|/g, "\\|")} |`,
        )
      })

      lines.push(``, `---`, ``, `### 缺陷修复建议详情`, ``)

      findings.forEach((f, idx) => {
        lines.push(`#### [Issue #${idx + 1}] ${f.file}:${f.line} [${f.severity.toUpperCase()}]`)
        lines.push(`- **规约**：\`${f.ruleId || "N/A"}\` (${f.ruleName || "未命名规约"})`)
        lines.push(`- **状态**：\`${f.status || "open"}\``)
        lines.push(`- **问题描述**：${f.issue}`)
        if (f.recommendation) {
          lines.push(``, `**修复建议**：`, `\`\`\``, f.recommendation, `\`\`\``)
        }
        lines.push(``)
      })
    }

    return lines.join("\n")
  }

  export async function writeReport(cwd: string, opts: GenerateOptions): Promise<{ reportPath: string; latestPath: string }> {
    const ocrDir = path.join(cwd, ".opencodereview")
    const reportsDir = path.join(ocrDir, "reports")
    await fs.mkdir(reportsDir, { recursive: true })

    const content = generateMarkdown(opts)
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-")
    const reportPath = path.join(reportsDir, `review-${timestamp}.md`)
    const latestPath = path.join(ocrDir, "latest-review.md")

    await fs.writeFile(reportPath, content, "utf-8")
    await fs.writeFile(latestPath, content, "utf-8")

    return { reportPath, latestPath }
  }
}
