import { describe, expect } from "bun:test"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { Effect, Layer } from "effect"
import { ToolRegistry } from "../../src/tool/registry"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { testInstanceStoreLayer } from "../fixture/fixture"
import { testEffect } from "../lib/effect"

const node = LayerNode.compile(CrossSpawnSpawner.node)
const it = testEffect(Layer.mergeAll(LayerNode.compile(ToolRegistry.node), node, testInstanceStoreLayer))

describe("OCR Delegate Tools in ToolRegistry", () => {
  it.instance("registers ocr_delegate_preview and ocr_delegate_rule as builtin tools", () =>
    Effect.gen(function* () {
      const registry = yield* ToolRegistry.Service
      const tools = yield* registry.all()
      const ids = tools.map((t) => t.id)

      expect(ids).toContain("ocr_delegate_preview")
      expect(ids).toContain("ocr_delegate_rule")
    }),
  )

  it.instance(
    "executes ocr_delegate_preview successfully in git repository",
    () =>
      Effect.gen(function* () {
        const registry = yield* ToolRegistry.Service
        const tools = yield* registry.all()
        const previewTool = tools.find((t) => t.id === "ocr_delegate_preview")
        expect(previewTool).toBeDefined()

        const ctx: any = {
          agent: "build",
          sessionID: "test-session",
          messageID: "test-message",
          ask: () => Effect.void,
        }

        const result = yield* previewTool!.execute({}, ctx)
        expect(result).toBeDefined()
        expect(typeof result.output).toBe("string")
        const parsed = JSON.parse(result.output)
        expect(parsed.schema_version).toBe("1")
        expect(Array.isArray(parsed.reviewable_files)).toBe(true)
      }),
    { git: true },
  )
})
