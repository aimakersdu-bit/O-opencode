# 高可用（HA）架构移植计划

## 参考来源

基于 `/Users/bigc/opencode`（开源版 v1.1.19+）的未提交改动，该版本正在开发多节点高可用部署能力。

---

## 架构概览

```
                    ┌─────────────────────────────────────────┐
                    │              Load Balancer               │
                    └────────────┬───────────────┬────────────┘
                                 │               │
                    ┌────────────▼──┐   ┌───────▼────────────┐
                    │  Node A       │   │  Node B            │
                    │  opencode     │   │  opencode          │
                    │  serve        │   │  serve             │
                    └───┬───┬───┬──┘   └──┬───┬───┬─────────┘
                        │   │   │         │   │   │
              ┌─────────▼───▼───▼─────────▼───▼───▼──────────┐
              │                                               │
              │   Redis (Bus + Lock)      MySQL (Storage)     │
              │                                               │
              └───────────────────────────────────────────────┘
```

**核心思路：** 将 opencode 从单机工具改造为可水平扩展的无状态服务，通过外部中间件（Redis/MySQL）实现状态共享。

---

## 组件清单

### 1. 事件总线（Bus Transport）

| 组件 | 文件 | 说明 |
|------|------|------|
| Transport 接口 | `src/bus/transport.ts` | 定义 publish/subscribe/unsubscribe/isConnected |
| Transport 工厂 | `src/bus/transport-factory.ts` | 根据环境变量选择 memory 或 redis |
| Memory Transport | `src/bus/transports/memory.ts` | 单机模式（默认，无外部依赖） |
| Redis Transport | `src/bus/transports/redis.ts` | 多节点模式，Redis Pub/Sub |
| Bus 改造 | `src/bus/index.ts` | 发布时同步推送到 transport；订阅时接收远程事件 |

**关键设计：**
- 双 Redis 连接（pub/sub 分离，Redis 要求）
- 按 region 分频道（`opencode:bus:{region}`）+ 全局频道
- 事件去重（bounded set，最多 1000 条 eventId）
- 自过滤（跳过自己发出的事件）

### 2. 分布式锁（Lock）

| 组件 | 文件 | 说明 |
|------|------|------|
| Backend 接口 | `src/lock/backend.ts` | acquireRead/acquireWrite，返回 LockHandle |
| Lock 工厂 | `src/lock/factory.ts` | 根据配置选择 memory/redis/mysql |
| Memory Backend | `src/lock/backends/memory.ts` | 单机模式 |
| Redis Backend | `src/lock/backends/redis.ts` | Redlock 风格，Lua 脚本保证原子性 |
| MySQL Backend | `src/lock/backends/mysql.ts` | GET_LOCK / RELEASE_LOCK |

**关键设计：**
- 读写锁分离（acquireRead / acquireWrite）
- TTL 自动过期 + 手动续期（renew）
- `Symbol.dispose` 支持（`using` 语法自动释放）
- Redis 实现用 SET NX PX + Lua 脚本保证安全释放
- 重试 50 次，带 jitter

### 3. 存储适配器（Storage Adapter）

| 组件 | 文件 | 说明 |
|------|------|------|
| Adapter 接口 | `src/storage/adapter.ts` | read/write/update/remove/list |
| File Adapter | `src/storage/adapters/file.ts` | 本地文件系统（默认） |
| MySQL Adapter | `src/storage/adapters/mysql.ts` | 共享存储 |
| Storage 工厂 | `src/storage/factory.ts` | 根据配置选择 |

**关键设计：**
- 乐观并发控制（version 字段 + expectedVersion 检查）
- ConcurrencyConflictError 用于冲突检测
- MySQL 用 `VARCHAR(512) PRIMARY KEY` 存储复合 key（JSON 序列化）
- `update` 方法用 `SELECT ... FOR UPDATE` 保证事务隔离
- 支持读写分离（readReplicaUrl）
- value 字段使用 `JSON` 类型（MySQL 5.7+）

### 4. 熔断器（Circuit Breaker）

| 组件 | 文件 | 说明 |
|------|------|------|
| CircuitBreaker | `src/provider/circuit-breaker.ts` | per-provider 熔断 |

**关键设计：**
- 三态：closed → open → half-open
- 滑动窗口计数失败次数
- 超过阈值自动熔断，恢复超时后半开探测
- 全局注册表（按 providerId）

### 5. 服务端增强

