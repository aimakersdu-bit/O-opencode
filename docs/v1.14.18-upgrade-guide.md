# OpenCode v1.14.18 升级手册

> **文档版本**: v1.0  
> **适用范围**: 从 v1.14.18 升级至 v1.14.48+ (feat/ha-architecture)  
> **最后更新**: 2026-05-20

---

## 1. 版本变更概览

本次升级涵盖 **三大核心能力增强**：

| 特性模块 | 说明 | 影响范围 |
|----------|------|----------|
| **审计日志** (Audit Logging) | 全量记录用户与 AI 代理的交互行为 | 新增数据库表 `audit_log` |
| **用户用量统计** (Usage Tracking) | 按账户维度统计 Token 消耗与代码生成行数 | 新增数据库表 `user_usage` |
| **MCP 心跳自愈** (MCP Heartbeat) | 后台定时探活，服务抖动时自动重连 | MCP 服务层内部变更 |
| **HA 高可用架构** | 多节点部署支持（MySQL 后端、分布式锁、Redis 总线） | 新增 `src/ha/` 模块 |
| **插件化重构** | 定制功能迁移至 Plugin 架构 | `src/plugin/` 扩展点 |

---

## 2. 前置条件检查

### 2.1 环境要求

```bash
# 运行时版本要求
bun >= 1.3.14
Node.js >= 20.x (仅 node-pty 编译需要)

# 确认当前版本
opencode --version
# 预期输出: 1.14.18 或更早版本
```

### 2.2 备份当前数据

> [!CAUTION]
> 升级前务必备份 SQLite 数据库文件！升级包含不可逆的数据库迁移。

```bash
# 定位数据库文件 (默认路径)
ls ~/.opencode/data/

# 完整备份
cp -r ~/.opencode/ ~/.opencode.bak.$(date +%Y%m%d)

# 验证备份完整性
ls -la ~/.opencode.bak.*/data/
```

### 2.3 检查自定义配置

如果你的 `opencode.json` 中有自定义 MCP 配置，请记录当前配置以便升级后验证：

```bash
cat opencode.json | grep -A 20 '"mcp"'
```

---

## 3. 升级步骤

### 3.1 获取新版本二进制

```bash
# 方式一：从构建产物安装 (推荐)
# 从 CI/CD 下载对应平台的二进制包
# darwin-arm64 / darwin-x64 / linux-arm64 / linux-x64

# 方式二：从源码编译
cd /path/to/opencode
git fetch origin
git checkout feat/ha-architecture  # 或对应的 release tag
cd packages/opencode
bun install
bun run build
```

### 3.2 数据库迁移

升级至新版本后，**首次启动时会自动执行数据库迁移**。迁移将创建以下新表：

#### 迁移文件: `20260520022059_demonic_spyke`

```sql
-- 审计日志表
CREATE TABLE `audit_log` (
    `id`           text PRIMARY KEY,
    `account_id`   text,
    `action`       text NOT NULL,
    `details`      text,                  -- JSON 格式
    `time_created` integer NOT NULL,
    `time_updated` integer NOT NULL,
    CONSTRAINT `fk_audit_log_account_id_account_id_fk`
        FOREIGN KEY (`account_id`) REFERENCES `account`(`id`)
        ON DELETE SET NULL
);

-- 用户用量统计表
CREATE TABLE `user_usage` (
    `account_id`      text PRIMARY KEY,
    `tokens_input`    integer DEFAULT 0 NOT NULL,
    `tokens_output`   integer DEFAULT 0 NOT NULL,
    `lines_generated` integer DEFAULT 0 NOT NULL,
    `time_created`    integer NOT NULL,
    `time_updated`    integer NOT NULL,
    CONSTRAINT `fk_user_usage_account_id_account_id_fk`
        FOREIGN KEY (`account_id`) REFERENCES `account`(`id`)
        ON DELETE CASCADE
);
```

> [!IMPORTANT]
> 迁移是**增量式**的，不会修改现有表结构。现有的 `account`、`session` 等表数据不受影响。

### 3.3 验证迁移成功

