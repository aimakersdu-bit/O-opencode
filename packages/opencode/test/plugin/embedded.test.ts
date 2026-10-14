import { describe, expect, beforeEach, afterEach } from "bun:test"
import path from "path"
import os from "os"
import fs from "fs/promises"
import { Effect } from "effect"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { testEffect } from "../lib/effect"
import { EmbeddedPlugin } from "../../src/plugin/embedded"

const it = testEffect(LayerNode.compile(FSUtil.node))

describe("EmbeddedPlugin", () => {
  let tmpDir: string

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "embedded-plugin-test-"))
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it.effect(
    "unpacks plugin assets without network access",
    Effect.gen(function* () {
      yield* EmbeddedPlugin.unpackTo(tmpDir)
      const pkgJsonPath = path.join(tmpDir, "node_modules/@opencode-ai/plugin/package.json")
      const exists = yield* (yield* FSUtil.Service).existsSafe(pkgJsonPath)
      expect(exists).toBe(true)
    }),
  )
})
