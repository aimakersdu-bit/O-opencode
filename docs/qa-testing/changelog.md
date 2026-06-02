# Changelog: v1.14.18 → v1.14.48 (bai 分支)

> 上游 948 个 commit，涵盖 2025 年 3 月至 2026 年 5 月的开发。以下为主要变更分类。

---

## 🚀 重大新功能

### Session Warping（会话传送）
- 支持在 workspace 之间传送会话，携带文件变更
- 智能生成 worktree 名称
- 支持外部 workspace 创建

### Scout Agent（侦察代理）
- 新增 scout agent 用于仓库研究
- 自动物化配置的参考仓库

### HTTP API 重构
- 全新 Effect-based HttpApi 架构，替代旧 Hono 路由
- 完整的 OpenAPI 文档自动生成
- HTTP 响应压缩
- CORS 中间件
- WebSocket 认证票据

### Shell 工具重构
- 支持多 shell：bash、pwsh、powershell、cmd
- Shell 感知的 prompt 模板
- 可配置 shell 选择 + 桌面设置 UI

### Desktop 应用
- 服务端迁移到 utilityProcess（性能提升）
- 主进程转为 Effect-TS
- 剪贴板写入权限处理
- 静默安装支持
- 工作指示器

---

## ✨ 功能增强

### LLM / Provider
- Cache hint TTL、断点上限、工具放置优化
- Gemini thinking 控制对齐
- Anthropic Opus 4.5 effort 对齐
- GPT-5 reasoning 变体对齐
- OpenAI deep research effort 约束
- Mistral Medium 3.5 推理支持
- NVIDIA 加入热门 provider 列表
- 并行 websearch provider 部署

### Skill 系统
- 内置 opencode-meta skill
- 允许 skill 无 description
- 工具输出截断限制可配置

### 图片处理
- 自动调整大小 + 最大尺寸约束
- 阻止不支持的图片格式发送给 provider

### TUI
- Zed 编辑器上下文读取
- 内置协议支持编辑器上下文
- 无模型配置时显示 /connect 提示
- 终端字体设置 + 内置 Nerd Font
- 粘贴摘要开关
- 会话选择器按更新时间排序

### 配置
- 支持 well-known remote_config
- 文件上下文改进 + 可禁用选项
- 按路径过滤会话

### CLI
- `run` 命令交互式 split-footer 模式
- `debug startup` 命令
- npm shim 信号转发

---

## 🔒 安全修复

- **Plan Mode 安全绕过修复**：子代理继承父代理的 deny 规则
- 权限模式匹配改为 worktree 相对路径
- 服务端 effect 根路由强制认证
- CORS 在 legacy auth 之前应用
- 权限和 question ID 验证
- 401 响应包含认证挑战

---

## 🐛 重要 Bug 修复

- Session compaction 排序修复（摘要在保留尾部之前）
- 分叉会话时 compaction tail_start_id 重映射
- 存储的 numeric schema 兼容旧数据
- MCP output schema ref 失败容错
- 插件 model 变更隔离
- Provider 列表 JSON 安全
- 格式化器进程 stdout/stderr 忽略恢复
- 推理块存在时保留 assistant 消息内容

---

## 🏗️ 架构重构

### Compaction 系统
- 完整 Effect 化重构（20+ 个 PR）
- 测试迁移到 Effect 风格
- 移除旧 facade 层

### HTTP Recorder
- Redactor + Recorder 接缝分离
- Cassette 格式隐藏在接口后
- 默认模式改为 "auto"

### Server
- 原生 HttpApi listener（Bun.serve + WS upgrade）
- OpenAPI 文档由 HttpApi spec 驱动
- 结构化验证错误返回

---

## 📦 Bai 分支自定义功能

基于 v1.14.48，通过插件架构实现（不修改上游代码）：

### 插件功能（`.opencode/plugins/claw.ts`）
- **skill_submit 工具**：结构化 skill 结果提交 + schema 校验
- **artifact_read 工具**：读取已提交的 artifact
- **HTTP Token 自动注入**：curl/webfetch 请求自动添加认证头
- **Web 工具禁用**：私有化环境屏蔽外网工具
- **OneStop Outbox**：可靠投递 skill 提交到上游
- **Skill Callback**：从 SKILL.md frontmatter 读取 callback_url 并回调

### 最小 Patch（5 个文件）
- skill 数据模型扩展（submitRequired / callbackUrl）
- 远程 skill 发现拦截
- skill 加载时 submit 提示注入
- LLM 循环强制 skill_submit 检查

---

## 🔧 私有化部署

```bash
# 最小配置（无外网环境）
export OPENCODE_DISABLE_WEB_TOOLS=1

# 可选：内网 token 服务
export OPENCODE_TOKEN_SERVICE_URL=http://internal-auth:8080/token
export OPENCODE_PUBLIC_KEY=your-public-key
export OPENCODE_TARGET_URL_PREFIX=http://internal-api
export OPENCODE_USERNAME=your-username
```

---

## 📊 版本信息

- 上游版本：v1.14.48
- 构建版本：0.0.0-bai-{timestamp}
- 支持平台：linux-x64, linux-arm64, darwin-x64, darwin-arm64, windows-x64