| 组件 | 文件 | 说明 |
|------|------|------|
| Health Check | `src/server/health.ts` | /health（存活）+ /ready（就绪） |
| Graceful Shutdown | `src/server/shutdown.ts` | 信号处理 + 排空 + 断开 transport |
| Rate Limit | `src/server/middleware/rate-limit.ts` | 滑动窗口限流 |
| Inflight Tracking | `src/server/middleware/inflight.ts` | 在途请求计数 + 排空模式 |
| Correlation ID | `src/server/middleware/correlation.ts` | 请求追踪 |
| Metrics | `src/server/middleware/metrics.ts` | 指标采集 |

### 6. 节点身份

| 组件 | 文件 | 说明 |
|------|------|------|
| NodeIdentity | `src/node/identity.ts` | 每个进程唯一 ID + region 标识 |

### 7. 部署

| 文件 | 说明 |
|------|------|
| `deploy/k8s/deployment.yaml` | 2 副本，滚动更新，健康检查 |
| `deploy/k8s/hpa.yaml` | CPU 70% 自动扩缩（2-10 副本） |
| `deploy/k8s/pdb.yaml` | Pod 中断预算 |
| `deploy/k8s/service.yaml` | ClusterIP Service |
| `deploy/k8s/configmap.yaml` | 环境变量配置 |
| `deploy/k8s/secret.yaml` | 密钥模板 |
| `Dockerfile` | 容器化构建 |

---

## 配置 Schema（环境变量）

```bash
# ─── Bus ───
OPENCODE_BUS_TRANSPORT=redis          # memory | redis
OPENCODE_REDIS_URL=redis://redis:6379

# ─── Lock ───
OPENCODE_LOCK_BACKEND=redis           # memory | redis | mysql
OPENCODE_LOCK_TTL_MS=30000

# ─── Storage ───
OPENCODE_STORAGE_ADAPTER=mysql        # file | mysql
OPENCODE_STORAGE_MYSQL_URL=mysql://user:pass@host:3306/opencode
OPENCODE_STORAGE_READ_REPLICA_URL=mysql://user:pass@replica:3306/opencode  # 可选

# ─── Circuit Breaker ───
OPENCODE_CIRCUIT_BREAKER_ENABLED=true
OPENCODE_CIRCUIT_BREAKER_THRESHOLD=5
OPENCODE_CIRCUIT_BREAKER_RECOVERY_MS=30000

# ─── Rate Limit ───
OPENCODE_RATE_LIMIT_ENABLED=true
OPENCODE_RATE_LIMIT_RPM=60

# ─── Shutdown ───
OPENCODE_SHUTDOWN_TIMEOUT_SECONDS=60
OPENCODE_SHUTDOWN_GRACE_SECONDS=30

# ─── Observability ───
OPENCODE_METRICS_ENABLED=true
OPENCODE_OTEL_ENDPOINT=http://otel-collector:4318
OPENCODE_LOG_FORMAT=json

# ─── Security ───
OPENCODE_MTLS_ENABLED=true
OPENCODE_TLS_CERT_PATH=/certs/tls.crt
OPENCODE_TLS_KEY_PATH=/certs/tls.key
OPENCODE_TLS_CA_PATH=/certs/ca.crt

# ─── MCP ───
OPENCODE_MCP_MODE=shared              # local | shared
OPENCODE_MCP_PROXY_URL=http://mcp-proxy:8080

# ─── Node ───
OPENCODE_REGION=cn-east-1
```

---

## 移植计划（到 bai 分支 v1.14.48）

### Phase 1：基础设施（无破坏性改动）

**目标：** 添加 HA 基础组件，默认 memory 模式，行为与现有完全一致。

| 步骤 | 内容 | 依赖 |
|------|------|------|
| 1.1 | 移植 `src/node/identity.ts` | 无 |
| 1.2 | 移植 `src/bus/transport.ts` + `transports/memory.ts` | 1.1 |
| 1.3 | 移植 `src/bus/transport-factory.ts` | 1.2 |
| 1.4 | 移植 `src/lock/backend.ts` + `backends/memory.ts` + `factory.ts` | 无 |
| 1.5 | 移植 `src/storage/adapter.ts` + `adapters/file.ts` + `factory.ts` | 无 |
| 1.6 | 移植 `src/config/ha-config.ts`（适配 MySQL） | 1.1-1.5 |
| 1.7 | 移植 `src/server/middleware/inflight.ts` + `correlation.ts` | 无 |
| 1.8 | 移植 `src/server/health.ts` | 1.3 |
| 1.9 | 移植 `src/server/shutdown.ts` | 1.3, 1.7 |
| 1.10 | 改造 `src/bus/index.ts`（添加 transport 发布/订阅） | 1.3 |

