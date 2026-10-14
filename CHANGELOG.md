# CHANGELOG

## [v1.18.15-bx] - 2026-08-10

### 🚀 新特性与官方升级 (Features & Upstream Merges)
- **合并官方 v1.18.15 版本**：从 `dev` 分支合并官方 `v1.18.15` 发布 Tag，同步最新功能与架构修复。
- **消息时间正序排列**：在全平台应用（`app`、`tui`、`web`、`opencode`）中统一历史消息按创建时间的先后顺序排序。
- **DeepSeek V4 Flash 模型支持**：更新预设与架构适配，全面提升 DeepSeek V4 Flash 模型的使用体验。
- **界面与多语言 (i18n) 增强**：增加原生语言显示名称与全局覆盖率统计；引入 Settings V2 Popular 供应商面板与状态持久化。
- **TUI 剪贴板支持**：增加在 SSH / TMUX 环境下通过 `set-clipboard on` 进行剪贴板复制的支持。
- **AI SDK 补丁升级**：升级了 `@ai-sdk/mistral@3.0.51`、`@ai-sdk/openai-compatible@2.0.41` 和 `@ai-sdk/xai@3.0.102`。

### 🛡️ 本地定制兼容与保留 (Customizations Retained)
- **LDAP 认证支持**：保留了基于 LDAP 的身份认证、登录弹窗及会话续期机制 (`packages/opencode/src/config/ldap.ts`)。
- **模型平台集成**：保留了基于平台动态拉取模型列表与过滤逻辑 (`opencode-model-platform`)。
- **Docx Vision MCP**：保留并兼容内置的 `docx-vision-mcp` 扩展包。

### 📦 构建与发布 (Build & Release)
- **Release 版本号**：`1.18.15-bx`
- **Git Tag**：`v1.18.15-bx`
- **可执行文件发布包**：`packages/opencode/dist/opencode-darwin-x64.zip`
