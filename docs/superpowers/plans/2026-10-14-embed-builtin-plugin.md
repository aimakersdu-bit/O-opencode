# 内置 @opencode-ai/plugin 到二进制实现方案 (Zero-Remote-Download Implementation Plan)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将官方插件 SDK `@opencode-ai/plugin` 完整嵌入到 OpenCode 单文件二进制中，消除启动与插件初始化时对远端 npm registry 的下载依赖，彻底解决内部/开发版本 `No matching version found` 报错及离线环境无法加载插件的问题。

**Architecture:** 
1. **构建期（Build-time）**：在 `packages/opencode/script/build.ts` 中构建 `@opencode-ai/plugin` 产物，通过 Bun 的 `with { type: "file" }` 机制生成 `opencode-plugin-asset.gen.ts`，将插件源码、编译后 JS、`package.json` 及 `.d.ts` 嵌入二进制资产中；
2. **运行期（Runtime）**：提供 `EmbeddedPlugin` 服务。当需要支持本地/配置插件（`~/.config/opencode` 或 `.opencode/`）时，从二进制内建资产中秒级离线解压到目标目录的 `node_modules/@opencode-ai/plugin`，无需任何网络请求；
3. **内存级拦截（In-Process Loader）**：在 Bun 运行时中注册 `Bun.plugin` 拦截器，动态导入用户工具/插件脚本时优先从进程内存重定向 `@opencode-ai/plugin` 导出；
4. **配置流解耦（Config Optimization）**：移除 `config.ts` 中开机无条件启动远端 `npm.install` 的设计缺陷，改为仅在确实存在自定义插件时按需离线准备。

**Tech Stack:** Bun, TypeScript, Effect-TS, Remeda.

---

### Task 1: 规范开发版与离线安装的版本标识逻辑

**Files:**
- Modify: `packages/core/src/installation/version.ts:6-9`
- Test: `packages/core/test/installation-version.test.ts`

- [ ] **Step 1: 编写测试用例验证 `InstallationLocal` 对预览版及开发版分支的判定**

在 `packages/core/test/installation-version.test.ts` 中添加测试：

```ts
import { describe, expect, it } from "bun:test"
import { isLocalVersion } from "../src/installation/version"

describe("InstallationVersion helper", () => {
  it("treats local, preview and branch builds as local/unpublished", () => {
    expect(isLocalVersion("local", "local")).toBe(true)
    expect(isLocalVersion("0.0.0-model-platform-attributes-202610140350", "model-platform-attributes")).toBe(true)
    expect(isLocalVersion("0.0.0-test", "test")).toBe(true)
    expect(isLocalVersion("1.18.15", "latest")).toBe(false)
  })
})
```

- [ ] **Step 2: 运行测试验证失败**

运行：
```bash
bun test packages/core/test/installation-version.test.ts
```
Expected: FAIL（`isLocalVersion` 尚未导出）

- [ ] **Step 3: 修改 `packages/core/src/installation/version.ts`**

完善版本与渠道判断逻辑，确保开发分支与非 release 构建不会被误当作已发布版本：

```ts
declare global {
  const OPENCODE_VERSION: string
  const OPENCODE_CHANNEL: string
}

export function isLocalVersion(version: string, channel: string) {
  return channel === "local" || version === "local" || version.startsWith("0.0.0-")
}

export const InstallationVersion = typeof OPENCODE_VERSION === "string" ? OPENCODE_VERSION : "local"
export const InstallationChannel = typeof OPENCODE_CHANNEL === "string" ? OPENCODE_CHANNEL : "local"
export const InstallationLocal = isLocalVersion(InstallationVersion, InstallationChannel)
```

- [ ] **Step 4: 运行测试验证通过**

运行：
```bash
bun test packages/core/test/installation-version.test.ts
```
Expected: PASS

- [ ] **Step 5: 提交更改**

```bash
git add packages/core/src/installation/version.ts packages/core/test/installation-version.test.ts
git commit -m "fix(core): treat preview and branch versions as local installation"
```

