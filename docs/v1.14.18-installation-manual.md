# OpenCode 安装手册

> **文档版本**: v1.0  
> **适用版本**: v1.14.48+ (feat/ha-architecture)  
> **最后更新**: 2026-05-20

---

## 目录

1. [系统要求](#1-系统要求)
2. [安装方式](#2-安装方式)
3. [初始配置](#3-初始配置)
4. [MCP 服务配置](#4-mcp-服务配置)
5. [HA 高可用架构配置](#5-ha-高可用架构配置)
6. [多用户环境部署](#6-多用户环境部署)
7. [容器化部署](#7-容器化部署)
8. [安装验证](#8-安装验证)
9. [卸载与清理](#9-卸载与清理)

---

## 1. 系统要求

### 1.1 操作系统支持

| 操作系统 | 架构 | 状态 |
|----------|------|------|
| macOS 13+ | ARM64 (Apple Silicon) | ✅ 推荐 |
| macOS 13+ | x86_64 (Intel) | ✅ |
| Ubuntu 20.04+ / Debian 11+ | ARM64 | ✅ |
| Ubuntu 20.04+ / Debian 11+ | x86_64 | ✅ |
| Alpine 3.18+ (musl) | ARM64 / x86_64 | ✅ |
| Windows 10+ | x86_64 / ARM64 | ✅ |

### 1.2 运行时依赖

| 依赖 | 最低版本 | 用途 |
|------|---------|------|
| Bun | 1.3.14 | JavaScript 运行时 |
| Node.js | 20.x | node-pty 编译（可选） |
| Git | 2.30+ | 快照与版本控制 |
| SQLite | 3.35+ | 内置数据存储 |

### 1.3 硬件要求

| 规格 | 最低配置 | 推荐配置 |
|------|---------|---------|
| CPU | 2 核 | 4 核 |
| 内存 | 2 GB | 4 GB |
| 磁盘 | 500 MB | 2 GB（含审计日志空间） |
| 网络 | 可访问 LLM API 端点 | 低延迟网络连接 |

### 1.4 API Key 要求

至少需要一个 LLM 提供商的 API Key：

| 提供商 | 环境变量 | 获取地址 |
|--------|---------|---------|
| Anthropic | `ANTHROPIC_API_KEY` | <https://console.anthropic.com> |
| OpenAI | `OPENAI_API_KEY` | <https://platform.openai.com> |
| Google | `GOOGLE_GENERATIVE_AI_API_KEY` | <https://aistudio.google.com> |
| AWS Bedrock | AWS 凭证链 | <https://aws.amazon.com> |

---

## 2. 安装方式

### 2.1 方式一：预编译二进制安装（推荐）

从 CI/CD 或发布页面下载对应平台的预编译包：

```bash
# macOS ARM64 (Apple Silicon)
curl -L -o opencode.tar.gz https://releases.opencode.ai/v1.14.48/opencode-darwin-arm64.tar.gz

# macOS Intel
curl -L -o opencode.tar.gz https://releases.opencode.ai/v1.14.48/opencode-darwin-x64.tar.gz

# Linux ARM64
curl -L -o opencode.tar.gz https://releases.opencode.ai/v1.14.48/opencode-linux-arm64.tar.gz

# Linux x86_64
curl -L -o opencode.tar.gz https://releases.opencode.ai/v1.14.48/opencode-linux-x64.tar.gz
```

解压并安装到系统路径：

```bash
tar -xzf opencode.tar.gz
sudo mv opencode-*/bin/opencode /usr/local/bin/
chmod +x /usr/local/bin/opencode

# 验证安装
opencode --version
```

### 2.2 方式二：从源码编译

```bash
# 克隆仓库
git clone https://github.com/opencode-ai/opencode.git
cd opencode

# 切换到目标版本
git checkout v1.14.48  # 或 feat/ha-architecture

# 安装依赖
bun install

# 编译
cd packages/opencode
bun run build

# 编译产物位于 dist/ 目录
ls -la dist/
```

编译产物结构：

```
dist/
├── opencode-darwin-arm64/
│   └── bin/opencode          # macOS ARM64 二进制
├── opencode-darwin-x64/
│   └── bin/opencode          # macOS Intel 二进制
├── opencode-linux-arm64/
│   └── bin/opencode          # Linux ARM64 二进制
├── opencode-linux-x64/
│   └── bin/opencode          # Linux x86_64 二进制
└── opencode-windows-x64/
    └── bin/opencode.exe      # Windows x86_64 二进制
```

### 2.3 方式三：开发模式运行

```bash
cd packages/opencode
bun run dev
```

---

## 3. 初始配置

### 3.1 API Key 配置

首次使用前，配置 LLM 提供商的 API Key：

```bash
# 方式一：环境变量 (推荐)
export ANTHROPIC_API_KEY="sk-ant-xxxxx"

# 方式二：写入 shell 配置
echo 'export ANTHROPIC_API_KEY="sk-ant-xxxxx"' >> ~/.zshrc
source ~/.zshrc
```

### 3.2 项目配置

在项目根目录创建 `opencode.json`：

```json
{
  "$schema": "https://opencode.ai/config.json"
}
```

最小化配置即可启动。高级配置选项见下方各章节。

### 3.3 数据目录

OpenCode 的运行时数据默认存储在 `~/.opencode/`：

```
~/.opencode/
├── data/
│   └── opencode.db        # SQLite 数据库 (会话、审计、用量)
├── config/                # 全局配置
└── cache/                 # 模型缓存
```

### 3.4 数据库初始化

首次启动时，OpenCode 会**自动执行所有数据库迁移**，创建包括以下核心表在内的完整数据库结构：

| 表名 | 用途 |
|------|------|
| `account` | 用户账户信息 |
| `account_state` | 当前活跃账户状态 |
| `session` | 会话记录 |
| `message` / `message_part` | 消息与消息部件 |
| `audit_log` | **审计日志** (v1.14.48 新增) |
| `user_usage` | **用户用量统计** (v1.14.48 新增) |

无需手动执行 SQL 脚本，首次启动后即可使用。

---

## 4. MCP 服务配置

### 4.1 本地 MCP 服务

配置本地进程启动的 MCP 服务：

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "filesystem-server": {
      "type": "local",
      "command": ["npx", "-y", "@modelcontextprotocol/server-filesystem", "/allowed/path"],
      "timeout": 30000
    },
    "sqlite-server": {
      "type": "local",
      "command": ["uvx", "mcp-server-sqlite", "--db-path", "/data/mydb.db"]
    }
  }
}
```

#### 配置字段说明

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `type` | `"local"` | ✅ | 本地进程模式 |
| `command` | `string[]` | ✅ | 启动命令和参数 |
| `timeout` | `number` | ❌ | 连接超时毫秒数，默认 60000 |
| `enabled` | `boolean` | ❌ | 是否启用，默认 `true` |

### 4.2 远程 MCP 服务

配置通过 HTTP 连接的远程 MCP 服务：

```json
{
  "mcp": {
    "remote-api": {
      "type": "remote",
      "url": "http://mcp-server.internal:8080/mcp",
      "timeout": 10000,
      "oauth": false
    }
  }
}
```

#### 配置字段说明

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `type` | `"remote"` | ✅ | 远程连接模式 |
| `url` | `string` | ✅ | 服务端点 URL |
| `timeout` | `number` | ❌ | 连接超时毫秒数 |
| `oauth` | `boolean` | ❌ | 是否启用 OAuth 认证 |
| `enabled` | `boolean` | ❌ | 是否启用，默认 `true` |

### 4.3 心跳自愈配置

MCP 心跳探活功能**默认启用**，运行参数如下：

| 参数 | 值 | 说明 |
|------|-----|------|
| 探活间隔 | 30 秒 | 固定值，不可通过配置修改 |
| 探活方法 | `listTools` | 调用 MCP 的工具列表接口验证活性 |
| 探活超时 | 5 秒 | 单次探活的超时限制 |
| 首次延迟 | 30 秒 | 服务启动后 30 秒开始第一次探活 |
| 失败策略 | 自动重连 | 探活失败后立即触发重连流程 |

心跳机制的完整状态转换：

```
                    ┌───────────────────────────────────┐
                    │         MCP 服务状态机              │
                    ├───────────────────────────────────┤
                    │                                   │
     add(config)    │   ┌───────────┐                  │
    ────────────────┼──►│ connected │◄──────────────┐   │
                    │   └─────┬─────┘               │   │
                    │         │                     │   │
                    │    心跳探活失败              重连成功  │
                    │         │                     │   │
                    │         ▼                     │   │
                    │   ┌───────────┐    自动重连    │   │
                    │   │  failed   │───────────────┘   │
                    │   └───────────┘                   │
                    │                                   │
     disconnect()   │   ┌───────────┐                  │
    ────────────────┼──►│ disabled  │                   │
                    │   └───────────┘                   │
                    └───────────────────────────────────┘
```

### 4.4 禁用指定 MCP 服务

```json
{
  "mcp": {
    "optional-server": {
      "type": "local",
      "command": ["node", "optional.js"],
      "enabled": false
    }
  }
}
```

设置 `enabled: false` 后，该服务不会建立连接，也不会被心跳监控。

---

## 5. HA 高可用架构配置

OpenCode 支持 HA (High Availability) 多节点部署模式。HA 模式通过环境变量**全量驱动**，无需修改 `opencode.json`。所有 HA 组件默认使用内存/文件后端（单机模式），通过切换环境变量可开启 Redis 和 MySQL 后端以支持多节点协同。

### 5.1 架构总览

```
                        ┌─────────────────────────────────────────┐
                        │              Load Balancer               │
                        └──────────┬────────────┬─────────────────┘
                                   │            │
                    ┌──────────────┴──┐  ┌──────┴──────────────┐
                    │   Node A        │  │   Node B            │
                    │ ┌─────────────┐ │  │ ┌─────────────┐     │
                    │ │ OpenCode    │ │  │ │ OpenCode    │     │
                    │ │ Server      │ │  │ │ Server      │     │
                    │ └──────┬──────┘ │  │ └──────┬──────┘     │
                    └────────┼────────┘  └────────┼────────────┘
                             │                    │
          ┌──────────────────┼────────────────────┼──────────┐
          │                  │                    │          │
    ┌─────┴─────┐    ┌──────┴──────┐     ┌───────┴───────┐  │
    │  Redis    │    │   MySQL     │     │ MySQL Replica │  │
    │  (Bus +   │    │  (Storage + │     │  (只读副本)     │  │
    │   Lock)   │    │   Lock +    │     │               │  │
    │           │    │   Data)     │     │               │  │
    └───────────┘    └─────────────┘     └───────────────┘  │
          │                                                  │
          └──────── 共享基础设施层 ────────────────────────────┘
```

### 5.2 快速开启 HA 模式

> [!IMPORTANT]
> 开启 HA 模式前，请确保 Redis 和 MySQL 实例已部署就绪。

**最小化 HA 配置（Redis 总线 + MySQL 存储）**：

```bash
# ── 必填 ──
export OPENCODE_BUS_TRANSPORT="redis"
export OPENCODE_REDIS_URL="redis://your-redis:6379"
export OPENCODE_STORAGE_ADAPTER="mysql"
export OPENCODE_STORAGE_MYSQL_URL="mysql://user:password@your-mysql:3306/opencode"

# ── 推荐 ──
export OPENCODE_LOCK_BACKEND="redis"   # 分布式锁使用 Redis
export OPENCODE_REGION="cn-east-1"     # 标识当前节点所在区域
```

启动后，OpenCode Server 会在启动日志中输出 HA 初始化结果：

```
[INFO] HA init starting
[INFO] HA config loaded { transport: "redis", lock: "redis", storage: "mysql", region: "cn-east-1" }
[INFO] HA transport created { connected: true }
[INFO] mysql connectivity verified
[INFO] HA init complete
```

### 5.3 Redis 配置详解

Redis 在 HA 架构中承担两个角色：**事件总线 (Bus)** 和 **分布式锁 (Lock)**。

#### 5.3.1 事件总线 (Bus Transport)

事件总线用于多节点间的实时事件广播（会话更新、状态同步等）。

| 环境变量 | 可选值 | 默认值 | 说明 |
|---------|--------|--------|------|
| `OPENCODE_BUS_TRANSPORT` | `memory` / `redis` | `memory` | 总线传输后端 |
| `OPENCODE_REDIS_URL` | Redis 连接字符串 | — | Redis 连接地址（transport=redis 时**必填**） |

```bash
# 开启 Redis 事件总线
export OPENCODE_BUS_TRANSPORT="redis"
export OPENCODE_REDIS_URL="redis://redis.internal:6379"

# 支持 Redis 认证
export OPENCODE_REDIS_URL="redis://:your-password@redis.internal:6379/0"

# 支持 Redis TLS
export OPENCODE_REDIS_URL="rediss://redis.internal:6380"
```

**工作原理**：

- 使用 `ioredis` 库建立 Pub/Sub 连接（独立的 publisher 和 subscriber 客户端）
- 通过 `opencode:bus:{region}` 频道广播事件
- 内置去重机制（最近 1000 条事件 ID 缓存）
- 自动重连：最多 10 次重试，指数退避（500ms → 30s）
- 同一 `nodeId` 发出的事件自动跳过（避免回环）

#### 5.3.2 分布式锁 (Lock Backend)

分布式锁用于保护并发写操作（会话修改、状态更新等）。

| 环境变量 | 可选值 | 默认值 | 说明 |
|---------|--------|--------|------|
| `OPENCODE_LOCK_BACKEND` | `memory` / `redis` / `mysql` | `memory` | 锁后端类型 |
| `OPENCODE_LOCK_TTL_MS` | `1000` ~ `300000` | `30000` | 锁自动过期时间（毫秒） |

```bash
# 使用 Redis 分布式锁（推荐）
export OPENCODE_LOCK_BACKEND="redis"
export OPENCODE_LOCK_TTL_MS="30000"
```

**Redis 锁实现特性**：

- 基于 `SET key value PX ttl NX` 原子操作
- Lua 脚本保证释放安全性（仅释放自己持有的锁）
- 支持锁续期 (`renew`)：通过 Lua 脚本原子地延长过期时间
- 最多 50 次重试，每次随机抖动 50~250ms
- 支持读写锁分离：读锁允许并发，写锁独占

### 5.4 MySQL 配置详解

MySQL 在 HA 架构中承担两个角色：**持久化存储 (Storage)** 和 **分布式锁 (Lock)**。

#### 5.4.1 持久化存储 (Storage Adapter)

| 环境变量 | 可选值 | 默认值 | 说明 |
|---------|--------|--------|------|
| `OPENCODE_STORAGE_ADAPTER` | `file` / `mysql` | `file` | 存储适配器类型 |
| `OPENCODE_STORAGE_MYSQL_URL` | MySQL 连接字符串 | — | 主库连接地址（adapter=mysql 时**必填**） |
| `OPENCODE_STORAGE_READ_REPLICA_URL` | MySQL 连接字符串 | — | 只读副本地址（可选，读写分离） |

```bash
# 开启 MySQL 存储
export OPENCODE_STORAGE_ADAPTER="mysql"
export OPENCODE_STORAGE_MYSQL_URL="mysql://opencode_user:strong_password@mysql.internal:3306/opencode"

# 可选：读写分离（读操作走副本）
export OPENCODE_STORAGE_READ_REPLICA_URL="mysql://opencode_reader:password@mysql-replica.internal:3306/opencode"
```

**MySQL 存储特性**：

- 自动创建 `opencode_kv` 键值表（首次连接时）
- 连接池：默认 10 个连接，10 秒超时，启用 KeepAlive
- 乐观并发控制：通过 `version` 字段实现 Compare-and-Swap
- 事务级更新：`update()` 使用 `FOR UPDATE` 行锁保证一致性
- 支持 JSON 列存储复杂数据结构

**MySQL 数据库准备**：

```sql
-- 1. 创建数据库
CREATE DATABASE opencode CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 2. 创建用户并授权
CREATE USER 'opencode_user'@'%' IDENTIFIED BY 'strong_password';
GRANT ALL PRIVILEGES ON opencode.* TO 'opencode_user'@'%';

-- 3. 如果使用读写分离，为只读副本创建用户
CREATE USER 'opencode_reader'@'%' IDENTIFIED BY 'reader_password';
GRANT SELECT ON opencode.* TO 'opencode_reader'@'%';

FLUSH PRIVILEGES;
```

> [!NOTE]
> MySQL 迁移在 OpenCode 首次启动时**自动执行**。迁移会创建 15 张核心数据表（project、account、session、message 等），无需手动导入 SQL。

#### 5.4.2 MySQL 分布式锁

如果不想部署 Redis，也可以使用 MySQL 的 `GET_LOCK()` / `RELEASE_LOCK()` 函数实现分布式锁：

```bash
export OPENCODE_LOCK_BACKEND="mysql"
# 复用 OPENCODE_STORAGE_MYSQL_URL 中的连接
```

**注意**：MySQL 锁性能不如 Redis，适合低并发场景。高并发场景推荐 Redis 锁。

### 5.5 熔断器配置 (Circuit Breaker)

熔断器用于保护 LLM Provider 调用，防止级联故障：

| 环境变量 | 默认值 | 说明 |
|---------|--------|------|
| `OPENCODE_CIRCUIT_BREAKER_ENABLED` | `false` | 是否启用熔断器 |
| `OPENCODE_CIRCUIT_BREAKER_THRESHOLD` | `5` | 触发熔断的失败次数阈值 |
| `OPENCODE_CIRCUIT_BREAKER_WINDOW_MS` | `60000` | 统计窗口时长（毫秒） |
| `OPENCODE_CIRCUIT_BREAKER_RECOVERY_MS` | `30000` | 熔断恢复探测等待时间（毫秒） |

```bash
# 开启熔断器
export OPENCODE_CIRCUIT_BREAKER_ENABLED="true"
export OPENCODE_CIRCUIT_BREAKER_THRESHOLD="5"      # 60 秒内 5 次失败触发熔断
export OPENCODE_CIRCUIT_BREAKER_WINDOW_MS="60000"
export OPENCODE_CIRCUIT_BREAKER_RECOVERY_MS="30000" # 30 秒后进入 half-open 探测
```

**熔断器状态机**：

```
  ┌────────┐    失败次数 ≥ 阈值    ┌────────┐   recoveryMs 后   ┌───────────┐
  │ closed │──────────────────────►│  open  │────────────────────►│ half-open │
  │ (正常)  │                      │ (熔断)  │                    │  (探测)    │
  └────────┘◄─────────────────────┘────────┘◄───────────────────┘───────────┘
        ▲     探测成功                          探测失败 → 回到 open
        └─────────────────────────────────────────────────────────────────────
```

### 5.6 限流配置 (Rate Limiting)

| 环境变量 | 默认值 | 说明 |
|---------|--------|------|
| `OPENCODE_RATE_LIMIT_ENABLED` | `false` | 是否启用 API 限流 |
| `OPENCODE_RATE_LIMIT_RPM` | `60` | 每分钟最大请求数 |

```bash
export OPENCODE_RATE_LIMIT_ENABLED="true"
export OPENCODE_RATE_LIMIT_RPM="120"
```

### 5.7 优雅停机配置 (Graceful Shutdown)

| 环境变量 | 默认值 | 说明 |
|---------|--------|------|
| `OPENCODE_SHUTDOWN_GRACE_SECONDS` | `30` | 信号接收后的宽限期（等待 LB 摘流） |
| `OPENCODE_SHUTDOWN_TIMEOUT_SECONDS` | `60` | 等待请求排空的最长超时 |

```bash
export OPENCODE_SHUTDOWN_GRACE_SECONDS="30"
export OPENCODE_SHUTDOWN_TIMEOUT_SECONDS="60"
```

**停机流程**：

1. 收到 `SIGTERM` → 进入宽限期（等待负载均衡器摘除节点）
2. 宽限期结束 → 标记为 draining，拒绝新请求
3. 等待所有在途请求完成或超时
4. 停止事件总线 → 断开 Redis/Transport 连接
5. 进程退出

### 5.8 Observability 配置

| 环境变量 | 默认值 | 说明 |
|---------|--------|------|
| `OPENCODE_METRICS_ENABLED` | `false` | 是否启用 OpenTelemetry 指标 |
| `OPENCODE_OTEL_ENDPOINT` | — | OTLP HTTP 导出端点 |
| `OPENCODE_REGION` | `default` | 节点所在区域标识 |

```bash
export OPENCODE_METRICS_ENABLED="true"
export OPENCODE_OTEL_ENDPOINT="http://otel-collector.internal:4318"
export OPENCODE_REGION="cn-east-1"
```

### 5.9 健康检查端点

HA 模式下，OpenCode Server 自动暴露两个健康检查端点：

| 端点 | 方法 | 用途 | K8s 对应探针 |
|------|------|------|------------|
| `/health` | GET | 存活检查 | `livenessProbe` |
| `/ready` | GET | 就绪检查 | `readinessProbe` |

```bash
# 存活检查
curl http://localhost:3000/health
# {"status":"ok","nodeId":"uuid","region":"cn-east-1","uptime":3600}

# 就绪检查 (检查 transport 连接 + 是否在 draining)
curl http://localhost:3000/ready
# {"status":"ready"}
# 或 503: {"status":"not_ready","reason":"transport disconnected"}
```

### 5.10 完整 HA 环境变量一览

| 环境变量 | 类别 | 可选值 | 默认值 | 说明 |
|---------|------|--------|--------|------|
| `OPENCODE_BUS_TRANSPORT` | Bus | `memory` / `redis` | `memory` | 事件总线后端 |
| `OPENCODE_REDIS_URL` | Bus/Lock | 连接字符串 | — | Redis 地址 |
| `OPENCODE_LOCK_BACKEND` | Lock | `memory` / `redis` / `mysql` | `memory` | 分布式锁后端 |
| `OPENCODE_LOCK_TTL_MS` | Lock | `1000`~`300000` | `30000` | 锁 TTL |
| `OPENCODE_STORAGE_ADAPTER` | Storage | `file` / `mysql` | `file` | 存储适配器 |
| `OPENCODE_STORAGE_MYSQL_URL` | Storage/Lock | 连接字符串 | — | MySQL 主库地址 |
| `OPENCODE_STORAGE_READ_REPLICA_URL` | Storage | 连接字符串 | — | MySQL 只读副本 |
| `OPENCODE_CIRCUIT_BREAKER_ENABLED` | Resilience | `true` / `false` | `false` | 熔断器开关 |
| `OPENCODE_CIRCUIT_BREAKER_THRESHOLD` | Resilience | `1`~ | `5` | 熔断触发阈值 |
| `OPENCODE_CIRCUIT_BREAKER_WINDOW_MS` | Resilience | `1`~ | `60000` | 熔断窗口 |
| `OPENCODE_CIRCUIT_BREAKER_RECOVERY_MS` | Resilience | `1`~ | `30000` | 熔断恢复等待 |
| `OPENCODE_RATE_LIMIT_ENABLED` | Resilience | `true` / `false` | `false` | 限流开关 |
| `OPENCODE_RATE_LIMIT_RPM` | Resilience | `1`~`10000` | `60` | 每分钟请求限额 |
| `OPENCODE_SHUTDOWN_GRACE_SECONDS` | Lifecycle | `0`~`300` | `30` | 停机宽限期 |
| `OPENCODE_SHUTDOWN_TIMEOUT_SECONDS` | Lifecycle | `1`~`600` | `60` | 停机超时 |
| `OPENCODE_METRICS_ENABLED` | Observability | `true` / `false` | `false` | 指标开关 |
| `OPENCODE_OTEL_ENDPOINT` | Observability | URL | — | OTLP 端点 |
| `OPENCODE_REGION` | Identity | 字符串 | `default` | 区域标识 |

> [!WARNING]
> **依赖约束自动校验**：启动时会自动检查环境变量依赖关系。例如设置 `OPENCODE_BUS_TRANSPORT=redis` 但未设置 `OPENCODE_REDIS_URL` 会立即报错退出。

### 5.11 部署拓扑推荐

#### 场景一：单机开发（默认）

无需任何 HA 配置，所有组件使用内存/文件后端。

```bash
# 无需额外环境变量
opencode
```

#### 场景二：团队共享（2~5 人）

使用 Redis 总线 + MySQL 存储，单 OpenCode 节点。

```bash
export OPENCODE_BUS_TRANSPORT="redis"
export OPENCODE_REDIS_URL="redis://redis:6379"
export OPENCODE_STORAGE_ADAPTER="mysql"
export OPENCODE_STORAGE_MYSQL_URL="mysql://user:pass@mysql:3306/opencode"
export OPENCODE_LOCK_BACKEND="redis"
```

#### 场景三：生产多节点（K8s）

完整 HA 配置 + 熔断 + 限流 + 优雅停机。

```bash
# K8s ConfigMap 中配置
OPENCODE_BUS_TRANSPORT=redis
OPENCODE_LOCK_BACKEND=redis
OPENCODE_STORAGE_ADAPTER=mysql
OPENCODE_CIRCUIT_BREAKER_ENABLED=true
OPENCODE_RATE_LIMIT_ENABLED=true
OPENCODE_RATE_LIMIT_RPM=120
OPENCODE_SHUTDOWN_GRACE_SECONDS=30
OPENCODE_SHUTDOWN_TIMEOUT_SECONDS=60
OPENCODE_REGION=cn-east-1

# K8s Secret 中配置
OPENCODE_REDIS_URL=redis://:password@redis-cluster:6379
OPENCODE_STORAGE_MYSQL_URL=mysql://opencode:password@mysql-primary:3306/opencode
OPENCODE_STORAGE_READ_REPLICA_URL=mysql://opencode_reader:password@mysql-replica:3306/opencode
```

---

## 6. 多用户环境部署

### 6.1 团队使用场景

在团队环境中，每位成员需要独立登录以启用用量统计和审计归属：

```bash
# 每位成员在各自的终端中执行
opencode login
```

登录后的效果：

- `audit_log.account_id` 自动填充当前用户 ID
- `user_usage` 表按 `account_id` 隔离统计
- 未登录用户的操作仍会记录审计日志（`account_id` 为 NULL），但不参与用量统计

### 6.2 用户身份与数据关系

```
┌────────────────────────────────────────────────┐
│  account 表                                     │
│  ┌──────────┬──────────────────┬──────────────┐ │
│  │ id       │ email            │ url          │ │
│  ├──────────┼──────────────────┼──────────────┤ │
│  │ acct_001 │ alice@corp.com   │ api.opencode │ │
│  │ acct_002 │ bob@corp.com     │ api.opencode │ │
│  └──────────┴──────────────────┴──────────────┘ │
│                                                 │
│  user_usage 表 (每用户一行，增量累加)              │
│  ┌──────────┬──────────┬───────────┬───────────┐│
│  │account_id│tok_input │tok_output │lines_gen  ││
│  ├──────────┼──────────┼───────────┼───────────┤│
│  │ acct_001 │ 125,000  │ 89,000    │ 3,420     ││
│  │ acct_002 │ 87,000   │ 62,000    │ 2,180     ││
│  └──────────┴──────────┴───────────┴───────────┘│
│                                                 │
│  audit_log 表 (按时间追加)                        │
│  ┌──────┬──────────┬──────────────┬────────────┐│
│  │ id   │account_id│ action       │ details    ││
│  ├──────┼──────────┼──────────────┼────────────┤│
│  │ uuid1│ acct_001 │ session_start│ {sid:...}  ││
│  │ uuid2│ acct_001 │ tool_call    │ {tool:...} ││
│  │ uuid3│ NULL     │ tool_call    │ {tool:...} ││ ← 匿名操作
│  └──────┴──────────┴──────────────┴────────────┘│
└────────────────────────────────────────────────┘
```

### 6.3 管理员用量查询

管理员可通过 SQLite 查询团队整体用量：

```bash
# 团队用量排行榜
sqlite3 ~/.opencode/data/opencode.db "
  SELECT a.email,
         u.tokens_input,
         u.tokens_output,
         u.lines_generated,
         datetime(u.time_updated, 'unixepoch', 'localtime') as last_active
  FROM user_usage u
  JOIN account a ON u.account_id = a.id
  ORDER BY u.tokens_input DESC;
"

# 团队总消耗
sqlite3 ~/.opencode/data/opencode.db "
  SELECT COUNT(DISTINCT account_id) as users,
         SUM(tokens_input) as total_input,
         SUM(tokens_output) as total_output,
         SUM(lines_generated) as total_lines
  FROM user_usage;
"

# 某用户的审计轨迹
sqlite3 ~/.opencode/data/opencode.db "
  SELECT action,
         json_extract(details, '$.tool') as tool,
         datetime(time_created, 'unixepoch', 'localtime') as time
  FROM audit_log
  WHERE account_id = (SELECT id FROM account WHERE email = 'alice@corp.com')
  ORDER BY time_created DESC
  LIMIT 50;
"
```

---

## 7. 容器化部署

### 7.1 Docker 部署

项目提供了生产级 Dockerfile，位于 `packages/opencode/deploy/`：

```bash
# 构建镜像
cd packages/opencode
docker build -f deploy/Dockerfile -t opencode:latest ../..

# 运行容器
docker run -d \
  --name opencode \
  -e ANTHROPIC_API_KEY="sk-ant-xxxxx" \
  -v opencode-data:/root/.opencode \
  -p 8080:8080 \
  opencode:latest
```

### 7.2 Kubernetes 部署

项目在 `packages/opencode/deploy/k8s/` 下提供了完整的 K8s 清单文件：

```bash
# 创建 Secret (API Key)
kubectl apply -f deploy/k8s/secret.yaml

# 部署 ConfigMap
kubectl apply -f deploy/k8s/configmap.yaml

# 部署应用
kubectl apply -f deploy/k8s/deployment.yaml
kubectl apply -f deploy/k8s/service.yaml

# 可选：水平自动扩缩 (HPA) + Pod 中断预算 (PDB)
kubectl apply -f deploy/k8s/hpa.yaml
kubectl apply -f deploy/k8s/pdb.yaml
```

K8s 清单概览：

| 文件 | 资源类型 | 说明 |
|------|---------|------|
| `secret.yaml` | Secret | API Key 加密存储 |
| `configmap.yaml` | ConfigMap | 应用配置参数 |
| `deployment.yaml` | Deployment | 主应用部署 |
| `service.yaml` | Service | 服务暴露 |
| `hpa.yaml` | HPA | 水平自动扩缩容 |
| `pdb.yaml` | PodDisruptionBudget | 滚动更新保护 |

### 7.3 持久化存储

容器化部署时，务必将数据目录挂载为持久卷：

```yaml
volumes:
  - name: opencode-data
    persistentVolumeClaim:
      claimName: opencode-pvc

volumeMounts:
  - name: opencode-data
    mountPath: /root/.opencode
```

数据目录中包含：

- SQLite 数据库（会话、审计日志、用量统计）
- 用户配置和缓存

---

## 8. 安装验证

### 8.1 基础验证

```bash
# 1. 版本检查
opencode --version
# 预期: 1.14.48 或更高版本

# 2. 数据库表验证
sqlite3 ~/.opencode/data/opencode.db ".tables"
# 预期输出中应包含: audit_log  user_usage
```

### 8.2 功能验证

```bash
# 3. 启动 OpenCode 并发送一条测试消息
opencode
# 输入: "hello, what's 1+1?"
# 等待回复完成

# 4. 验证审计日志已写入
sqlite3 ~/.opencode/data/opencode.db \
  "SELECT action, time_created FROM audit_log ORDER BY time_created DESC LIMIT 5;"
# 预期输出: session_start 和 step_finish 记录
```

### 8.3 MCP 验证

```bash
# 5. 如果配置了 MCP 服务，检查连接状态
# 在 OpenCode 交互界面中观察 MCP 服务状态

# 6. 模拟 MCP 服务抖动 (可选)
# 手动停止 MCP 服务进程，等待 30 秒
# 观察日志中的 "mcp heartbeat failed" 和自动重连信息
# 重启 MCP 服务进程，确认自动恢复
```

### 8.4 完整验证清单

| # | 验证项 | 预期结果 | 通过 |
|---|--------|---------|------|
| 1 | `opencode --version` | 输出正确版本号 | ☐ |
| 2 | 数据库表 `audit_log` 存在 | `.tables` 包含 `audit_log` | ☐ |
| 3 | 数据库表 `user_usage` 存在 | `.tables` 包含 `user_usage` | ☐ |
| 4 | 发送消息后审计日志有记录 | `SELECT` 返回 `session_start` | ☐ |
| 5 | 登录用户发送消息后用量有统计 | `user_usage` 有对应行 | ☐ |
| 6 | MCP 服务正常连接 | 状态为 `connected` | ☐ |
| 7 | MCP 服务重启后自动恢复 | 30 秒内恢复 `connected` | ☐ |

---

## 9. 卸载与清理

### 9.1 卸载二进制

```bash
# 删除二进制文件
sudo rm /usr/local/bin/opencode
```

### 9.2 清理数据

```bash
# 删除所有运行时数据（会话、审计、配置等）
rm -rf ~/.opencode/

# 删除项目配置
rm opencode.json
```

### 9.3 容器清理

```bash
# Docker
docker stop opencode && docker rm opencode
docker rmi opencode:latest
docker volume rm opencode-data

# Kubernetes
kubectl delete -f deploy/k8s/
```

---

## 附录 A：数据库 Schema 参考

### audit_log

```sql
CREATE TABLE audit_log (
    id           TEXT PRIMARY KEY,
    account_id   TEXT REFERENCES account(id) ON DELETE SET NULL,
    action       TEXT NOT NULL,
    details      TEXT,           -- JSON
    time_created INTEGER NOT NULL,
    time_updated INTEGER NOT NULL
);
```

### user_usage

```sql
CREATE TABLE user_usage (
    account_id      TEXT PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
    tokens_input    INTEGER NOT NULL DEFAULT 0,
    tokens_output   INTEGER NOT NULL DEFAULT 0,
    lines_generated INTEGER NOT NULL DEFAULT 0,
    time_created    INTEGER NOT NULL,
    time_updated    INTEGER NOT NULL
);
```

---

## 附录 B：环境变量完整参考

### LLM Provider

| 变量 | 说明 | 示例 |
|------|------|------|
| `ANTHROPIC_API_KEY` | Anthropic API 密钥 | `sk-ant-xxxxx` |
| `OPENAI_API_KEY` | OpenAI API 密钥 | `sk-xxxxx` |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Google AI 密钥 | `AIzaSyxxxxx` |

### 应用配置

| 变量 | 说明 | 示例 |
|------|------|------|
| `OPENCODE_DATA_DIR` | 自定义数据目录 | `/opt/opencode/data` |

### HA 高可用

| 变量 | 说明 | 默认值 | 示例 |
|------|------|--------|------|
| `OPENCODE_BUS_TRANSPORT` | 事件总线后端 | `memory` | `redis` |
| `OPENCODE_REDIS_URL` | Redis 连接地址 | — | `redis://:pass@redis:6379` |
| `OPENCODE_LOCK_BACKEND` | 分布式锁后端 | `memory` | `redis` / `mysql` |
| `OPENCODE_LOCK_TTL_MS` | 锁自动过期时间 | `30000` | `30000` |
| `OPENCODE_STORAGE_ADAPTER` | 存储适配器类型 | `file` | `mysql` |
| `OPENCODE_STORAGE_MYSQL_URL` | MySQL 主库地址 | — | `mysql://user:pass@host:3306/db` |
| `OPENCODE_STORAGE_READ_REPLICA_URL` | MySQL 只读副本 | — | `mysql://reader:pass@replica:3306/db` |
| `OPENCODE_CIRCUIT_BREAKER_ENABLED` | 熔断器开关 | `false` | `true` |
| `OPENCODE_CIRCUIT_BREAKER_THRESHOLD` | 熔断触发阈值 | `5` | `5` |
| `OPENCODE_CIRCUIT_BREAKER_WINDOW_MS` | 熔断统计窗口 | `60000` | `60000` |
| `OPENCODE_CIRCUIT_BREAKER_RECOVERY_MS` | 熔断恢复等待 | `30000` | `30000` |
| `OPENCODE_RATE_LIMIT_ENABLED` | 限流开关 | `false` | `true` |
| `OPENCODE_RATE_LIMIT_RPM` | 每分钟请求限额 | `60` | `120` |
| `OPENCODE_SHUTDOWN_GRACE_SECONDS` | 停机宽限期 | `30` | `30` |
| `OPENCODE_SHUTDOWN_TIMEOUT_SECONDS` | 停机超时 | `60` | `60` |
| `OPENCODE_METRICS_ENABLED` | 指标采集开关 | `false` | `true` |
| `OPENCODE_OTEL_ENDPOINT` | OTLP 导出端点 | — | `http://otel:4318` |
| `OPENCODE_REGION` | 节点区域标识 | `default` | `cn-east-1` |