```bash
# 启动新版本
opencode --version
# 预期输出: 1.14.48+ 或 feat/ha-architecture 版本号

# 检查数据库表是否创建成功 (使用 SQLite CLI)
sqlite3 ~/.opencode/data/opencode.db ".tables"
# 应包含: audit_log  user_usage

# 检查表结构
sqlite3 ~/.opencode/data/opencode.db ".schema audit_log"
sqlite3 ~/.opencode/data/opencode.db ".schema user_usage"
```

---

## 4. 新增功能配置

### 4.1 审计日志 (无需额外配置)

审计日志为**开箱即用**功能，启动后自动采集以下事件：

| 审计事件 | 触发时机 | 记录内容 |
|----------|----------|----------|
| `session_start` | 会话开始 | `sessionID` |
| `tool_call` | 工具调用 | `sessionID`, `tool`, `input` |
| `tool_result` | 工具返回 | `sessionID`, `callID` |
| `tool_error` | 工具异常 | `sessionID`, `callID`, `error` |
| `step_finish` | 推理步骤完成 | `sessionID`, `finishReason`, `tokens`, `linesGenerated` |

### 4.2 用量统计 (需登录账户)

用量统计**仅对已登录用户生效**。匿名会话不参与统计。

统计维度：

| 指标 | 说明 | 累计方式 |
|------|------|----------|
| `tokens_input` | 输入 Token 数 | 每步累加 |
| `tokens_output` | 输出 Token 数 | 每步累加 |
| `lines_generated` | 生成代码行数 | Git Snapshot Diff 计算 |

### 4.3 MCP 心跳检测 (无需额外配置)

心跳探活为**自动启用**的后台服务，默认参数：

| 参数 | 默认值 | 说明 |
|------|--------|------|
| 心跳间隔 | 30 秒 | 每 30 秒执行一次 `listTools` 探活 |
| 探活超时 | 5 秒 | 单次探活的超时时间 |
| 首次延迟 | 30 秒 | 启动后延迟 30 秒开始首次探活 |
| 自动重连 | 启用 | 检测到故障后立即触发重连 |

---

## 5. 已知变更与兼容性

### 5.1 依赖注入变更

`SessionProcessor.Service` 的 Layer 依赖新增了 `Audit.Service`：

```typescript
// 之前 (v1.14.18)
SessionProcessor.layer  // 依赖: Session, Config, Bus, Snapshot, ...

// 之后 (v1.14.48+)
SessionProcessor.layer  // 依赖: Session, Config, Bus, Snapshot, ..., Audit.Service
```

> [!WARNING]
> 如果你有自定义的测试代码直接引用了 `SessionProcessor`，需要在测试 Layer 中注入 `Audit.defaultLayer`。
> 参考 `test/session/prompt.test.ts` 中的集成方式。

### 5.2 MCP 状态变更

MCP 服务可能出现以下新状态转换路径：

```
connected → (heartbeat fail) → failed → (auto-reconnect) → connected
```

### 5.3 不兼容变更

| 变更项 | 说明 | 影响 |
|--------|------|------|
| `processor.ts` 依赖增加 | 新增 `Audit.Service` 依赖 | 自定义测试需更新 Layer |
| 数据库新表 | 新增 `audit_log` + `user_usage` | 数据库容量微增 |

---

## 6. 回滚方案

如需回滚至 v1.14.18：

```bash
# 1. 停止新版本
# 2. 恢复备份
cp -r ~/.opencode.bak.YYYYMMDD/ ~/.opencode/

# 3. 恢复旧版本二进制
# 将 v1.14.18 的二进制文件恢复到 PATH 中

# 4. 启动旧版本
opencode --version
# 确认版本号为 1.14.18
```

> [!NOTE]
> 回滚后新增的 `audit_log` 和 `user_usage` 表会保留在数据库中但不会被旧版本使用，不影响功能。

---

## 7. 升级验证清单

- [ ] 新版本启动正常，`--version` 输出正确
- [ ] 数据库迁移完成，`audit_log` 和 `user_usage` 表已创建
- [ ] 发送一条消息，检查 `audit_log` 表有新记录
- [ ] 已登录用户发送消息后，检查 `user_usage` 表有统计数据
- [ ] MCP 服务正常连接，状态为 `connected`
- [ ] 模拟 MCP 服务重启，观察自动重连日志
- [ ] 历史会话数据正常可访问