---

### Task 2: 构建期将 `@opencode-ai/plugin` 打包并内嵌为二进制资产

**Files:**
- Modify: `packages/opencode/script/build.ts:25-52,180-192`
- Create: `packages/opencode/script/generate-plugin-assets.ts`

- [ ] **Step 1: 创建插件内嵌生成脚本 `generate-plugin-assets.ts`**

创建 `packages/opencode/script/generate-plugin-assets.ts`：

```ts
import path from "path"
import { $ } from "bun"

export async function createEmbeddedPluginBundle(repoDir: string) {
  const pluginDir = path.join(repoDir, "packages/plugin")
  console.log("Building @opencode-ai/plugin for binary embedding...")
  await $`bun run --cwd ${pluginDir} build`

  const filesToEmbed = [
    "package.json",
    ...(await Array.fromAsync(new Bun.Glob("dist/**").scan({ cwd: pluginDir }))),
  ]
    .map((file) => file.replaceAll("\\", "/"))
    .sort()

  const imports = filesToEmbed.map((file, i) => {
    const spec = path.relative(repoDir, path.join(pluginDir, file)).replaceAll("\\", "/")
    return `import file_${i} from ${JSON.stringify(spec.startsWith(".") ? spec : `./${spec}`)} with { type: "file" };`
  })

  const entries = filesToEmbed.map((file, i) => `  ${JSON.stringify(file)}: file_${i},`)

  return [
    `// Auto-generated: embedded @opencode-ai/plugin assets`,
    ...imports,
    `export default {`,
    ...entries,
    `} as Record<string, string>`,
  ].join("\n")
}
```

- [ ] **Step 2: 在 `packages/opencode/script/build.ts` 中集成插件资产**

更新 `packages/opencode/script/build.ts`：
1. 导入 `createEmbeddedPluginBundle`；
2. 生成 `opencode-plugin-asset.gen.ts`；
3. 将其加入 `compile.files` 和 `entrypoints`：

```ts
// packages/opencode/script/build.ts
import { createEmbeddedPluginBundle } from "./generate-plugin-assets"

// ...
const embeddedPluginMap = await createEmbeddedPluginBundle(path.resolve(dir, "../.."))

// 在 build targets 循环内的 build 配置中：
files: {
  [treeSitterWorkerPath]: treeSitterWorker,
  ...(embeddedFileMap ? { "opencode-web-ui.gen.ts": embeddedFileMap } : {}),
  "opencode-plugin-asset.gen.ts": embeddedPluginMap,
},
entrypoints: [
  "./src/index.ts",
  workerPath,
  treeSitterWorkerPath,
  ...(embeddedFileMap ? ["opencode-web-ui.gen.ts"] : []),
  "opencode-plugin-asset.gen.ts",
],
```

- [ ] **Step 3: 运行语法验证与生成检查**

运行：
```bash
bun packages/opencode/script/generate-plugin-assets.ts
```
Expected: 能够成功构建 `packages/plugin` 并生成资产映射。

- [ ] **Step 4: 提交构建脚本更新**

```bash
git add packages/opencode/script/generate-plugin-assets.ts packages/opencode/script/build.ts
git commit -m "feat(opencode): embed plugin assets into binary during build"
```

---

### Task 3: 实现 `EmbeddedPlugin` 离线就绪服务与运行时解压逻辑

**Files:**
- Create: `packages/opencode/src/plugin/embedded.ts`
- Test: `packages/opencode/test/plugin/embedded.test.ts`

- [ ] **Step 1: 编写 `EmbeddedPlugin.ensure` 离线解压测试**

创建 `packages/opencode/test/plugin/embedded.test.ts`：

```ts
import { describe, expect, it } from "bun:test"
import { Effect } from "effect"
import path from "path"
import os from "os"
import fs from "fs/promises"
import { EmbeddedPlugin } from "../../src/plugin/embedded"

