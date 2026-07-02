import { describe, expect, test } from "bun:test"
import { CodeUsage } from "@/analytics/code-usage"

describe("CodeUsage line counting", () => {
  test("counts comments and blank lines inside regular code blocks", () => {
    expect(
      CodeUsage.codeBlockLineStats(`
\`\`\`ts
const a = 1

// keep this comment
const b = 2
\`\`\`
`),
    ).toEqual({
      additions: 4,
      deletions: 0,
      generatedLines: 4,
    })
  })

  test("counts additions and deletions in diff blocks", () => {
    expect(
      CodeUsage.codeBlockLineStats(`
\`\`\`diff
--- a/file.ts
+++ b/file.ts
-const oldName = 1
+const newName = 1
 context()
-removeMe()
+addMe()
\`\`\`
`),
    ).toEqual({
      additions: 2,
      deletions: 2,
      generatedLines: 4,
    })
  })

  test("counts unlabeled code blocks when the content looks like code", () => {
    expect(
      CodeUsage.codeBlockLineStats(`
\`\`\`
function run() {
  return true
}
\`\`\`
`),
    ).toEqual({
      additions: 3,
      deletions: 0,
      generatedLines: 3,
    })
  })

  test("does not count plain text code fences", () => {
    expect(
      CodeUsage.codeBlockLineStats(`
\`\`\`
this is just an explanation
with no code syntax
\`\`\`
`),
    ).toEqual({
      additions: 0,
      deletions: 0,
      generatedLines: 0,
    })
  })
})
