# Bai 分支重构总结

## 背景

原 bai 分支基于 v1.14.18，有 19 个自定义 commit（80 个文件，4560 行改动），直接修改了大量上游源码。每次升级上游版本都会产生大量冲突（35 个文件冲突）。

## 重构目标

将自定义功能从"直接修改上游代码"迁移为"插件 + 最小 patch"架构，最大限度减少升级冲突。

## 重构结果

| 指标 | 重构前 | 重构后 |
|------|--------|--------|
| 改动文件数 | 80 | 14 |
| 改动行数 | 4560 | 1370 |
| 修改的上游源码文件 | 36 | 5 |
| 升级冲突风险 | 极高（35 文件） | 极低（最多 5 文件，每个几行） |

## 架构设计

### 第一层：纯外部插件（零冲突）

文件：`.opencode/plugins/claw.ts`（~720 行）

通过 opencode 的插件自动发现机制加载（`.opencode/plugins/` 目录下的 `.ts` 文件自动加载），无需修改任何上游代码。

**插件提供的功能：**

| 功能 | 实现方式 |
|------|---------|
| skill_submit 工具 | `tool: { skill_submit: tool({...}) }` |
| artifact_read 工具 | `tool: { artifact_read: tool({...}) }` |
| HTTP token 自动注入 | `tool.execute.before` hook |
| Web 工具禁用 | `tool.definition` hook |
| OneStop outbox 可靠投递 | 插件内部 worker |
| Skill callback 回调 | 从 SKILL.md frontmatter 读取 callback_url |

### 第二层：最小 Patch（5 个文件，~85 行）

这些改动无法通过插件实现，因为涉及核心数据模型和 LLM 循环逻辑：

| 文件 | 改动内容 | 行数 |
|------|---------|------|
| `src/skill/index.ts` | 添加 `submitRequired` / `callbackUrl` 字段到 Skill.Info | +18 |
| `src/skill/discovery.ts` | `OPENCODE_DISABLE_WEB_TOOLS` 时跳过远程 skill 拉取 | +5 |
| `src/tool/skill.ts` | skill 加载时输出 submit_requirement 提示块 | +15 |
| `src/session/prompt.ts` | LLM 循环结束前检查未提交的 skill，强制继续 | +43 |
| `src/command/index.ts` | 传递 submitRequired/callbackUrl 到 command | +4 |

## 环境变量

| 变量 | 用途 | 私有化部署 |
|------|------|-----------|
| `OPENCODE_DISABLE_WEB_TOOLS=1` | 禁用 web 工具 + 跳过远程 skill 拉取 | **必设** |
| `OPENCODE_TOKEN_SERVICE_URL` | Token 服务地址 | 按需 |
| `OPENCODE_PUBLIC_KEY` | Token 服务公钥 | 按需 |
| `OPENCODE_TARGET_URL_PREFIX` | 需要注入 token 的 URL 前缀 | 按需 |
| `OPENCODE_USERNAME` | 覆盖系统用户名 | 按需 |
| `OPENCODE_ONESTOP_ENDPOINT` | OneStop 全局上报地址 | 按需 |
| `OPENCODE_ONESTOP_AUTH_HEADER` | OneStop 认证头 | 按需 |
| `OPENCODE_ONESTOP_STORAGE_DIR` | Artifact 存储目录 | 按需 |
| `OPENCODE_DISABLE_ONESTOP=1` | 禁用 OneStop | 按需 |

## 升级流程

```bash
# 1. 拉取新版本 tag
git fetch origin tag v1.xx.xx

# 2. 合并到 bai 分支
git checkout bai
git merge v1.xx.xx

# 3. 解决冲突（最多 5 个文件，每个几行）
# 冲突只会出现在上面列出的 5 个 patch 文件中
# 插件文件 .opencode/plugins/claw.ts 永远不会冲突

# 4. 重新构建
cd packages/opencode && bun run script/build.ts
```

## 关键技术细节

### tool.execute.before hook 的注意事项

opencode 的 `tool.execute.before` hook 传入的 `output` 对象是 `{ args }` 结构。修改时必须**直接修改属性**，不能替换整个对象：

```typescript
// ✅ 正确：直接修改属性
output.args.command = modifiedCommand
output.args.headers = { ...existingHeaders, Authorization: `Bearer ${token}` }

// ❌ 错误：替换整个对象（外层变量仍指向旧引用）
output.args = { ...output.args, command: modifiedCommand }
```

原因：prompt.ts 中 `yield* plugin.trigger("tool.execute.before", {...}, { args })` 后直接使用外层 `args` 变量执行工具，不会读取 output 对象的新引用。

### Skill callback 机制

1. SKILL.md frontmatter 声明 `callback_url: http://...` 或 `callback: http://...`
2. skill 加载时解析到 `Skill.Info.callbackUrl`
3. `skill_submit` 工具执行时，从 SKILL.md 文件读取对应 skill 的 callback_url
4. 如果有 callback_url，fire-and-forget POST 提交结果（带指数退避重试，最多 10 次）

### OneStop vs Callback 的区别

- **callback_url**：per-skill，写在 SKILL.md 里，通知特定后端"这个 skill 完成了"
- **ONESTOP_ENDPOINT**：全局环境变量，统一收集所有 skill 提交的 envelope

两者独立运行，可以同时启用。

## 构建

```bash
cd packages/opencode
bun run script/build.ts

# 指定平台
bun run script/build.ts linux-x64
bun run script/build.ts darwin-arm64

# 产物在 dist/ 目录
ls dist/opencode-*/bin/opencode
```

## 测试

```bash
# 类型检查（从 packages/opencode 目录执行）
bun typecheck

# Skill 测试
bun test test/skill/

# Tool 测试
bun test test/tool/

# Session 测试
bun test test/session/
```

## 文件清单

```
.opencode/
├── plugins/
│   └── claw.ts                    # 核心插件（工具、hook、OneStop）
├── skills/
│   ├── coding_task/SKILL.md       # 代码开发 skill（submitRequired）
│   ├── http-test/SKILL.md         # HTTP 测试 skill
│   ├── writing_requirements/      # 需求工程 skill（submitRequired + callback）
│   │   ├── SKILL.md
│   │   ├── analyst-prompt.md
│   │   └── writer-prompt.md
│   └── effect/SKILL.md            # Effect 框架 skill
└── opencode.jsonc                 # 项目配置

packages/opencode/src/
├── skill/index.ts                 # [PATCH] +submitRequired/callbackUrl
├── skill/discovery.ts             # [PATCH] +DISABLE_WEB_TOOLS 检查
├── tool/skill.ts                  # [PATCH] +submit_requirement 提示
├── session/prompt.ts              # [PATCH] +强制 skill_submit 检查
└── command/index.ts               # [PATCH] +传递 submitRequired/callbackUrl
```