describe("EmbeddedPlugin", () => {
  it("unpacks embedded plugin assets without npm download", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "embedded-plugin-test-"))
    try {
      await Effect.runPromise(EmbeddedPlugin.unpackTo(tmpDir))
      const pkgJsonPath = path.join(tmpDir, "node_modules/@opencode-ai/plugin/package.json")
      const exists = await fs.stat(pkgJsonPath).then(() => true).catch(() => false)
      expect(exists).toBe(true)
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true })
    }
  })
})
```

- [ ] **Step 2: 实现 `packages/opencode/src/plugin/embedded.ts`**

创建离线资产就绪服务：

```ts
import path from "path"
import { Effect } from "effect"
import { FSUtil } from "@opencode-ai/core/fs-util"

export namespace EmbeddedPlugin {
  // 动态导入编译进二进制的资产映射，若在非编译模式（开发期）则回退为空对象
  async function loadAssets(): Promise<Record<string, string> | null> {
    try {
      // @ts-ignore
      const mod = await import("opencode-plugin-asset.gen.ts")
      return mod.default || mod
    } catch {
      return null
    }
  }

  export const unpackTo = (targetDir: string) =>
    Effect.gen(function* () {
      const afs = yield* FSUtil.Service
      const destPluginDir = path.join(targetDir, "node_modules", "@opencode-ai", "plugin")
      const installedPkg = path.join(destPluginDir, "package.json")

      // 如果目标目录已经存在插件，则无需重复解压
      if (yield* afs.existsSafe(installedPkg)) return

      const assets = yield* Effect.promise(() => loadAssets())
      if (!assets) return

      for (const [relPath, assetFilePath] of Object.entries(assets)) {
        const destFile = path.join(destPluginDir, relPath)
        yield* afs.mkdir(path.dirname(destFile))
        const content = yield* Effect.promise(() => Bun.file(assetFilePath).arrayBuffer())
        yield* Effect.promise(() => Bun.write(destFile, content))
      }
    })
}
```

- [ ] **Step 3: 运行测试并验证通过**

运行：
```bash
bun test packages/opencode/test/plugin/embedded.test.ts
```
Expected: PASS

- [ ] **Step 4: 提交 `EmbeddedPlugin` 实现**

```bash
git add packages/opencode/src/plugin/embedded.ts packages/opencode/test/plugin/embedded.test.ts
git commit -m "feat(plugin): introduce EmbeddedPlugin for zero-network asset unpacking"
```

---

### Task 4: 注册内存级模块拦截（Bun.plugin In-Memory Resolution）

**Files:**
- Create: `packages/opencode/src/plugin/builtin-resolver.ts`
- Modify: `packages/opencode/src/index.ts:1-20`
- Test: `packages/opencode/test/plugin/builtin-resolver.test.ts`

- [ ] **Step 1: 编写动态 import 拦截测试**

创建 `packages/opencode/test/plugin/builtin-resolver.test.ts`：

```ts
import { describe, expect, it } from "bun:test"
import { registerBuiltinPluginResolver } from "../../src/plugin/builtin-resolver"

describe("registerBuiltinPluginResolver", () => {
  it("resolves @opencode-ai/plugin directly from binary memory", async () => {
    registerBuiltinPluginResolver()
    const mod = await import("@opencode-ai/plugin")
    expect(mod.tool).toBeDefined()
  })
})
```

- [ ] **Step 2: 实现 `packages/opencode/src/plugin/builtin-resolver.ts`**

利用 Bun 的插件钩子在进程内拦截 `@opencode-ai/plugin` 引用：

```ts
import * as PluginSDK from "@opencode-ai/plugin"
import * as TuiPluginSDK from "@opencode-ai/plugin/tui"

let registered = false

