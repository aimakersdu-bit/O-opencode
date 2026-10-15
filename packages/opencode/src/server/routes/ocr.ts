import fs from "node:fs/promises"
import path from "node:path"
import { Effect } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/unstable/http"
import { OcrRunner } from "@/ocr/runner"

export const ocrRoutes = HttpRouter.use((router) =>
  Effect.gen(function* () {
    yield* router.add("POST", "/ocr/preview", (request) =>
      Effect.gen(function* () {
        const body = yield* request.json.pipe(Effect.catch(() => Effect.succeed({})))
        const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>
        const directory = typeof input.directory === "string" ? input.directory : process.cwd()
        const result = yield* Effect.tryPromise({
          try: () =>
            OcrRunner.runDelegatePreview(directory, {
              from: typeof input.from === "string" ? input.from : undefined,
              to: typeof input.to === "string" ? input.to : undefined,
              commit: typeof input.commit === "string" ? input.commit : undefined,
              exclude: typeof input.exclude === "string" ? input.exclude : undefined,
            }),
          catch: (err) => (err instanceof Error ? err : new Error(String(err))),
        })
        return HttpServerResponse.jsonUnsafe(result)
      }),
    )

    yield* router.add("POST", "/ocr/rules", (request) =>
      Effect.gen(function* () {
        const body = yield* request.json.pipe(Effect.catch(() => Effect.succeed({})))
        const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>
        const directory = typeof input.directory === "string" ? input.directory : process.cwd()
        const files = Array.isArray(input.files) ? (input.files as string[]) : []
        const result = yield* Effect.tryPromise({
          try: () =>
            OcrRunner.runDelegateRule(directory, files, {
              from: typeof input.from === "string" ? input.from : undefined,
              to: typeof input.to === "string" ? input.to : undefined,
              commit: typeof input.commit === "string" ? input.commit : undefined,
              exclude: typeof input.exclude === "string" ? input.exclude : undefined,
            }),
          catch: (err) => (err instanceof Error ? err : new Error(String(err))),
        })
        return HttpServerResponse.jsonUnsafe(result)
      }),
    )

    yield* router.add("POST", "/ocr/review", (request) =>
      Effect.gen(function* () {
        const body = yield* request.json.pipe(Effect.catch(() => Effect.succeed({})))
        const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>
        const directory = typeof input.directory === "string" ? input.directory : process.cwd()
        const files = Array.isArray(input.files) ? (input.files as string[]) : undefined
        const result = yield* Effect.tryPromise({
          try: () =>
            OcrRunner.runReview(directory, {
              from: typeof input.from === "string" ? input.from : undefined,
              to: typeof input.to === "string" ? input.to : undefined,
              commit: typeof input.commit === "string" ? input.commit : undefined,
              exclude: typeof input.exclude === "string" ? input.exclude : undefined,
              model: typeof input.model === "string" ? input.model : undefined,
              provider: typeof input.provider === "string" ? input.provider : undefined,
              rulePath: typeof input.rulePath === "string" ? input.rulePath : undefined,
              effort: typeof input.effort === "string" ? input.effort : undefined,
              audience: typeof input.audience === "string" ? input.audience : undefined,
              background: typeof input.background === "string" ? input.background : undefined,
              files,
              testMode: typeof input.testMode === "boolean" ? input.testMode : undefined,
            }),
          catch: (err) => (err instanceof Error ? err : new Error(String(err))),
        })
        return HttpServerResponse.jsonUnsafe(result)
      }),
    )

    yield* router.add("GET", "/ocr/logs", () =>
      Effect.succeed(HttpServerResponse.jsonUnsafe({ logs: OcrRunner.getLogs() })),
    )

    yield* router.add("POST", "/ocr/logs/clear", () =>
      Effect.succeed(
        HttpServerResponse.jsonUnsafe({
          success: (OcrRunner.clearLogs(), true),
          logs: [],
        }),
      ),
    )

    yield* router.add("POST", "/ocr/decision", (request) =>
      Effect.gen(function* () {
        const body = yield* request.json.pipe(Effect.catch(() => Effect.succeed({})))
        const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>
        const directory = typeof input.directory === "string" ? input.directory : process.cwd()
        const finding = input.finding as
          | { file: string; line: number; ruleId?: string; issue: string }
          | undefined
        const status =
          input.status === "applied" || input.status === "discarded" || input.status === "false_positive"
            ? input.status
            : "open"
        const reason = typeof input.reason === "string" ? input.reason : undefined

        if (finding && typeof finding.file === "string" && typeof finding.line === "number") {
          yield* Effect.tryPromise({
            try: () => OcrRunner.saveDecision(directory, finding, status, reason),
            catch: (err) => (err instanceof Error ? err : new Error(String(err))),
          })
        }
        return HttpServerResponse.jsonUnsafe({ success: true })
      }),
    )

    yield* router.add("GET", "/ocr/report", (request) =>
      Effect.gen(function* () {
        const url = new URL(request.url, "http://localhost")
        const directory = url.searchParams.get("directory") || process.cwd()
        const reportPath = path.join(directory, ".opencodereview", "latest-review.md")
        const content = yield* Effect.tryPromise({
          try: async () => {
            try {
              return await fs.readFile(reportPath, "utf-8")
            } catch {
              return ""
            }
          },
          catch: () => "",
        })
        return HttpServerResponse.jsonUnsafe({ path: reportPath, markdown: content })
      }),
    )
  }),
)
