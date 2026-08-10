# 升级并合并官方 OpenCode v1.18.15 实施计划

本计划详细阐述了将官方 `v1.18.15` 发布 Tag（`anomalyco/opencode` 仓库提交 `d7b115f623760e68a4749d16508a9eca350f246f`）合并至基于 `dev` 分支新建的 `upgrade-v1-18-15` 分支中的完整流程，评估对已有定制功能的影响范围，解决冲突并执行自动化功能测试。

## 变更影响范围 (Impact Scope)

### 1. 高风险定制功能（合并时已重点保护）
- **LDAP 及自定义认证流程**：
  - `packages/opencode/src/config/ldap.ts`
  - `packages/app/src/components/dialog-login.tsx` 及桌面端 Auth 会话处理器。
- **模型平台集成 (`ldap、模型获取来源于模型平台`)**：
  - `packages/app/src/context/models.tsx`
  - `packages/app/src/components/dialog-select-model.tsx`
  - `packages/app/src/components/dialog-manage-models.tsx`
  - `packages/app/src/components/settings-providers.tsx`
  - `packages/app/src/components/settings-v2/models.tsx` 与 `providers.tsx`
- **Docx Vision MCP 工具包**：
  - `packages/docx-vision-mcp/*`
- **自定义 MCP HTTP 服务器 Transport 适配**：
  - `packages/server` 与 `packages/opencode` 的 HTTP 服务启动与 MCP 传输逻辑。

### 2. v1.18.15 上游核心更新内容
- **消息时间顺序优化**：在 `app`、`tui`、`web` 和 `opencode` 中统一定义并修复会话历史消息按创建时间的先后顺序排序。
- **DeepSeek V4 Flash 模型支持**：预设配置更新，提升 DeepSeek 模型体验。
- **UI 与多语言 (i18n) 重构**：增加原生语言名称展示、全局语言覆盖率支持，以及 `packages/ui` 中新增组件映射（如 `file-tree-v2`、`split-button-v2`、`toast-v2`）。
- **TUI 与桌面端增强**：支持通过 TMUX SSH 进行剪贴板复制（`set-clipboard on`）、支持 UI 导出 JSON 会话，以及在服务 Sidecar 中嵌入版本号。
- **AI SDK 补丁升级**：更新 `@ai-sdk/mistral@3.0.51`、`@ai-sdk/openai-compatible@2.0.41`、`@ai-sdk/xai@3.0.102`。

---

## 验证计划与自动化功能测试 (Verification & Automated Functional Testing)

### 自动化测试与校验指令
1. **依赖一致性校验**：
   - 冲突解决后运行 `bun install` 确保 `bun.lock` 与 `node_modules` 保持最新且无依赖冲突。
2. **Client Schema / Protocol 代码生成校验**：
   - 执行 `cd packages/client && bun run generate` 确保 Schema 生成无报错。
3. **JS SDK 构建校验**：
   - 执行 `./packages/sdk/js/script/build.ts` 验证 Legacy JS SDK 可正常编译构建。
4. **工作区类型检查 (Typecheck)**：
   - 在 `packages/opencode` 目录下运行 `bun typecheck`
   - 在 `packages/app` 目录下运行 `bun typecheck`
5. **自动化单元测试与功能测试套件**：
   - 在 `packages/opencode` 目录下运行 `bun test` 验证 Session、Provider 与 Server 核心逻辑。
