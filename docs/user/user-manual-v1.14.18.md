# OpenCode 用户手册

> **文档版本**: v1.0  
> **适用版本**: v1.14.48+ (feat/ha-architecture)  
> **最后更新**: 2026-05-20

---

## 目录

1. [系统简介](#1-系统简介)
2. [快速入门](#2-快速入门)
3. [核心功能](#3-核心功能)
4. [审计日志系统](#4-审计日志系统)
5. [用量统计与报表](#5-用量统计与报表)
6. [MCP 服务管理](#6-mcp-服务管理)
7. [会话管理](#7-会话管理)
8. [工具与技能系统](#8-工具与技能系统)
9. [多用户管理](#9-多用户管理)
10. [故障排查](#10-故障排查)

---

## 1. 系统简介

OpenCode 是一个基于 AI 的智能编码助手，支持多模型接入、工具调用、MCP 协议扩展等能力。本版本新增了**全量审计日志**、**多用户用量统计**和 **MCP 服务心跳自愈**三大企业级特性，为团队协作和运维监控提供了完整的可观测性保障。

### 1.1 架构概览

```
┌─────────────────────────────────────────────────┐
│                   OpenCode CLI / TUI             │
├──────────┬──────────┬───────────┬────────────────┤
│ Session  │  Agent   │  Snapshot │   Permission   │
│ Manager  │  Service │  Service  │    Service     │
├──────────┼──────────┼───────────┼────────────────┤
│          │  Audit Service (NEW)                  │
│          ├──────────────────────┤                │
│          │  ┌ logAction()      │                │
│          │  └ recordUsage()    │                │
├──────────┴──────────────────────┴────────────────┤
│  MCP Service Layer (心跳自愈)                     │
│  ┌ heartbeat() ─ 30s 周期探活                    │
│  └ auto-reconnect() ─ 故障自动恢复               │
├─────────────────────────────────────────────────┤
│  SQLite Database                                 │
│  ┌ audit_log     ── 审计日志表                   │
│  ├ user_usage    ── 用量统计表                   │
│  ├ account       ── 账户表                       │
│  └ session / message ── 会话数据                 │
└─────────────────────────────────────────────────┘
```

---

## 2. 快速入门

### 2.1 启动 OpenCode

```bash
# 交互式 TUI 模式
opencode

# 指定工作目录
cd /your/project && opencode

# 查看版本
opencode --version
```

### 2.2 基本交互流程

1. 启动 OpenCode，进入交互式界面
2. 输入自然语言指令（如 "帮我重构这个函数"）
3. AI 代理自动调用工具（文件读写、终端命令、代码搜索等）
4. 每次交互自动记录到审计日志
5. Token 消耗和代码生成行数自动统计

---

## 3. 核心功能

### 3.1 功能矩阵

| 功能模块 | 说明 | 状态 |
|----------|------|------|
| 多模型支持 | Anthropic, OpenAI, Google, Bedrock 等 | ✅ |
| 工具调用 | 文件操作、终端执行、代码搜索 | ✅ |
| MCP 协议 | 第三方工具服务扩展 | ✅ |
| 快照与回滚 | Git 级代码快照和一键回滚 | ✅ |
| 审计日志 | 全量交互行为记录 | ✅ NEW |
| 用量统计 | 多用户 Token / 行数追踪 | ✅ NEW |
| MCP 心跳自愈 | 后台探活与自动重连 | ✅ NEW |
| 插件系统 | 可扩展的插件化架构 | ✅ |
| 权限控制 | 危险操作审批机制 | ✅ |

---

## 4. 审计日志系统

### 4.1 概述

审计日志系统自动捕获 OpenCode 中所有关键用户交互行为，无需任何额外配置即可启用。每条审计记录包含操作类型、操作详情、操作者身份和时间戳。

### 4.2 审计事件类型

系统自动采集以下五类事件：

#### 4.2.1 会话启动 (`session_start`)

当用户发送第一条消息启动 AI 推理循环时触发。

```json
{
  "action": "session_start",
  "details": {
    "sessionID": "sess_01JXXXXXXXXX"
  }
}
```

#### 4.2.2 工具调用 (`tool_call`)

AI 代理决定调用某个工具时触发，记录工具名称和输入参数。

```json
{
  "action": "tool_call",
  "details": {
    "sessionID": "sess_01JXXXXXXXXX",
    "tool": "file_write",
    "input": { "path": "/src/main.ts", "content": "..." }
  }
}
```

#### 4.2.3 工具返回 (`tool_result`)

工具执行完成并返回结果时触发。

```json
{
  "action": "tool_result",
  "details": {
    "sessionID": "sess_01JXXXXXXXXX",
    "callID": "call_xxxxx"
  }
}
```

#### 4.2.4 工具异常 (`tool_error`)

工具执行过程中出现错误时触发。

```json
{
  "action": "tool_error",
  "details": {
    "sessionID": "sess_01JXXXXXXXXX",
    "callID": "call_xxxxx",
    "error": "Permission denied: /etc/hosts"
  }
}
```

#### 4.2.5 推理步骤完成 (`step_finish`)

每个 LLM 推理步骤完成时触发，包含完整的 Token 消耗和代码生成统计。

```json
{
  "action": "step_finish",
  "details": {
    "sessionID": "sess_01JXXXXXXXXX",
    "finishReason": "stop",
    "tokens": { "input": 1500, "output": 800 },
    "linesGenerated": 42
  }
}
```

### 4.3 查询审计日志

#### 通过 SQLite 直接查询

```bash
# 查看最近 20 条审计记录
sqlite3 ~/.opencode/data/opencode.db \
  "SELECT id, account_id, action, time_created FROM audit_log ORDER BY time_created DESC LIMIT 20;"

# 按用户筛选
sqlite3 ~/.opencode/data/opencode.db \
  "SELECT action, details, time_created FROM audit_log WHERE account_id = 'acct_xxx' ORDER BY time_created DESC;"

# 按事件类型筛选
sqlite3 ~/.opencode/data/opencode.db \
  "SELECT * FROM audit_log WHERE action = 'tool_call' ORDER BY time_created DESC LIMIT 10;"

# 按时间范围查询 (最近 24 小时)
sqlite3 ~/.opencode/data/opencode.db \
  "SELECT action, COUNT(*) as cnt FROM audit_log WHERE time_created > strftime('%s','now','-1 day') GROUP BY action;"
```

#### 审计日志字段说明

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | text (UUID) | 唯一标识 |
| `account_id` | text (FK) | 操作用户 ID，匿名操作为 NULL |
| `action` | text | 事件类型标识符 |
| `details` | text (JSON) | 事件详细数据 |
| `time_created` | integer (epoch) | 创建时间戳 |
| `time_updated` | integer (epoch) | 更新时间戳 |

### 4.4 数据保留策略

审计日志**默认永久保留**。如需清理历史数据，可手动执行：

```bash
# 清理 30 天前的审计日志
sqlite3 ~/.opencode/data/opencode.db \
  "DELETE FROM audit_log WHERE time_created < strftime('%s','now','-30 days');"
```

---

## 5. 用量统计与报表

### 5.1 概述

用量统计系统自动按账户维度追踪每位用户的资源消耗，包括输入/输出 Token 数和代码生成行数。数据通过增量累加方式更新，确保统计精度。

> [!IMPORTANT]
> 用量统计**仅对已登录用户生效**。未登录的匿名会话不参与统计聚合。

### 5.2 统计指标说明

| 指标 | 字段 | 说明 | 统计方式 |
|------|------|------|----------|
| 输入 Token | `tokens_input` | 发送给 LLM 的 Token 总数 | 每步累加 |
| 输出 Token | `tokens_output` | LLM 返回的 Token 总数 | 每步累加 |
| 生成代码行数 | `lines_generated` | AI 新增的代码行数 | Git Snapshot Diff 累加 |

### 5.3 代码行数计算原理

代码行数通过 **Git Snapshot 差异比对** 精确计算：

1. 每次 AI 推理步骤开始前，捕获当前工作区的 Git 快照 (Snapshot A)
2. 步骤完成后，再次捕获快照 (Snapshot B)
3. 计算 `diffFull(A, B)`，统计所有文件的 `additions` 行数之和
4. 将结果累加到 `user_usage.lines_generated`

这意味着只有**实际写入文件系统的代码变更**才会被计入，纯对话交互不影响行数统计。

### 5.4 查询用量数据

```bash
# 查看所有用户的用量汇总
sqlite3 ~/.opencode/data/opencode.db \
  "SELECT u.account_id, a.email, u.tokens_input, u.tokens_output, u.lines_generated
   FROM user_usage u
   LEFT JOIN account a ON u.account_id = a.id
   ORDER BY u.tokens_input DESC;"

# 查看特定用户
sqlite3 ~/.opencode/data/opencode.db \
  "SELECT * FROM user_usage WHERE account_id = 'acct_xxx';"

# 计算总消耗
sqlite3 ~/.opencode/data/opencode.db \
  "SELECT SUM(tokens_input) as total_input, SUM(tokens_output) as total_output,
          SUM(lines_generated) as total_lines FROM user_usage;"
```

### 5.5 用量报告示例

| 用户 | 输入 Token | 输出 Token | 代码行数 | 最后活跃 |
|------|-----------|-----------|---------|----------|
| alice@company.com | 125,000 | 89,000 | 3,420 | 2026-05-20 |
| bob@company.com | 87,000 | 62,000 | 2,180 | 2026-05-19 |
| charlie@company.com | 45,000 | 31,000 | 980 | 2026-05-18 |

---

## 6. MCP 服务管理

### 6.1 MCP 概述

MCP (Model Context Protocol) 允许 OpenCode 连接外部工具服务。本版本新增了**心跳监测与自动重连**能力，确保 MCP 服务在网络抖动或临时故障后能够自动恢复。

### 6.2 配置 MCP 服务

在项目根目录的 `opencode.json` 中配置：

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "my-tool-server": {
      "type": "local",
      "command": ["node", "tool-server.js"],
      "timeout": 30000
    },
    "remote-api": {
      "type": "remote",
      "url": "http://api.example.com/mcp",
      "timeout": 10000
    }
  }
}
```

### 6.3 MCP 服务状态

每个 MCP 服务具有以下状态之一：

| 状态 | 说明 | 图标 |
|------|------|------|
| `connected` | 服务正常连接，工具可用 | 🟢 |
| `failed` | 连接失败或探活失败 | 🔴 |
| `disabled` | 用户手动禁用 | ⚪ |

### 6.4 心跳探活机制

后台 Fiber 每 30 秒执行一次探活循环：

```
┌──────────┐   listTools (5s timeout)   ┌──────────┐
│ connected├─────────────────────────────►│  alive?  │
└──────────┘                             └─────┬────┘
                                               │
                                    ┌──────────┴──────────┐
                                    │                     │
                                 ✅ YES                 ❌ NO
                                    │                     │
                              保持连接状态          标记为 failed
                                                         │
                                                  自动触发重连
                                                         │
                                               ┌─────────┴─────────┐
                                               │                   │
                                            重连成功            重连失败
                                               │                   │
                                          恢复 connected       保持 failed
                                                            (下次循环重试)
```

### 6.5 自动重连行为

当心跳检测发现 MCP 服务不可用时：

1. **立即标记** 服务状态为 `failed`
2. **查找配置** 从 `opencode.json` 读取该服务的连接参数
3. **执行重连** 调用 `createAndStore()` 重新建立连接
4. **恢复工具** 重新发现并注册该服务提供的工具
5. **更新状态** 成功后恢复为 `connected`

日志中可观察到以下输出：

```
[WARN] mcp heartbeat failed, attempting auto-reconnection { server: "my-tool-server" }
[INFO] reconnecting mcp server { server: "my-tool-server" }
[INFO] create() successfully created client { key: "my-tool-server", toolCount: 5 }
```

### 6.6 手动管理 MCP 服务

如需手动控制 MCP 服务，可通过 API 进行操作：

- **连接**: `mcp.connect("server-name")` — 手动连接/重连指定服务
- **断开**: `mcp.disconnect("server-name")` — 断开并标记为 disabled
- **状态**: `mcp.status()` — 获取所有 MCP 服务的当前状态
- **工具列表**: `mcp.tools()` — 获取所有已连接服务的可用工具

---

## 7. 会话管理

### 7.1 会话生命周期

每次对话交互遵循以下生命周期，每个阶段都有对应的审计日志：

```
用户输入消息
    │
    ▼
session_start ──── 📝 审计: session_start
    │
    ▼
LLM 推理
    │
    ├──► 工具调用 ──── 📝 审计: tool_call
    │       │
    │       ├──► 工具成功 ── 📝 审计: tool_result
    │       └──► 工具失败 ── 📝 审计: tool_error
    │
    ▼
推理步骤完成 ──── 📝 审计: step_finish + 📊 用量统计
    │
    ▼
返回结果给用户
```

### 7.2 快照与回滚

OpenCode 在每个推理步骤前后自动创建 Git 快照。如果 AI 的修改不符合预期，可以使用快照回滚到之前的状态。快照差异同时用于计算 `lines_generated` 统计指标。

---

## 8. 工具与技能系统

### 8.1 内置工具

OpenCode 提供以下内置工具供 AI 代理调用：

| 工具 | 功能 | 审计记录 |
|------|------|----------|
| `file_read` | 读取文件内容 | ✅ tool_call |
| `file_write` | 写入文件 | ✅ tool_call |
| `file_edit` | 编辑文件部分内容 | ✅ tool_call |
| `bash` | 执行终端命令 | ✅ tool_call |
| `glob` | 文件搜索 | ✅ tool_call |
| `grep` | 内容搜索 | ✅ tool_call |

### 8.2 MCP 扩展工具

通过 MCP 协议注册的第三方工具同样受审计日志覆盖。工具名称以 MCP 服务名为前缀：

```
mcp-server-name_tool_name
```

---

## 9. 多用户管理

### 9.1 用户身份识别

OpenCode 通过 `Account` 服务识别当前活跃用户。每位用户拥有唯一的 `account_id`，所有审计日志和用量统计都基于此 ID 进行归属。

### 9.2 账户登录

```bash
# 通过 OpenCode 控制面板登录
opencode login
```

登录后，所有后续操作将自动关联到该账户，审计日志中的 `account_id` 字段将填充对应用户 ID。

### 9.3 用量隔离

每位登录用户在 `user_usage` 表中拥有独立的统计行。用量数据按 `account_id` 主键隔离，不同用户的 Token 消耗和代码行数互不干扰。

---

## 10. 故障排查

### 10.1 审计日志未写入

**症状**: `audit_log` 表中没有新记录。

**排查步骤**:

1. 确认数据库迁移已执行：
   ```bash
   sqlite3 ~/.opencode/data/opencode.db ".tables" | grep audit_log
   ```

2. 审计服务采用**静默失败**策略——写入失败不会中断主流程。检查应用日志中是否有 `Failed to write audit log` 错误。

3. 确认 SQLite 数据库文件没有锁定问题。

### 10.2 用量统计为零

**症状**: `user_usage` 表为空或数值始终为 0。

**排查步骤**:

1. 确认用户已登录：
   ```bash
   sqlite3 ~/.opencode/data/opencode.db "SELECT id, email FROM account;"
   ```
   如果 `account` 表为空，说明未登录。匿名会话不会记录用量。

2. 确认有实际的 AI 推理步骤完成（至少完成一次 `step_finish` 事件）。

### 10.3 MCP 服务频繁重连

**症状**: 日志中持续出现 `mcp heartbeat failed` 警告。

**排查步骤**:

1. 检查 MCP 服务进程是否正常运行
2. 检查网络连通性（远程 MCP 服务）
3. 增加 MCP 服务的 `timeout` 配置值
4. 查看 MCP 服务自身的日志输出

### 10.4 数据库空间增长

审计日志会持续增长。建议定期清理：

```bash
# 查看表大小
sqlite3 ~/.opencode/data/opencode.db \
  "SELECT 'audit_log' as tbl, COUNT(*) as rows FROM audit_log
   UNION ALL
   SELECT 'user_usage', COUNT(*) FROM user_usage;"

# 清理 90 天前的审计日志
sqlite3 ~/.opencode/data/opencode.db \
  "DELETE FROM audit_log WHERE time_created < strftime('%s','now','-90 days');"

# 回收空间
sqlite3 ~/.opencode/data/opencode.db "VACUUM;"
```