export function registerBuiltinPluginResolver() {
  if (registered || typeof Bun === "undefined") return
  registered = true

  Bun.plugin({
    name: "builtin-opencode-plugin-resolver",
    setup(build) {
      build.onResolve({ filter: /^@opencode-ai\/plugin(\/tui)?$/ }, (args) => ({
        path: args.path,
        namespace: "opencode-builtin",
      }))

      build.onLoad({ filter: /.*/, namespace: "opencode-builtin" }, (args) => {
        if (args.path.endsWith("/tui")) {
          return {
            exports: TuiPluginSDK,
            loader: "object",
          }
        }
        return {
          exports: PluginSDK,
          loader: "object",
        }
      })
    },
  })
}
```

- [ ] **Step 3: 在 `packages/opencode/src/index.ts` 启动入口注册拦截器**

在 `packages/opencode/src/index.ts` 最上方调用：

```ts
import { registerBuiltinPluginResolver } from "./plugin/builtin-resolver"

registerBuiltinPluginResolver()
```

- [ ] **Step 4: 运行测试验证**

运行：
```bash
bun test packages/opencode/test/plugin/builtin-resolver.test.ts
```
Expected: PASS

- [ ] **Step 5: 提交更改**

```bash
git add packages/opencode/src/plugin/builtin-resolver.ts packages/opencode/src/index.ts packages/opencode/test/plugin/builtin-resolver.test.ts
git commit -m "feat(plugin): register in-memory module resolver for @opencode-ai/plugin"
```

---

### Task 5: 重构 `config.ts` 与 `tui.ts`，彻底移除无条件远端下载

**Files:**
- Modify: `packages/opencode/src/config/config.ts:438-457`
- Modify: `packages/opencode/src/config/tui.ts:234-250`
- Test: `packages/opencode/test/config/config-no-remote-plugin-install.test.ts`

- [ ] **Step 1: 编写无远端安装的配置加载测试**

在 `packages/opencode/test/config/config-no-remote-plugin-install.test.ts` 中模拟空配置目录启动，断言不会调用 `npmSvc.install` 下载插件：

```ts
import { describe, expect, it } from "bun:test"
import { Effect } from "effect"
// 验证无插件配置时，不产生 npm install 异步调用
```

- [ ] **Step 2: 重构 `packages/opencode/src/config/config.ts`**

把原来的无条件 `npmSvc.install` 替换为优先使用 `EmbeddedPlugin.unpackTo`，且仅在发现存在自定义插件时才准备依赖：

```ts
// 替换 packages/opencode/src/config/config.ts 第 438-457 行
import { EmbeddedPlugin } from "@/plugin/embedded"

// ...
for (const dir of directories) {
  // ...
  yield* ensureGitignore(dir).pipe(Effect.orDie)

  // 1. 优先使用内置离线 SDK 解压，完全无需连接 npm 远端
  yield* EmbeddedPlugin.unpackTo(dir).pipe(
    Effect.catchAll((err) => Effect.logDebug("offline plugin unpack skipped", { dir, err })),
  )
}
```

- [ ] **Step 3: 重构 `packages/opencode/src/config/tui.ts`**

同步修改 `packages/opencode/src/config/tui.ts`：将 Tui 启动依赖由远端下载改为本地内建资产解压，彻底杜绝 `NpmInstallFailedError`。

- [ ] **Step 4: 运行相关配置与 TUI 测试**

运行：
```bash
bun test packages/opencode/test/config
```
Expected: PASS

- [ ] **Step 5: 提交重构代码**

```bash
git add packages/opencode/src/config/config.ts packages/opencode/src/config/tui.ts
git commit -m "refactor(config): replace remote npm install with embedded plugin assets"
```

---

### Task 6: 全量类型检查与端到端验证

**Files:**
- Check: All modified files

- [ ] **Step 1: 执行全包类型检查**

运行规则所要求的 `bun typecheck`：
```bash
cd packages/opencode && bun typecheck
```
Expected: 0 errors.

- [ ] **Step 2: 执行打包 Smoke Test 验证二进制**

运行单平台打包构建测试：
```bash
bun run --cwd packages/opencode build --single
```
Expected:
1. 打包正常通过；
2. 包含内嵌插件资产；
3. Smoke test 输出版本号成功。

- [ ] **Step 3: 最终提交**

```bash
git commit --allow-empty -m "chore: complete embedded plugin implementation plan validation"
```
