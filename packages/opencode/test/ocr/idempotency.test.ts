import { describe, expect, it } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import os from "node:os"
import { OcrRunner } from "../../src/ocr/runner"
import { ReportGenerator } from "../../src/ocr/report-generator"
import type { OcrFindingResult } from "../../src/ocr/types"

describe("OCR Idempotency and Report Generation", () => {
  it("generates markdown report accurately", () => {
    const findings: OcrFindingResult[] = [
      {
        id: "f-1",
        file: "src/main.ts",
        line: 12,
        ruleId: "SEC-001",
        ruleName: "凭据保护",
        severity: "critical",
        issue: "Hardcoded secret key",
        recommendation: "Use process.env",
        status: "open",
      },
      {
        id: "f-2",
        file: "src/utils.ts",
        line: 25,
        ruleId: "QUAL-003",
        ruleName: "类型安全",
        severity: "medium",
        issue: "Implicit any type",
        status: "applied",
      },
    ]

    const md = ReportGenerator.generateMarkdown({
      findings,
      summary: {
        score: 75,
        verdict: "blocked",
        counts: { critical: 1, high: 0, medium: 1, low: 0 },
      },
      mode: "branch",
      targetRef: "dev",
    })

    expect(md).toContain("# AICodeReview 审查报告")
    expect(md).toContain("门禁阻断")
    expect(md).toContain("SEC-001")
    expect(md).toContain("Hardcoded secret key")
    expect(md).toContain("已应用修复")
    expect(md).toContain("待处理")
  })

  it("persists decisions and applies idempotency on repeated review", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ocr-idempotency-test-"))
    try {
      const finding: OcrFindingResult = {
        id: "test-finding-1",
        file: "src/auth.ts",
        line: 45,
        ruleId: "SEC-002",
        ruleName: "弱哈希算法",
        severity: "high",
        issue: "使用 MD5 散列密码",
        recommendation: "使用 argon2 或 bcrypt",
        status: "open",
      }

      // Save a decision (user clicked 误报)
      await OcrRunner.saveDecision(tmpDir, finding, "false_positive", "测试环境假阳性")

      // Check decisions.json exists
      const decisionsPath = path.join(tmpDir, ".opencodereview", "decisions.json")
      const exists = await fs.exists(decisionsPath)
      expect(exists).toBe(true)

      const decisions = await OcrRunner.loadDecisions(tmpDir)
      const fp = OcrRunner.computeFingerprint(finding)
      expect(decisions[fp]).toBeDefined()
      expect(decisions[fp]?.status).toBe("false_positive")
      expect(decisions[fp]?.reason).toBe("测试环境假阳性")

      // Verify idempotency resolution
      const rawFindings: OcrFindingResult[] = [{ ...finding }]
      const processed = OcrRunner.applyDecisions(rawFindings, decisions)
      expect(processed[0]?.status).toBe("false_positive")

      // Verify that markdown report is saved
      const reportPath = path.join(tmpDir, ".opencodereview", "latest-review.md")
      await ReportGenerator.writeReport(tmpDir, {
        findings: processed,
        summary: {
          score: 100,
          verdict: "passed",
          counts: { critical: 0, high: 0, medium: 0, low: 0 },
        },
      })
      const reportContent = await fs.readFile(reportPath, "utf-8")
      expect(reportContent).toContain("AICodeReview 审查报告")
      expect(reportContent).toContain("标记误报")
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true })
    }
  })
})
