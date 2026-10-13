import { describe, expect } from "bun:test"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { Effect, Layer } from "effect"
import { Skill } from "../../src/skill"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { testInstanceStoreLayer } from "../fixture/fixture"
import { testEffect } from "../lib/effect"

const node = LayerNode.compile(CrossSpawnSpawner.node)
const it = testEffect(Layer.mergeAll(LayerNode.compile(Skill.node), node, testInstanceStoreLayer))

describe("Superpowers Built-in Skills", () => {
  it.instance("discovers built-in superpowers skills without external config", () =>
    Effect.gen(function* () {
      const skill = yield* Skill.Service
      const all = yield* skill.all()
      const names = all.map((s) => s.name)

      // Verify core superpowers skills are discovered
      expect(names).toContain("brainstorming")
      expect(names).toContain("writing-plans")
      expect(names).toContain("requesting-code-review")
      expect(names).toContain("verification-before-completion")
      expect(names).toContain("subagent-driven-development")
    }),
  )

  it.instance("loads requesting-code-review content properly", () =>
    Effect.gen(function* () {
      const skill = yield* Skill.Service
      const crSkill = yield* skill.get("requesting-code-review")
      expect(crSkill).toBeDefined()
      expect(crSkill?.description).toBeDefined()
      expect(crSkill?.content).toContain("code-reviewer")
    }),
  )
})
