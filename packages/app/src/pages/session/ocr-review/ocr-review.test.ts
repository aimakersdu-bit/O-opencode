import { describe, expect, it } from "bun:test"
import { createOcrReviewStore } from "./ocr-review-store"
import type { OcrFinding } from "./types"

describe("OcrReviewStore", () => {
  it("initializes in idle stage with uncommitted mode", () => {
    const store = createOcrReviewStore()
    expect(store.state.stage).toBe("idle")
    expect(store.state.mode).toBe("uncommitted")
    expect(store.state.files.length).toBe(0)
    expect(store.state.findings.length).toBe(0)
  })

  it("handles file selection toggling", () => {
    const store = createOcrReviewStore()
    store.setFiles([
      { path: "src/main.ts", additions: 10, deletions: 2, status: "modified", selected: true },
      { path: "src/utils.ts", additions: 5, deletions: 0, status: "added", selected: true },
    ])

    expect(store.state.files[0]?.selected).toBe(true)
    store.toggleFile("src/main.ts")
    expect(store.state.files[0]?.selected).toBe(false)
    expect(store.state.files[1]?.selected).toBe(true)

    store.setAllFilesSelected(true)
    expect(store.state.files[0]?.selected).toBe(true)
    expect(store.state.files[1]?.selected).toBe(true)
  })

  it("computes review summary and deduction scores correctly", () => {
    const store = createOcrReviewStore()
    store.setFiles([
      { path: "src/main.ts", additions: 10, deletions: 2, status: "modified", selected: true },
    ])

    const findings: OcrFinding[] = [
      {
        id: "1",
        file: "src/main.ts",
        line: 12,
        ruleId: "SEC-001",
        severity: "critical",
        issue: "Hardcoded secret detected",
        status: "open",
      },
      {
        id: "2",
        file: "src/main.ts",
        line: 30,
        ruleId: "QUAL-003",
        severity: "medium",
        issue: "Implicit any type",
        status: "open",
      },
    ]

    store.setFindings(findings)
    expect(store.state.summary).not.toBeNull()
    expect(store.state.summary?.counts.critical).toBe(1)
    expect(store.state.summary?.counts.medium).toBe(1)
    // 100 - (1 * 25 + 1 * 5) = 70
    expect(store.state.summary?.score).toBe(70)
    expect(store.state.summary?.verdict).toBe("blocked")
  })

  it("updates finding resolution status", () => {
    const store = createOcrReviewStore()
    const findings: OcrFinding[] = [
      {
        id: "f-1",
        file: "src/index.ts",
        line: 5,
        severity: "high",
        issue: "Missing error handling",
        status: "open",
      },
    ]

    store.setFindings(findings)
    expect(store.state.findings[0]?.status).toBe("open")

    store.updateFindingStatus("f-1", "applied")
    expect(store.state.findings[0]?.status).toBe("applied")
  })

  it("handles mode switching, customRef and branch info", () => {
    const store = createOcrReviewStore()
    expect(store.state.mode).toBe("uncommitted")

    store.setMode("branch")
    expect(store.state.mode).toBe("branch")

    store.setBranchInfo("feature/ocr-test", "dev")
    expect(store.state.currentBranch).toBe("feature/ocr-test")
    expect(store.state.defaultBranch).toBe("dev")

    store.setCustomRef("main")
    expect(store.state.customRef).toBe("main")

    store.setMode("commit")
    expect(store.state.mode).toBe("commit")
    store.setCustomRef("HEAD~2")
    expect(store.state.customRef).toBe("HEAD~2")

    store.setCommits([
      {
        hash: "1234567890abcdef",
        shortHash: "1234567",
        message: "feat: test commit",
        author: "tester",
        time: "5 minutes ago",
      },
    ])
    expect(store.state.commits.length).toBe(1)
    expect(store.state.commits[0]?.shortHash).toBe("1234567")
  })
})
