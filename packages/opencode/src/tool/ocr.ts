import { Effect, Schema } from "effect"
import { InstanceState } from "@/effect/instance-state"
import { OcrRunner } from "../ocr/runner"
import * as Tool from "./tool"

export const PreviewParameters = Schema.Struct({
  from: Schema.optional(Schema.String).annotate({
    description: "Source git ref (e.g. 'main', 'master', or commit SHA) to compare against",
  }),
  to: Schema.optional(Schema.String).annotate({
    description: "Target git ref (defaults to HEAD / current working branch)",
  }),
  commit: Schema.optional(Schema.String).annotate({
    description: "Specific single commit hash or tag to review against its parent",
  }),
  exclude: Schema.optional(Schema.String).annotate({
    description: "Comma-separated gitignore-style patterns to exclude from review",
  }),
})

export const OcrDelegatePreviewTool = Tool.define(
  "ocr_delegate_preview",
  Effect.gen(function* () {
    return {
      description:
        "Run OpenCodeReview (OCR) deterministic preview to get filtered reviewable files (excluding lockfiles, generated assets, vendor code), change statistics, and merge_base for code review.",
      parameters: PreviewParameters,
      execute: (
        params: { from?: string; to?: string; commit?: string; exclude?: string },
        _ctx: Tool.Context,
      ) =>
        Effect.gen(function* () {
          const ins = yield* InstanceState.context
          const result = yield* Effect.tryPromise({
            try: () =>
              OcrRunner.runDelegatePreview(ins.directory, {
                from: params.from,
                to: params.to,
                commit: params.commit,
                exclude: params.exclude,
              }),
            catch: (err) => (err instanceof Error ? err : new Error(String(err))),
          })

          return {
            title: `OCR Preview (${result.reviewable_count} reviewable files, ${result.excluded_count} excluded)`,
            output: JSON.stringify(result, null, 2),
            metadata: {
              reviewableCount: result.reviewable_count,
              excludedCount: result.excluded_count,
              totalFiles: result.total_files,
            },
          }
        }).pipe(Effect.orDie),
    }
  }),
)

export const RuleParameters = Schema.Struct({
  files: Schema.Array(Schema.String).annotate({
    description: "List of changed file paths to resolve matching code review guidelines for",
  }),
  from: Schema.optional(Schema.String).annotate({
    description: "Source git ref",
  }),
  to: Schema.optional(Schema.String).annotate({
    description: "Target git ref",
  }),
  commit: Schema.optional(Schema.String).annotate({
    description: "Single commit hash or tag",
  }),
  exclude: Schema.optional(Schema.String).annotate({
    description: "Comma-separated patterns to exclude",
  }),
})

export const OcrDelegateRuleTool = Tool.define(
  "ocr_delegate_rule",
  Effect.gen(function* () {
    return {
      description:
        "Resolve corporate and project code review rules from .opencodereview/rule.json matched by file patterns for the given reviewable files.",
      parameters: RuleParameters,
      execute: (
        params: { files: string[]; from?: string; to?: string; commit?: string; exclude?: string },
        _ctx: Tool.Context,
      ) =>
        Effect.gen(function* () {
          const ins = yield* InstanceState.context
          const result = yield* Effect.tryPromise({
            try: () =>
              OcrRunner.runDelegateRule(ins.directory, params.files, {
                from: params.from,
                to: params.to,
                commit: params.commit,
                exclude: params.exclude,
              }),
            catch: (err) => (err instanceof Error ? err : new Error(String(err))),
          })

          return {
            title: `OCR Rules (${result.groups.length} rule groups matched)`,
            output: JSON.stringify(result, null, 2),
            metadata: {
              groupCount: result.groups.length,
            },
          }
        }).pipe(Effect.orDie),
    }
  }),
)