**验证：** 默认配置下行为不变，所有现有测试通过。

### Phase 2：外部后端支持

**目标：** 添加 Redis/MySQL 实现，支持多节点部署。

| 步骤 | 内容 | 依赖 |
|------|------|------|
| 2.1 | 添加 `ioredis` 依赖 | - |
| 2.2 | 移植 `src/bus/transports/redis.ts` | Phase 1 |
| 2.3 | 移植 `src/lock/backends/redis.ts` | Phase 1 |
| 2.4 | 添加 `mysql2` 依赖 | - |
| 2.5 | 实现 `src/storage/adapters/mysql.ts` | Phase 1 |
| 2.6 | 实现 `src/lock/backends/mysql.ts`（GET_LOCK/RELEASE_LOCK） | Phase 1 |
| 2.7 | 改造 `src/storage/storage.ts`（使用 adapter 接口） | 2.5 |

**验证：** 配置 Redis/MySQL 后多实例能共享状态。

### Phase 3：服务端增强

**目标：** 生产级服务端能力。

| 步骤 | 内容 | 依赖 |
|------|------|------|
| 3.1 | 移植 `src/provider/circuit-breaker.ts` | 无 |
| 3.2 | 移植 `src/server/middleware/rate-limit.ts` | 无 |
| 3.3 | 移植 `src/server/middleware/metrics.ts` | 无 |
| 3.4 | 集成 health/ready 到 server.ts | Phase 1 |
| 3.5 | 集成 shutdown 到 server.ts | Phase 1 |
| 3.6 | 集成 rate-limit + inflight 到 server.ts | 3.2 |

**验证：** /health、/ready 正常响应；graceful shutdown 排空请求。

### Phase 4：部署

**目标：** 容器化 + K8s 部署。

| 步骤 | 内容 | 依赖 |
|------|------|------|
| 4.1 | 更新 Dockerfile | Phase 2 |
| 4.2 | 移植 `deploy/k8s/` 全部 manifest | 4.1 |
| 4.3 | 编写部署文档 | 4.2 |

---

## 注意事项

### 与 bai 分支的兼容性

1. **Bus 改造**：v1.14.48 的 Bus 使用 Effect 框架（`InstanceState`），开源版用的是简单的 Map。需要适配 Effect 的 Layer/Service 模式。
2. **Storage 改造**：v1.14.48 用 SQLite（drizzle ORM），开源版用文件系统。MySQL adapter 需要替换 SQLite 的 session/message 存储，改动较大。
3. **Lock**：v1.14.48 的 `src/util/lock.ts` 已有本地锁实现，需要替换为 backend 接口。
4. **插件兼容**：claw.ts 插件不受影响，HA 改造对插件层透明。

### 风险点

- **Storage 迁移**：从 SQLite 迁移到 MySQL 需要数据迁移工具（`src/cli/cmd/migrate.ts`）
- **Session 亲和性**：WebSocket/SSE 连接需要 sticky session 或通过 Bus 广播
- **MCP 共享模式**：多节点共享 MCP server 需要代理层

### MySQL 特殊考虑

- **JSON 类型**：MySQL 5.7+ 原生支持 JSON 列，可直接存储结构化数据
- **分布式锁**：使用 `GET_LOCK(name, timeout)` / `RELEASE_LOCK(name)` 实现，比 Advisory Lock 更简单
- **复合 Key**：MySQL 中用 `VARCHAR(512)` + JSON 序列化替代 PostgreSQL 的 `text[]`，或拆分为 `key_prefix` + `key_suffix` 两列
- **事务隔离**：`SELECT ... FOR UPDATE` 在 InnoDB 中完全支持
- **连接池**：使用 `mysql2` 的 pool 模式，配合 `waitForConnections: true`

### 默认行为不变原则

所有新组件默认使用 memory/file 后端，不引入外部依赖。只有显式配置环境变量时才启用 Redis/MySQL。这保证：
- 单机开发体验不变
- 现有部署无需改动
- 渐进式升级到 HA

---

## 优先级建议

如果目标是**私有化多人部署**，建议优先级：

1. **Phase 1 + Health + Shutdown**（1-2 天）— 立即可用于容器化部署
2. **Phase 3 Circuit Breaker + Rate Limit**（1 天）— 生产稳定性
3. **Phase 2 Redis Bus**（1 天）— 多实例事件同步
4. **Phase 2 MySQL Storage**（2-3 天）— 最复杂，需要迁移工具
5. **Phase 4 K8s**（1 天）— 部署 manifest

总计约 **6-8 天**工作量。
