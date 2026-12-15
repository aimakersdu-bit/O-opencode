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

  it("creates line comment from finding and focuses it", () => {
    const commentsList: Record<string, { id: string; selection: { start: number; end: number }; comment: string }[]> = {}
    let focused: { file: string; id: string } | null = null

    const mockComments = {
      list: (file: string) => commentsList[file] ?? [],
      add: (input: { file: string; selection: { start: number; end: number }; comment: string }) => {
        const item = { id: `cmt-${Date.now()}`, ...input }
        commentsList[input.file] = [...(commentsList[input.file] ?? []), item]
        focused = { file: input.file, id: item.id }
        return item
      },
      setFocus: (val: { file: string; id: string }) => {
        focused = val
      },
    }

    const finding: OcrFinding = {
      id: "f-1",
      file: "src/server.ts",
      line: 42,
      severity: "high",
      ruleId: "RULE-X",
      issue: "Potential memory leak",
      recommendation: "Dispose the event listener",
      status: "open",
    }

    const onViewFinding = (f: OcrFinding) => {
      const filePath = f.file
      const startLine = Math.max(1, f.line || 1)
      const existing = mockComments.list(filePath).find(
        (c) => c.selection.start === startLine && c.comment.includes(f.issue),
      )
      if (!existing) {
        const parts = [
          `[${f.severity.toUpperCase()}] ${f.ruleId ? `${f.ruleId}: ` : ""}${f.issue}`,
          f.recommendation ? `\n修复建议:\n${f.recommendation}` : "",
        ].filter(Boolean)
        mockComments.add({
          file: filePath,
          selection: { start: startLine, end: startLine },
          comment: parts.join("\n"),
        })
      } else {
        mockComments.setFocus({ file: filePath, id: existing.id })
      }
    }

    onViewFinding(finding)

    const list = mockComments.list("src/server.ts")
    expect(list.length).toBe(1)
    expect(list[0]?.selection.start).toBe(42)
    expect(list[0]?.comment).toContain("[HIGH] RULE-X: Potential memory leak")
    expect(list[0]?.comment).toContain("修复建议:\nDispose the event listener")
    expect(focused as { file: string; id: string } | null).toEqual({ file: "src/server.ts", id: list[0]!.id })

    // Clicking again should not create duplicate
    onViewFinding(finding)
    expect(mockComments.list("src/server.ts").length).toBe(1)
    expect(focused as { file: string; id: string } | null).toEqual({ file: "src/server.ts", id: list[0]!.id })
  })

  it("findCommentOrLineAnchor finds comment or line inside Pierre shadowRoot", async () => {
    const { findCommentOrLineAnchor } = await import("../helpers")

    // Setup mock shadow DOM structure mimicking Pierre
    const host = document.createElement("diffs-container")
    const shadow = host.attachShadow({ mode: "open" })

    const lineEl = document.createElement("div")
    lineEl.setAttribute("data-line", "42")
    shadow.appendChild(lineEl)

    const commentEl = document.createElement("div")
    commentEl.setAttribute("data-comment-id", "cmt-test-123")
    shadow.appendChild(commentEl)

    document.body.appendChild(host)

    try {
      // Direct comment search
      const foundComment = findCommentOrLineAnchor("cmt-test-123", 42)
      expect(foundComment).toBe(commentEl)

      // Fallback to line when comment id doesn't match
      const foundLine = findCommentOrLineAnchor("cmt-nonexistent", 42)
      expect(foundLine).toBe(lineEl)

      // Neither exists
      const notFound = findCommentOrLineAnchor("cmt-nonexistent", 999)
      expect(notFound).toBeNull()
    } finally {
      document.body.removeChild(host)
    }
  })

  it("handles log entries addition, clearing, and toggle operations", () => {
    const store = createOcrReviewStore()
    expect(store.state.logs.length).toBe(0)
    expect(store.state.isLogsOpen).toBe(false)

    store.addLog({
      level: "cmd",
      message: "$ ocr delegate preview",
      command: "ocr delegate preview --format json",
    })
    store.addLog({
      level: "success",
      message: "Preview completed in 120ms",
      durationMs: 120,
    })

    expect(store.state.logs.length).toBe(2)
    expect(store.state.logs[0]?.level).toBe("cmd")
    expect(store.state.logs[1]?.level).toBe("success")
    expect(store.state.logs[1]?.durationMs).toBe(120)

    store.toggleLogs()
    expect(store.state.isLogsOpen).toBe(true)

    store.setLogsOpen(false)
    expect(store.state.isLogsOpen).toBe(false)

    store.clearLogs()
    expect(store.state.logs.length).toBe(0)
  })

  it("persists review state by sessionID across mounts to prevent unwanted re-reviews", () => {
    const { getOrCreateOcrReviewStore, clearOcrReviewStore } = require("./ocr-review-store")
    const testSessionID = "test-session-persist-1"
    clearOcrReviewStore(testSessionID)

    const store1 = getOrCreateOcrReviewStore(testSessionID)
    store1.setStage("done")
    store1.setFindings([
      {
        id: "f-1",
        file: "src/index.ts",
        line: 10,
        severity: "critical",
        issue: "Critical bug",
        status: "open",
      },
    ])
    expect(store1.state.stage).toBe("done")
    expect(store1.state.findings.length).toBe(1)

    // Simulate switching tabs or remounting panel in same session
    const store2 = getOrCreateOcrReviewStore(testSessionID)
    expect(store2).toBe(store1)
    expect(store2.state.stage).toBe("done")
    expect(store2.state.findings[0]?.issue).toBe("Critical bug")
  })

  it("handles batch status transitions for applyAllFixes", () => {
    const store = createOcrReviewStore()
    store.setFindings([
      {
        id: "f-1",
        file: "src/a.ts",
        line: 10,
        severity: "critical",
        issue: "Secret exposed",
        recommendation: "Remove secret",
        status: "open",
      },
      {
        id: "f-2",
        file: "src/b.ts",
        line: 20,
        severity: "high",
        issue: "Unhandled exception",
        recommendation: "Add try catch",
        status: "open",
      },
      {
        id: "f-3",
        file: "src/c.ts",
        line: 30,
        severity: "low",
        issue: "Missing comment",
        status: "discarded",
      },
    ])

    // Find open findings eligible for batch fix
    const openFindings = store.state.findings.filter((f) => f.status === "open")
    expect(openFindings.length).toBe(2)

    // Mark all open as applied
    for (const f of openFindings) {
      store.updateFindingStatus(f.id, "applied")
    }

    const remainingOpen = store.state.findings.filter((f) => f.status === "open")
    expect(remainingOpen.length).toBe(0)
    expect(store.state.findings.filter((f) => f.status === "applied").length).toBe(2)
    expect(store.state.findings.filter((f) => f.status === "discarded").length).toBe(1)
  })
})


