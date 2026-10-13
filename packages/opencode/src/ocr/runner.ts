import { spawn } from "node:child_process"
import { EmbeddedOcr } from "./embedded-bin"
import type { DelegatePreviewResult, DelegateRuleResult, PreviewOptions, RuleOptions } from "./types"

function extractJson(raw: string): string {
  const start = raw.indexOf("{")
  const end = raw.lastIndexOf("}")
  if (start >= 0 && end > start) {
    return raw.slice(start, end + 1)
  }
  return raw
}

function runCommand(binPath: string, args: string[], cwd: string): Promise<string> {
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
      reject(err)
    })

    child.on("close", (code) => {
      if (code === 0) {
        resolve(stdout)
      } else {
        reject(new Error(`OCR process exited with code ${code}: ${stderr || stdout}`))
      }
    })
  })
}

export namespace OcrRunner {
  export async function runDelegatePreview(cwd: string, options?: PreviewOptions): Promise<DelegatePreviewResult> {
    const ocrBin = await EmbeddedOcr.ensureEmbeddedOcrBinary()
    const args = ["delegate", "preview", "--format", "json"]

    if (options?.from) args.push("--from", options.from)
    if (options?.to) args.push("--to", options.to)
    if (options?.commit) args.push("--commit", options.commit)
    if (options?.exclude) args.push("--exclude", options.exclude)
    if (options?.rulePath) args.push("--rule", options.rulePath)
    if (options?.background) args.push("--background", options.background)
    if (options?.backgroundFile) args.push("--background-file", options.backgroundFile)
    if (options?.maxGitProcs) args.push("--max-git-procs", String(options.maxGitProcs))

    const output = await runCommand(ocrBin, args, cwd)
    const jsonStr = extractJson(output)
    return JSON.parse(jsonStr) as DelegatePreviewResult
  }

  export async function runDelegateRule(
    cwd: string,
    files: string[],
    options?: RuleOptions,
  ): Promise<DelegateRuleResult> {
    if (!files || files.length === 0) {
      return { schema_version: "1", groups: [] }
    }

    const ocrBin = await EmbeddedOcr.ensureEmbeddedOcrBinary()
    const args = ["delegate", "rule", "--format", "json"]

    if (options?.from) args.push("--from", options.from)
    if (options?.to) args.push("--to", options.to)
    if (options?.commit) args.push("--commit", options.commit)
    if (options?.exclude) args.push("--exclude", options.exclude)
    if (options?.rulePath) args.push("--rule", options.rulePath)
    if (options?.background) args.push("--background", options.background)
    if (options?.backgroundFile) args.push("--background-file", options.backgroundFile)
    if (options?.maxGitProcs) args.push("--max-git-procs", String(options.maxGitProcs))

    args.push(...files)

    const output = await runCommand(ocrBin, args, cwd)
    const jsonStr = extractJson(output)
    return JSON.parse(jsonStr) as DelegateRuleResult
  }
}
