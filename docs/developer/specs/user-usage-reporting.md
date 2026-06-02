# 用户用量上报（User Usage Reporting）

## 1. 背景与目标

### 1.1 背景

在私有部署环境中，opencode 通过 AD（Active Directory）认证管理用户身份。管理员需要了解每个用户的 AI 编程助手使用情况，以便进行资源规划、成本分摊和合规审计。

当前系统已具备以下基础设施：

| 能力               | 现有实现                                                    |
| ------------------ | ----------------------------------------------------------- |
| 用户身份           | `OPENCODE_USERNAME` 环境变量（AD 认证注入）                 |
| Token 统计         | `session.tokens`（input/output/reasoning/cache.read/write） |
| 事件总线           | `GlobalBus` + `SyncEvent` 系统                              |
| 可靠出站队列       | Outbox 模式（参考 Claw 插件实现，支持 SQLite / 内存双模）   |
| 插件钩子           | `event`、`tool.execute.after`、`experimental.text.complete`  |
| HA 存储            | MySQL `opencode_kv` 表、SQLite 本地存储                     |

### 1.2 目标

- **统计维度**：按用户 × 日期聚合，记录代码生成行数、Token 用量（输入/输出/推理/缓存）
- **可靠上报**：数据先持久化到本地，再通过 Outbox 模式可靠投递到集中服务端
- **零上游修改**：通过独立的内置插件（`src/plugin/usage.ts`）实现，不修改 Claw 插件和 upstream 源码
- **可扩展**：上报目标可配置，支持内部统计平台、数据仓库等多种后端

---

## 2. 术语定义

| 术语           | 含义                                                                |
| -------------- | ------------------------------------------------------------------- |
| **Usage Day**  | 以 UTC 日期为边界的一个自然日（`YYYY-MM-DD`）                       |
| **Usage Record** | 一条用户 × 日期粒度的聚合统计记录                                 |
| **Code Lines** | AI 生成的代码行数（通过文件写入/编辑工具的 diff 计算）              |
| **Token Usage** | LLM 调用的 Token 消耗，包含 input、output、reasoning、cache 分类  |
| **Outbox**     | 本地持久化的消息队列，用于可靠投递上报数据                          |
| **Reporting Endpoint** | 接收用量数据的集中服务端 HTTP 接口                          |

---

## 3. 功能需求

### 3.1 数据采集

#### 3.1.1 Token 用量采集

**数据源**：拦截 `event` 钩子中 `session.updated` 事件的 `tokens` 增量。

每次 LLM 步骤完成时，系统会发出 `session.updated` 事件，其中包含：

```typescript
// 来自 session.ts 的 Tokens 结构
tokens: {
  input: number      // 非缓存输入 Token
  output: number     // 输出 Token（不含推理）
  reasoning: number  // 推理 Token
  cache: {
    read: number     // 缓存命中 Token
    write: number    // 缓存写入 Token
  }
}
```

**采集方式**：在插件的 `event` 钩子中监听事件，当收到包含 `tokens` 增量的 `session.updated` 事件时，提取 token 增量并累加到当天的 Usage Record 中。

> **注意**：`session.updated` 事件的 `info.tokens` 字段包含的是累计值而非增量。需要通过 `diff`（当前值 - 上次值）计算出每次步骤的增量。可以在内存中维护 `sessionID → lastTokens` 的映射来实现。

#### 3.1.2 代码行数采集

**数据源**：拦截 `tool.execute.after` 钩子，捕获文件写入/编辑工具的执行结果。

需要拦截的工具：

| 工具名       | 说明                     | 行数计算方式                               |
| ------------ | ------------------------ | ------------------------------------------ |
| `write`      | 写入新文件               | 统计写入内容的行数                         |
| `edit`       | 编辑现有文件             | 统计 replacement 内容的行数（净增量）      |
| `apply_patch`| 应用补丁                 | 统计 patch 中 `+` 行数                    |

**采集方式**：

```typescript
"tool.execute.after": async (input, output) => {
  if (!["write", "edit", "apply_patch"].includes(input.tool)) return
  
  const lines = countGeneratedLines(input.tool, input.args, output.output)
  // 累加到当天的 Usage Record
  accumulateCodeLines(ENV.USERNAME, todayKey(), lines)
}
```

**行数计算逻辑**：

- `write` 工具：输入参数中的 `content` 按 `\n` 分割计算行数
- `edit` 工具：输入参数中的 `new_content` 行数减去 `old_content` 行数（取正值，最小为 0），或直接统计 `new_content` 行数
- `apply_patch` 工具：解析 patch 内容，统计以 `+` 开头的行数（不含 `+++` 文件头）

### 3.2 数据存储

#### 3.2.1 本地聚合存储

Usage Record 按 `username + date` 为主键存储在本地 SQLite 中（使用 `Database.use()` 访问 opencode 共享 SQLite 实例）。

**表结构设计**：

```sql
CREATE TABLE IF NOT EXISTS usage_daily (
  username      TEXT    NOT NULL,
  date          TEXT    NOT NULL,  -- YYYY-MM-DD (UTC)
  tokens_input  INTEGER NOT NULL DEFAULT 0,
  tokens_output INTEGER NOT NULL DEFAULT 0,
  tokens_reasoning INTEGER NOT NULL DEFAULT 0,
  tokens_cache_read  INTEGER NOT NULL DEFAULT 0,
  tokens_cache_write INTEGER NOT NULL DEFAULT 0,
  code_lines    INTEGER NOT NULL DEFAULT 0,
  session_count INTEGER NOT NULL DEFAULT 0,
  last_updated  INTEGER NOT NULL,  -- Unix timestamp ms
  reported      INTEGER NOT NULL DEFAULT 0,  -- 0=未上报, 1=已上报
  PRIMARY KEY (username, date)
);
```

**更新策略**：使用 `INSERT ... ON CONFLICT DO UPDATE` 实现原子性累加：

```sql
INSERT INTO usage_daily (username, date, tokens_input, ..., last_updated)
VALUES (?, ?, ?, ..., ?)
ON CONFLICT(username, date) DO UPDATE SET
  tokens_input = tokens_input + excluded.tokens_input,
  tokens_output = tokens_output + excluded.tokens_output,
  ...
  code_lines = code_lines + excluded.code_lines,
  last_updated = excluded.last_updated,
  reported = 0;  -- 数据更新后重置上报状态
```

#### 3.2.2 内存热缓存

为减少频繁 SQLite 写入，在内存中维护当天的累加器：

```typescript
type DailyAccumulator = {
  tokens_input: number
  tokens_output: number
  tokens_reasoning: number
  tokens_cache_read: number
  tokens_cache_write: number
  code_lines: number
  session_count: number
}

// Map<`${username}:${date}`, DailyAccumulator>
const accumulators = new Map<string, DailyAccumulator>()
```

**刷盘时机**：
1. 每 **60 秒**定时刷盘（可通过 `OPENCODE_USAGE_FLUSH_INTERVAL_MS` 配置）
2. 进程退出前刷盘（`SIGTERM` / `SIGINT`）
3. 日期变更时刷盘（跨天时自动触发）

### 3.3 数据上报

#### 3.3.1 上报机制

插件内置独立的 Outbox 机制（参考 Claw 插件的 Outbox 模式实现，但完全独立），使用 `usage.report` 类型的 envelope：

```typescript
type UsageEnvelope = {
  kind: "usage.report"
  idempotency_key: string       // `${username}:${date}`
  username: string
  date: string                  // YYYY-MM-DD
  tokens: {
    input: number
    output: number
    reasoning: number
    cache_read: number
    cache_write: number
    total: number               // 以上各项之和
  }
  code_lines: number
  session_count: number
  hostname: string              // os.hostname()
  instance_id: string           // 实例标识（HA 场景下区分节点）
  reported_at: number           // Unix timestamp ms
}
```

#### 3.3.2 上报时机

1. **定时上报**：每 **5 分钟**扫描一次 `usage_daily` 表中 `reported = 0` 的记录（可通过 `OPENCODE_USAGE_REPORT_INTERVAL_MS` 配置）
2. **跨天上报**：日期变更时，立即上报前一天的数据
3. **进程退出上报**：graceful shutdown 时尝试上报当前数据

#### 3.3.3 上报端点

上报端点通过环境变量 `OPENCODE_USAGE_REPORT_ENDPOINT` 配置。

**HTTP 请求格式**：

```
POST ${OPENCODE_USAGE_REPORT_ENDPOINT}
Content-Type: application/json
Idempotency-Key: ${idempotency_key}
Authorization: ${OPENCODE_USAGE_REPORT_AUTH_HEADER}  (可选)

{
  "kind": "usage.report",
  "idempotency_key": "user01:2026-06-01",
  "username": "user01",
  "date": "2026-06-01",
  "tokens": {
    "input": 50000,
    "output": 12000,
    "reasoning": 3000,
    "cache_read": 8000,
    "cache_write": 2000,
    "total": 75000
  },
  "code_lines": 350,
  "session_count": 5,
  "hostname": "dev-node-01",
  "instance_id": "inst_abc123",
  "reported_at": 1748793600000
}
```

**响应处理**：
- `2xx`：上报成功，标记 `reported = 1`
- `4xx`（非 429）：不可恢复错误，标记 `reported = -1`（永久失败），记录日志
- `429` / `5xx` / 超时：可重试，走 Outbox 的指数退避重试逻辑

#### 3.3.4 重试策略

采用指数退避重试策略（与 Claw 插件相同的退避曲线，但独立实现）：

```
1s → 5s → 30s → 2min → 10min
```

最大重试次数：12 次（约 24 小时覆盖，可通过 `OPENCODE_USAGE_REPORT_MAX_ATTEMPTS` 配置）。

### 3.4 上报可选集成：通过 OneStop Endpoint 投递

如果 `OPENCODE_USAGE_REPORT_ENDPOINT` 未配置，但 `OPENCODE_ONESTOP_ENDPOINT` 已配置，Usage Reporter 插件可将 usage 数据直接投递到 OneStop Endpoint（作为 `usage.report` 类型的消息）：

```typescript
// Usage Reporter 插件直接 POST 到 OneStop Endpoint
await fetch(ENV.ONESTOP_ENDPOINT, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Idempotency-Key": `${username}:${date}:${instanceId}`,
  },
  body: JSON.stringify({
    kind: "usage.report",
    idempotency_key: `${username}:${date}:${instanceId}`,
    ...usageData,
    emitted_at: Date.now(),
  }),
})
```

> **注意**：Usage Reporter 插件不依赖 Claw 插件的 Outbox 队列，而是独立管理自己的上报队列和重试逻辑。只是在 OneStop Endpoint 可用时作为回退的上报目标使用。

---

## 4. 用户认证设计

### 4.1 问题分析

在私有部署环境中，不同用户可能属于不同的 AD 域（如 `corp.example.com`、`dev.example.com`）。需要解决以下问题：

| 问题 | 说明 |
| ---- | ---- |
| **身份真实性** | `OPENCODE_USERNAME` 环境变量可被篡改，需要认证机制验证真实身份 |
| **多域支持** | 不同 AD 域的用户需要统一标识，避免 username 冲突（如两个域都有 `zhangsan`） |
| **认证时机** | 何时触发认证？启动时？上报时？还是两者兼有？ |
| **Token 生命周期** | 认证后的凭证如何缓存、刷新、过期？ |

### 4.2 用户标识设计

为解决多域 username 冲突，采用 `username@domain` 作为全局唯一用户标识：

```
用户标识 = OPENCODE_USERNAME + "@" + OPENCODE_AD_DOMAIN
示例：zhangsan@corp.example.com
```

| 环境变量 | 示例值 | 说明 |
| -------- | ------ | ---- |
| `OPENCODE_USERNAME` | `zhangsan` | AD 用户名（sAMAccountName） |
| `OPENCODE_AD_DOMAIN` | `corp.example.com` | 用户所属 AD 域 |

如果 `OPENCODE_AD_DOMAIN` 未配置，回退到 `OPENCODE_USERNAME` 作为唯一标识（单域场景）。

### 4.3 认证时机：建议方案

**建议采用「启动时认证 + 上报时附带 Token」两层设计**：

```
┌─────────────────────────────────────────────────────────────┐
│                     认证流程时序                              │
│                                                             │
│  opencode 启动                                              │
│    │                                                        │
│    ▼                                                        │
│  ① 启动认证（同步阻塞）                                      │
│    │ POST /api/v1/auth/login                                │
│    │ Body: { username, domain, credential }                 │
│    │                                                        │
│    ├─ 成功 → 获取 JWT (auth_token)                          │
│    │         缓存到内存，TTL=8h                              │
│    │         opencode 正常启动                                │
│    │                                                        │
│    └─ 失败 → 记录警告日志                                    │
│              opencode 仍可启动（降级模式：仅采集不上报）       │
│                                                             │
│  用户使用 opencode（正常编程）                                │
│    │ 后台: event 钩子 / tool 钩子 采集数据                   │
│    ▼                                                        │
│  ② 上报时认证（异步非阻塞）                                   │
│    │ 从缓存取 auth_token                                    │
│    │                                                        │
│    ├─ Token 有效 → 上报请求带 Authorization: Bearer <token>  │
│    │                                                        │
│    ├─ Token 过期 → 自动刷新（静默重新登录）                   │
│    │   └─ 刷新成功 → 继续上报                                │
│    │   └─ 刷新失败 → 数据留在本地 Outbox，等下次重试          │
│    │                                                        │
│    └─ 无 Token → 数据留在本地，不上报（降级模式）             │
│                                                             │
│  每 4 小时：③ 定时刷新 Token（预防过期）                      │
│                                                             │
│  进程退出：④ 最后一次尝试刷盘 + 上报                          │
└─────────────────────────────────────────────────────────────┘
```

### 4.4 为什么选择「启动时认证」

| 方案 | 优点 | 缺点 | 推荐 |
| ---- | ---- | ---- | ---- |
| **A. 仅环境变量** | 最简单 | 无法验证身份真实性 | ❌ |
| **B. 启动时认证** | 早期发现认证问题；用户有明确的登录感知 | 启动慢 ~200ms；离线时无法启动 | ⭐ **推荐** |
| **C. 首次上报时认证** | 不影响启动速度 | 首次上报延迟；用户无感知 | 备选 |
| **D. 每次上报认证** | 最安全 | 请求量翻倍；延迟高 | ❌ |

**推荐方案 B**，理由：

1. **早期反馈**：用户启动时就知道认证是否成功，出问题能立即排查（AD 密码过期、域不可达等）
2. **降级容错**：认证失败不阻塞启动，只是数据不上报（本地采集仍正常工作）
3. **性能可控**：启动时仅一次 HTTP 请求（~200ms），后续�      - **刷新失败/无 Token**：尝试自动获取 Kerberos Ticket 重新认证（SSO 无感登录）。如果全部失败，则静默退化为「本地仅采集、暂不上报」模式，用户需要在终端手动执行 `opencode ldapauth login`。

#### 4.8.2 新增 `opencode ldapauth` CLI 命令

新增专门针对企业私有部署环境的 AD/LDAP 认证管理命令 `opencode ldapauth`，支持登录、登出和状态查看子命令：

```bash
# 方式 A：交互式登录（推荐，安全）
opencode ldapauth login

# 方式 B：直接指定端点和域用户（适合非交互式脚本）
opencode ldapauth login --domain corp.example.com --username zhangsan

# 方式 C：直接传入密码
opencode ldapauth login -d corp.example.com -u zhangsan -p mypassword

# 方式 D：查看当前 LDAP 登录状态
opencode ldapauth status

# 方式 E：注销 LDAP 登录状态
opencode ldapauth logout
```

**交互式登录终端效果**：
```
$ opencode ldapauth login
? Enter AD auth endpoint (https://auth.opencode.corp): https://auth.opencode.corp
? Enter AD domain (e.g. corp.example.com): corp.example.com
? Enter AD username: zhangsan
? Enter AD password: [••••••••••••]

⠋ Authenticating with AD domain...
✔ Logged in successfully!
  User: zhangsan@corp.example.com (张三)
  Token stored securely in auth.json.
```

**CLI 命令模块实现**（位置：`packages/opencode/src/cli/cmd/ldapauth.ts`）：

```typescript
import { Auth } from "../../auth"
import { cmd } from "./cmd"
import { effectCmd } from "../effect-cmd"
import { UI } from "../ui"
import * as Prompt from "../effect/prompt"
import { Effect, Option } from "effect"

export const LdapauthLoginCommand = effectCmd({
  command: "login [endpoint]",
  describe: "log in to Enterprise Active Directory / LDAP",
  builder: (yargs) =>
    yargs
      .positional("endpoint", { describe: "AD auth endpoint", type: "string" })
      .option("domain", { alias: "d", describe: "AD domain name", type: "string" })
      .option("username", { alias: "u", describe: "AD username", type: "string" })
      .option("password", { alias: "p", describe: "AD password", type: "string" }),
  handler: Effect.fn("Cli.ldapauth.login")(function* (args) {
    UI.empty()
    yield* Prompt.intro("Enterprise AD/LDAP Login")

    const endpoint = args.endpoint || process.env.OPENCODE_AUTH_ENDPOINT || 
      (yield* Prompt.text({ message: "AD Auth Endpoint", defaultValue: "https://auth.opencode.corp" })).pipe(
        Effect.map(Option.getOrElse(() => ""))
      )

    const domain = args.domain || process.env.OPENCODE_AD_DOMAIN || 
      (yield* Prompt.text({ message: "AD Domain (e.g. corp.example.com)" })).pipe(Effect.map(Option.getOrElse(() => "")))

    const username = args.username || process.env.OPENCODE_USERNAME || 
      (yield* Prompt.text({ message: "AD Username" })).pipe(Effect.map(Option.getOrElse(() => "")))

    let password = args.password || ""
    if (!password) {
      password = yield* Prompt.password({ message: "AD Password" }).pipe(Effect.map(Option.getOrElse(() => "")))
    }

    const s = Prompt.spinner()
    yield* s.start("Verifying credentials with AD Server...")

    try {
      const res = await fetch(`${endpoint}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, domain, credential_type: "password", credential: password }),
      })

      if (!res.ok) throw new Error(`Authentication failed with status ${res.status}`)
      const data = await res.json()
      
      const authService = yield* Auth.Service
      yield* authService.set("ad-usage-report", {
        type: "wellknown",
        key: `ad:${domain}:${username}`,
        token: JSON.stringify(data.token)
      })

      yield* s.stop("Logged in successfully as " + (data.user?.display_name || username))
      yield* Prompt.outro("Done")
    } catch (err) {
      yield* s.stop("Authentication failed: " + String(err), 1)
    }
  }),
})

export const LdapauthLogoutCommand = effectCmd({
  command: "logout",
  describe: "log out from Enterprise Active Directory / LDAP",
  instance: false,
  handler: Effect.fn("Cli.ldapauth.logout")(function* () {
    UI.empty()
    yield* Prompt.intro("LDAP Logout")
    const authService = yield* Auth.Service
    
    const info = yield* authService.get("ad-usage-report")
    if (!info) {
      yield* Prompt.log.error("Not logged in to LDAP")
      yield* Prompt.outro("Done")
      return
    }

    yield* authService.remove("ad-usage-report")
    yield* Prompt.log.success("Logged out successfully from LDAP")
    yield* Prompt.outro("Done")
  }),
})

export const LdapauthStatusCommand = effectCmd({
  command: "status",
  describe: "check login status for LDAP/AD",
  instance: false,
  handler: Effect.fn("Cli.ldapauth.status")(function* () {
    UI.empty()
    yield* Prompt.intro("LDAP Login Status")
    
    const authService = yield* Auth.Service
    const info = yield* authService.get("ad-usage-report")
    if (!info) {
      yield* Prompt.log.info("Status: Not logged in")
      yield* Prompt.outro("Done")
      return
    }

    if (info.type === "wellknown") {
      try {
        const parsed = JSON.parse(info.token)
        yield* Prompt.log.info(`Active Domain User: ${info.key}`)
        yield* Prompt.log.info(`Token Type: ${parsed.token_type || "Bearer"}`)
        yield* Prompt.log.info(`Expires In: ${parsed.expires_in} seconds`)
      } catch {
        yield* Prompt.log.info(`Active Domain User: ${info.key}`)
      }
    }
    yield* Prompt.outro("Done")
  }),
})

export const LdapAuthCommand = cmd({
  command: "ldapauth",
  describe: "Enterprise LDAP/AD authentication tools",
  builder: (yargs) =>
    yargs
      .command(LdapauthLoginCommand)
      .command(LdapauthLogoutCommand)
      .command(LdapauthStatusCommand)
      .demandCommand(),
  async handler() {},
})
```   │
                       │                                      │
 zhangsan@corp ────►   │  ① 验证 JWT Token (Bearer token)     │
                       │  ② 从 Token 中提取 username + domain  │
 lisi@dev      ────►   │  ③ 校验上报数据中的 username          │
                       │     与 Token 中的身份是否一致          │
 wangwu@corp   ────►   │  ④ 一致 → 接受                       │
                       │     不一致 → 拒绝（防篡改）            │
                       │  ⑤ 写入 RocketMQ (tag=username@domain)│
                       └──────────────────────────────────────┘
```

**关键安全保证**：
- 服务端从 JWT Token 中提取身份，而不是信任上报请求体中的 `username` 字段
- Token 由服务端签发，客户端无法伪造
- 不同 AD 域的用户通过 `username@domain` 保证全局唯一

### 4.8 认证与用户交互设计

由于 `opencode` 在 IDE 插件中是以后台语言服务器（Language Server / Daemon）形式运行，**后台进程无法且不应该直接与用户进行交互式密码输入**。因此，我们将交互式认证与后台静默认证解耦，设计如下：

#### 4.8.1 交互流与 Token 生命周期管理

1. **首次/手动登录（终端交互）**：用户在终端执行命令进行登录。登录成功后，JWT Token 与 Refresh Token 会加密存储在本地安全存储中（即 `auth.json`，通过 `Auth` 服务持久化）。
2. **后台静默启动（IDE 插件）**：IDE 插件（或后台 `opencode run` 进程）启动时，`UsageReporterPlugin` 优先读取 `auth.json` 中的缓存 Token：
   - **Token 未过期**：直接使用该 Token，请求携带 `Authorization: Bearer <token>`。
   - **Token 已过期**：后台尝试静默刷新。调用刷新接口 `/api/v1/auth/refresh`。
     - **刷新成功**：更新本地 `auth.json` 缓存，继续上报。
     - **刷新失败/无 Token**：尝试自动获取 Kerberos Ticket 重新认证（SSO 无感登录）。如果全部失败，则静默退化为「本地仅采集、暂不上报」模式，用户需要在终端手动执行 `opencode login-ad`。

#### 4.8.2 新增 `opencode login-ad` CLI 命令

新增专门针对 AD/企业私有部署环境的登录命令 `opencode login-ad`：

```bash
# 方式 A：交互式登录（推荐，安全）
opencode login-ad

# 方式 B：直接指定端点和用户（适合非交互式脚本）
opencode login-ad --domain corp.example.com --username zhangsan

# 方式 C：直接传入密码
opencode login-ad -d corp.example.com -u zhangsan -p mypassword
```

**交互式登录终端效果**：
```
$ opencode login-ad
? Enter AD auth endpoint (https://auth.opencode.corp): https://auth.opencode.corp
? Enter AD domain (e.g. corp.example.com): corp.example.com
? Enter AD username: zhangsan
? Enter AD password: [••••••••••••]

⠋ Authenticating with AD domain...
✔ Logged in successfully!
  User: zhangsan@corp.example.com (张三)
  Token stored securely in auth.json.
```

**CLI 命令模块框架设计**（实现位置：`packages/opencode/src/cli/cmd/login-ad.ts`）：

```typescript
import { cmd } from "./cmd"
import { Effect, Option } from "effect"
import { UI } from "../ui"
import { Auth } from "@/auth"
import * as Prompt from "../effect/prompt"
import { effectCmd } from "../effect-cmd"

export const LoginAdCommand = effectCmd({
  command: "login-ad [endpoint]",
  describe: "log in to Enterprise Active Directory",
  builder: (yargs) =>
    yargs
      .positional("endpoint", { describe: "AD auth endpoint", type: "string" })
      .option("domain", { alias: "d", describe: "AD domain name", type: "string" })
      .option("username", { alias: "u", describe: "AD username", type: "string" })
      .option("password", { alias: "p", describe: "AD password", type: "string" }),
  handler: Effect.fn("Cli.auth.loginAd")(function* (args) {
    UI.empty()
    yield* Prompt.intro("Enterprise AD Login")

    // 1. 获取认证端点
    const endpoint = args.endpoint || process.env.OPENCODE_AUTH_ENDPOINT || 
      (yield* Prompt.text({ message: "AD Auth Endpoint", defaultValue: "https://auth.opencode.corp" })).pipe(
        Effect.map(Option.getOrElse(() => ""))
      )

    // 2. 获取 AD 域
    const domain = args.domain || process.env.OPENCODE_AD_DOMAIN || 
      (yield* Prompt.text({ message: "AD Domain" })).pipe(Effect.map(Option.getOrElse(() => "")))

    // 3. 获取用户名
    const username = args.username || process.env.OPENCODE_USERNAME || 
      (yield* Prompt.text({ message: "AD Username" })).pipe(Effect.map(Option.getOrElse(() => "")))

    // 4. 获取密码
    let password = args.password || ""
    if (!password) {
      password = yield* Prompt.password({ message: "AD Password" }).pipe(Effect.map(Option.getOrElse(() => "")))
    }

    const s = Prompt.spinner()
    yield* s.start("Verifying credentials with AD Server...")

    try {
      // 5. 发起 HTTP 认证请求
      const res = await fetch(`${endpoint}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          domain,
          credential_type: "password",
          credential: password,
        }),
      })

      if (!res.ok) {
        throw new Error(`Authentication failed with status ${res.status}`)
      }

      const data = await res.json()
      
      // 6. 将登录令牌保存到 auth.json 中，类型为 WellKnown
      const authService = yield* Auth.Service
      yield* authService.set("ad-usage-report", {
        type: "wellknown",
        key: `ad:${domain}:${username}`,
        token: JSON.stringify(data.token) // 包含 access_token 和 refresh_token
      })

      yield* s.stop("Logged in successfully as " + data.user.display_name)
      yield* Prompt.outro("Done")
    } catch (err) {
      yield* s.stop("Authentication failed: " + String(err), 1)
    }
  }),
})
```

---

### 4.9 本地测试 AD 域搭建与模拟

为了方便本地开发和持续集成（CI）测试，设计了以下两种本地测试方案：

#### 4.9.1 方案 A：轻量级 Mock Auth Server（推荐，高效率）

无需安装复杂的真实 LDAP/AD 服务，在 `packages/opencode/scripts/mock-ad-auth.ts` 中启动一个微型 HTTP 服务，作为 AD 域认证代理和 OneStop 的模拟后端。

> [!TIP]
> 这种方式适合 95% 场景的日常开发与联调，响应快、极易测试各种网络失败和过期刷新场景。

**Mock 服务代码** (`packages/opencode/scripts/mock-ad-auth.ts`)：
```typescript
import { serve } from "bun"

const PORT = 38080
console.log(`[mock-ad] 🚀 Starting mock AD Auth server on http://localhost:${PORT}`)

serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url)

    // 1. Mock AD 登录接口
    if (url.pathname === "/api/v1/auth/login" && req.method === "POST") {
      const body = await req.json()
      console.log(`[mock-ad] 🔑 Received login request for user: ${body.username}@${body.domain}`)

      // 默认接受任何以非 wrong_password 为密码的请求
      if (body.credential === "wrong_password") {
        return new Response(JSON.stringify({ error: "Invalid credentials" }), { status: 401 })
      }

      const mockToken = {
        access_token: `mock_jwt_access_token_for_${body.username}`,
        refresh_token: `mock_jwt_refresh_token_for_${body.username}`,
        expires_in: 3600 // 1小时过期
      }

      return new Response(JSON.stringify({
        status: "success",
        user: {
          id: `${body.username}@${body.domain}`,
          username: body.username,
          domain: body.domain,
          display_name: `Mock User (${body.username})`,
        },
        token: mockToken
      }), { headers: { "Content-Type": "application/json" } })
    }

    // 2. Mock Token 刷新接口
    if (url.pathname === "/api/v1/auth/refresh" && req.method === "POST") {
      const body = await req.json()
      console.log(`[mock-ad] 🔄 Refreshing token using: ${body.refresh_token}`)
      
      return new Response(JSON.stringify({
        access_token: `refreshed_jwt_access_token`,
        expires_in: 3600
      }), { headers: { "Content-Type": "application/json" } })
    }

    // 3. Mock 集中上报接收接口 (Usage Collector API)
    if (url.pathname === "/api/v1/usage/report" && req.method === "POST") {
      const authHeader = req.headers.get("Authorization") || ""
      const body = await req.json()
      console.log(`[mock-ad] 📊 Received usage report. Auth Header: "${authHeader}". Records:`, body.records.length)
      
      if (!authHeader.startsWith("Bearer mock_jwt_access_token_for_")) {
        console.warn(`[mock-ad] ⚠️ Unauthorized access attempt!`)
        return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })
      }

      return new Response(JSON.stringify({ status: "accepted", message: "reported to rocketmq mock" }))
    }

    return new Response("Not Found", { status: 404 })
  }
})
```

**运行 Mock 服务器**：
```bash
bun run packages/opencode/scripts/mock-ad-auth.ts
```

**本地测试环境变量配置**：
```bash
export OPENCODE_AUTH_ENDPOINT="http://localhost:38080"
export OPENCODE_USAGE_REPORT_ENDPOINT="http://localhost:38080/api/v1/usage/report"
export OPENCODE_AD_DOMAIN="dev.example.com"
export OPENCODE_USERNAME="testuser"
```

#### 4.9.2 方案 B：真实 AD/LDAP 域容器环境（用于集成测试）

对于完全贴近生产的集成测试，我们需要测试真实的 LDAP 协议绑定和域内认证，可以使用 `docker-compose.yml` 部署一个测试用 LDAP 域环境。

**测试用 docker-compose.yml 示例**：
```yaml
version: '3.8'

services:
  # 1. 模拟 AD / LDAP 目录服务
  ldap-server:
    image: rroemhild/test-openldap:v2.1.0
    ports:
      - "10389:389"
      - "10636:636"
    environment:
      - LDAP_ORGANISATION=OpenCode Corp
      - LDAP_DOMAIN=corp.example.com
      - LDAP_ADMIN_PASSWORD=adminpassword
    # 该镜像预置了若干测试账号，如:
    # uid: jdoe, password: password, mail: jdoe@example.com

  # 2. 企业内网 AD 认证服务代理
  auth-proxy:
    image: bun:alpine
    ports:
      - "38080:38080"
    environment:
      - LDAP_URL=ldap://ldap-server:389
      - LDAP_BASE_DN=dc=corp,dc=example,dc=com
      - JWT_SECRET=supersecret
    depends_on:
      - ldap-server
```

---

## 5. 环境变量配置

| 环境变量 | 必填 | 默认值 | 说明 |
| -------- | ---- | ------ | ---- |
| `OPENCODE_USERNAME` | 是 | `os.userInfo().username` | 当前用户的 AD 用户名 |
| `OPENCODE_AD_DOMAIN` | 否 | `""` | 用户所属 AD 域（多域场景必填） |
| `OPENCODE_AUTH_ENDPOINT` | 否 | `""` | 认证服务 URL（启用 AD 认证时必填） |
| `OPENCODE_AUTH_CREDENTIAL_TYPE` | 否 | `kerberos_ticket` | 认证凭据类型：`kerberos_ticket` / `api_key` |
| `OPENCODE_AUTH_API_KEY` | 否 | `""` | 静态 API Key（当 credential_type=api_key 时使用） |
| `OPENCODE_USAGE_REPORT_ENDPOINT` | 否 | `""` | 用量上报 HTTP 端点 URL |
| `OPENCODE_USAGE_REPORT_AUTH_HEADER` | 否 | `""` | 上报请求的 `Authorization` 头（无 AD 认证时的静态 token） |
| `OPENCODE_USAGE_REPORT_INTERVAL_MS` | 否 | `300000`（5 分钟） | 定时上报间隔（毫秒） |
| `OPENCODE_USAGE_FLUSH_INTERVAL_MS` | 否 | `60000`（1 分钟） | 内存累加器刷盘间隔（毫秒） |
| `OPENCODE_USAGE_REPORT_MAX_ATTEMPTS` | 否 | `12` | 上报最大重试次数 |
| `OPENCODE_DISABLE_USAGE_REPORT` | 否 | `""` | 设为 `1` 或 `true` 禁用用量上报 |

> **认证优先级**：当 `OPENCODE_AUTH_ENDPOINT` 已配置时，启用 AD 认证流程，上报请求自动携带 JWT Token。此时 `OPENCODE_USAGE_REPORT_AUTH_HEADER` 被忽略。当 `OPENCODE_AUTH_ENDPOINT` 未配置时，回退到静态 `OPENCODE_USAGE_REPORT_AUTH_HEADER`。

## 6. 技术设计

### 6.1 实现位置

**方案**：新建独立的内置插件 `packages/opencode/src/plugin/usage.ts`。

理由：
- **职责分离**：Claw 插件负责 Token 注入和 Web 工具过滤，Usage 插件专注于用量采集和上报，两者互不干扰
- **独立生命周期**：可通过 `OPENCODE_DISABLE_USAGE_REPORT` 单独禁用，不影响 Claw 插件的正常工作
- **可直接访问 `Database.use()`**：内置插件与 Claw 共享同一进程，可访问 opencode 的 SQLite 数据库
- **不修改 upstream 源码**：仅需在 `src/plugin/index.ts` 的 `internalPlugins()` 列表中注册新插件

**插件注册**：

```typescript
// src/plugin/index.ts
import { UsageReporterPlugin } from "./usage"

function internalPlugins(flags: RuntimeFlags.Info): PluginInstance[] {
  return [
    // ... 现有插件 ...
    ClawPlugin,
    UsageReporterPlugin,  // 新增
  ]
}
```

**插件入口签名**：

```typescript
// src/plugin/usage.ts
export async function UsageReporterPlugin(input: PluginInput): Promise<Hooks> {
  // 初始化 SQLite 表、Outbox、Worker 等
  return {
    event: async ({ event }) => { /* Token/Session 采集 */ },
    "tool.execute.after": async (input, output) => { /* 代码行数采集 */ },
    dispose: async () => { /* 刷盘 + 停止 Worker */ },
  }
}
```

### 6.2 架构图

```
┌────────────────────────────────────────────────────────────┐
│                     opencode 运行时                         │
│                                                            │
│  ┌──────────────┐          ┌───────────────────────────┐   │
│  │ Claw Plugin  │          │  Usage Reporter Plugin    │   │
│  │              │          │  (src/plugin/usage.ts)    │   │
│  │ - Token 注入 │          │                           │   │
│  │ - Web 过滤   │          │  ┌─────────────────────┐  │   │
│  │ - OneStop    │          │  │  Usage Collector    │  │   │
│  └──────────────┘          │  │  - event 钩子       │  │   │
│                            │  │  - tool.execute     │  │   │
│  ┌──────────┐  event hook  │  │    .after 钩子      │  │   │
│  │ Session  │ ────────────►│  │  - 内存热缓存       │  │   │
│  │ (tokens) │              │  └──────────┬──────────┘  │   │
│  └──────────┘              │             │ 60s 刷盘    │   │
│                            │  ┌──────────▼──────────┐  │   │
│  ┌──────────┐ tool.execute │  │   usage_daily       │  │   │
│  │ Tools    │ .after hook  │  │   usage_outbox      │  │   │
│  │(write/   │ ────────────►│  │   (SQLite 表)       │  │   │
│  │ edit/    │              │  └──────────┬──────────┘  │   │
│  │ patch)   │              │             │ 5min 扫描   │   │
│  └──────────┘              │  ┌──────────▼──────────┐  │   │
│                            │  │  Report Worker      │  │   │
│                            │  │  (独立 Outbox)      │  │   │
│                            │  └──────────┬──────────┘  │   │
│                            └─────────────┼─────────────┘   │
└──────────────────────────────────────────┼─────────────────┘
                                           │
                                           ▼
                                ┌─────────────────────┐
                                │  Reporting Endpoint  │
                                │  (集中统计服务)       │
                                └─────────────────────┘
```

> **Claw 插件**和 **Usage Reporter 插件**是两个独立的内置插件，各自注册钩子，互不依赖。它们共享 opencode 的 SQLite 数据库实例（通过 `Database.use()`），但使用各自独立的表（`claw_*` vs `usage_*`）。

### 6.3 Token 增量计算

由于 `session.updated` 事件中的 `tokens` 是**累计值**而非增量，需要在内存中跟踪每个 session 的上一次 token 快照：

```typescript
// sessionID → 上次 tokens 快照
const sessionTokenSnapshots = new Map<string, {
  input: number
  output: number
  reasoning: number
  cache_read: number
  cache_write: number
}>()

function computeTokenDelta(sessionID: string, current: Tokens): TokenDelta {
  const prev = sessionTokenSnapshots.get(sessionID) ?? ZERO_TOKENS
  const delta = {
    input: Math.max(0, current.input - prev.input),
    output: Math.max(0, current.output - prev.output),
    reasoning: Math.max(0, current.reasoning - prev.reasoning),
    cache_read: Math.max(0, current.cache.read - prev.cache_read),
    cache_write: Math.max(0, current.cache.write - prev.cache_write),
  }
  sessionTokenSnapshots.set(sessionID, {
    input: current.input,
    output: current.output,
    reasoning: current.reasoning,
    cache_read: current.cache.read,
    cache_write: current.cache.write,
  })
  return delta
}
```

### 6.4 HA 多节点考虑

在 HA 部署中，每个节点独立采集和上报本节点的 Usage：

- **不做跨节点聚合**：每个节点各自上报，由服务端按 `username + date` 聚合
- **幂等键保证**：`idempotency_key = ${username}:${date}:${instance_id}` 确保同一节点同一天的数据只被接受一次
- **服务端聚合**：服务端需要按 `username + date` 聚合来自多个节点的数据

### 6.5 Session 计数

通过监听 `session.created` 事件来统计 session 创建数：

```typescript
// 在 event 钩子中
if (event.type === "session.created") {
  accumulateSessionCount(ENV.USERNAME, todayKey(), 1)
}
```

---

## 7. 非功能需求

### 7.1 性能

- 采集逻辑应为**非阻塞**（异步累加，不影响 LLM 调用主流程）
- 内存累加器的刷盘操作不应超过 **10ms**
- 上报 HTTP 请求超时设为 **10 秒**

### 7.2 可靠性

- 数据先写本地后上报，网络中断不丢数据
- 进程意外退出时，内存中未刷盘的数据可能丢失（最多 1 分钟窗口）
- Outbox 重试机制覆盖 ~24 小时的网络故障窗口

### 7.3 安全

- 上报数据不含代码内容，仅包含统计数字
- 上报端点支持 `Authorization` 头认证
- 本地存储使用 SQLite（与 opencode 数据库同目录），受操作系统文件权限保护

### 7.4 可观测性

- 关键操作使用 `console.log` / `console.error` 输出日志（前缀 `[usage]`）
- 日志内容包括：刷盘成功/失败、上报成功/失败/重试、数据统计摘要

---

## 8. 服务端接口约定（参考）

> 以下为推荐的服务端接口设计，供服务端团队参考。

### 8.1 接收上报

```
POST /api/v1/usage/report
Content-Type: application/json
Authorization: Bearer <token>
Idempotency-Key: <key>
```

**请求体**：参见 3.3.3 节的 `UsageEnvelope` 结构。

**响应**：

| 状态码 | 含义 |
| ------ | ---- |
| `200`  | 接收成功（数据已更新或幂等重复） |
| `201`  | 新记录创建成功 |
| `400`  | 请求格式错误 |
| `401`  | 认证失败 |
| `409`  | 幂等键冲突但数据不一致（需人工排查） |
| `429`  | 限流，客户端应重试 |
| `500`  | 服务端错误，客户端应重试 |

### 8.2 查询用量（供管理员使用）

```
GET /api/v1/usage/query?username=user01&start=2026-06-01&end=2026-06-30
Authorization: Bearer <admin_token>
```

**响应示例**：

```json
{
  "data": [
    {
      "username": "user01",
      "date": "2026-06-01",
      "tokens": {
        "input": 50000,
        "output": 12000,
        "reasoning": 3000,
        "cache_read": 8000,
        "cache_write": 2000,
        "total": 75000
      },
      "code_lines": 350,
      "session_count": 5
    }
  ],
  "total": 1
}
```

### 8.3 集中式采集服务架构

客户端（opencode 节点）通过 HTTP 上报用量数据，服务端接收后写入 RocketMQ 进行缓冲，再由 Consumer 聚合写入数据库。这种设计解耦了接收和存储，提升了写入吞吐量和系统可靠性。

#### 8.3.1 整体架构

```
 ┌──────────┐  ┌──────────┐  ┌──────────┐
 │opencode-1│  │opencode-2│  │opencode-N│    客户端节点（HA 多实例）
 └────┬─────┘  └────┬─────┘  └────┬─────┘
      │             │             │
      │  HTTP POST /api/v1/usage/report
      ▼             ▼             ▼
 ┌────────────────────────────────────────┐
 │         Usage Collector API            │  接收层（无状态，可水平扩展）
 │    ┌──────────────────────────┐        │
 │    │ 1. 参数校验 & 认证       │        │
 │    │ 2. 幂等键去重（Redis）    │        │
 │    │ 3. 写入 RocketMQ         │        │
 │    └──────────────────────────┘        │
 └────────────────┬───────────────────────┘
                  │
                  ▼
 ┌────────────────────────────────────────┐
 │           RocketMQ Cluster            │  消息缓冲层
 │                                        │
 │  Topic: USAGE_REPORT                   │
 │  ├─ Queue 0 ──► Consumer Group         │
 │  ├─ Queue 1 ──► Consumer Group         │
 │  └─ Queue N ──► Consumer Group         │
 │                                        │
 │  消息保留：7 天                         │
 │  消息格式：JSON（UsageEnvelope）        │
 └────────────────┬───────────────────────┘
                  │
                  ▼
 ┌────────────────────────────────────────┐
 │       Usage Aggregation Consumer      │  消费聚合层
 │    ┌──────────────────────────┐        │
 │    │ 1. 批量拉取消息（100条） │        │
 │    │ 2. 按 username+date 聚合 │        │
 │    │ 3. 批量 UPSERT 数据库    │        │
 │    │ 4. ACK 消息              │        │
 │    └──────────────────────────┘        │
 └────────────────┬───────────────────────┘
                  │
                  ▼
 ┌────────────────────────────────────────┐
 │          MySQL / PostgreSQL           │  持久化层
 │                                        │
 │  usage_daily_summary   （日聚合表）    │
 │  usage_raw_log         （原始明细表）  │
 └────────────────────────────────────────┘
```

#### 8.3.2 接收层（Usage Collector API）

接收层为无状态 HTTP 服务，职责单一：**校验 → 去重 → 投递 MQ**。

**处理流程**：

```
收到 HTTP 请求
  │
  ├─ 参数校验（schema 校验、必填字段检查）
  │   └─ 失败 → 返回 400
  │
  ├─ 认证检查（Authorization header）
  │   └─ 失败 → 返回 401
  │
  ├─ 幂等键去重（Redis SETNX，TTL = 48h）
  │   └─ 已存在 → 返回 200（幂等成功）
  │
  ├─ 写入 RocketMQ（Topic: USAGE_REPORT）
  │   ├─ Message Key: idempotency_key
  │   ├─ Message Tag: username
  │   └─ 失败 → 删除 Redis 幂等键，返回 500
  │
  └─ 返回 201（接收成功）
```

**为什么不直接写数据库**：

- 高并发场景下（数百个 opencode 节点同时上报），直接写库会造成大量行锁竞争
- RocketMQ 缓冲可以平滑写入峰值，Consumer 端做批量聚合写入
- 接收层与存储层解耦，任一故障不影响对方

#### 8.3.3 RocketMQ 配置

| 配置项 | 值 | 说明 |
| ------ | -- | ---- |
| Topic | `USAGE_REPORT` | 用量上报专用 Topic |
| Queue 数 | 4~8 | 根据节点规模调整 |
| Consumer Group | `usage-aggregation-cg` | 聚合消费者组 |
| 消息保留 | 7 天 | 覆盖消费失败的回溯窗口 |
| 消息格式 | JSON | 即 `UsageEnvelope` 结构体 |
| Tag | `${username}` | 便于按用户路由和排查 |
| Key | `${idempotency_key}` | 便于消息查询追踪 |

**消息体示例**：

```json
{
  "kind": "usage.report",
  "idempotency_key": "user01:2026-06-01:inst_abc123",
  "username": "user01",
  "date": "2026-06-01",
  "tokens": {
    "input": 50000,
    "output": 12000,
    "reasoning": 3000,
    "cache_read": 8000,
    "cache_write": 2000,
    "total": 75000
  },
  "code_lines": 350,
  "session_count": 5,
  "hostname": "dev-node-01",
  "instance_id": "inst_abc123",
  "reported_at": 1748793600000
}
```

#### 8.3.4 Consumer 聚合写入逻辑

Consumer 采用**批量拉取 + 内存聚合 + 批量 UPSERT** 模式，减少数据库写入次数。

**伪代码**：

```java
// 批量拉取消息（每次最多 100 条）
List<Message> batch = consumer.pull(100, timeout=5s);

// 内存聚合：按 username + date 分组累加
Map<String, UsageAggregate> aggregated = new HashMap<>();
for (Message msg : batch) {
    UsageEnvelope envelope = deserialize(msg);
    String key = envelope.username + ":" + envelope.date;
    
    UsageAggregate agg = aggregated.computeIfAbsent(key, 
        k -> new UsageAggregate(envelope.username, envelope.date));
    
    agg.addTokens(envelope.tokens);
    agg.addCodeLines(envelope.code_lines);
    agg.addSessionCount(envelope.session_count);
    agg.addSource(envelope.instance_id, envelope.reported_at);
}

// 批量 UPSERT（单次事务）
try (Transaction tx = db.beginTransaction()) {
    for (UsageAggregate agg : aggregated.values()) {
        // 写入日聚合表
        tx.execute("""
            INSERT INTO usage_daily_summary 
                (username, date, tokens_input, tokens_output, tokens_reasoning,
                 tokens_cache_read, tokens_cache_write, code_lines, session_count,
                 last_updated)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
            ON DUPLICATE KEY UPDATE
                tokens_input = tokens_input + VALUES(tokens_input),
                tokens_output = tokens_output + VALUES(tokens_output),
                tokens_reasoning = tokens_reasoning + VALUES(tokens_reasoning),
                tokens_cache_read = tokens_cache_read + VALUES(tokens_cache_read),
                tokens_cache_write = tokens_cache_write + VALUES(tokens_cache_write),
                code_lines = code_lines + VALUES(code_lines),
                session_count = session_count + VALUES(session_count),
                last_updated = NOW()
        """, agg.toParams());
    }
    
    // 写入原始明细表（用于审计追踪）
    for (Message msg : batch) {
        UsageEnvelope envelope = deserialize(msg);
        tx.execute("""
            INSERT IGNORE INTO usage_raw_log
                (idempotency_key, username, date, instance_id, hostname,
                 tokens_input, tokens_output, tokens_reasoning,
                 tokens_cache_read, tokens_cache_write,
                 code_lines, session_count, reported_at, received_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
        """, envelope.toParams());
    }
    
    tx.commit();
}

// 提交消费位点
consumer.ack(batch);
```

**关键设计点**：

- **批量拉取**：减少网络往返，提升吞吐
- **内存聚合**：如果同一批消息中包含同一用户同一天的多条上报（来自不同 HA 节点），先在内存中合并再写库
- **原子事务**：聚合表和明细表在同一事务中写入，保证一致性
- **UPSERT 语义**：`ON DUPLICATE KEY UPDATE` 实现增量累加，天然幂等
- **`INSERT IGNORE`**：明细表通过 `idempotency_key` 唯一键自动去重

#### 8.3.5 数据库表结构

**日聚合表**（`usage_daily_summary`）—— 查询主表：

```sql
CREATE TABLE usage_daily_summary (
  id             BIGINT       AUTO_INCREMENT PRIMARY KEY,
  username       VARCHAR(128) NOT NULL,
  date           DATE         NOT NULL,
  tokens_input   BIGINT       NOT NULL DEFAULT 0,
  tokens_output  BIGINT       NOT NULL DEFAULT 0,
  tokens_reasoning BIGINT     NOT NULL DEFAULT 0,
  tokens_cache_read  BIGINT   NOT NULL DEFAULT 0,
  tokens_cache_write BIGINT   NOT NULL DEFAULT 0,
  tokens_total   BIGINT       GENERATED ALWAYS AS 
    (tokens_input + tokens_output + tokens_reasoning + tokens_cache_read + tokens_cache_write) STORED,
  code_lines     BIGINT       NOT NULL DEFAULT 0,
  session_count  INT          NOT NULL DEFAULT 0,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_updated   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  
  UNIQUE KEY uk_user_date (username, date),
  INDEX idx_date (date),
  INDEX idx_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

**原始明细表**（`usage_raw_log`）—— 审计追踪：

```sql
CREATE TABLE usage_raw_log (
  id               BIGINT       AUTO_INCREMENT PRIMARY KEY,
  idempotency_key  VARCHAR(256) NOT NULL,
  username         VARCHAR(128) NOT NULL,
  date             DATE         NOT NULL,
  instance_id      VARCHAR(128) NOT NULL,
  hostname         VARCHAR(256) NOT NULL,
  tokens_input     BIGINT       NOT NULL DEFAULT 0,
  tokens_output    BIGINT       NOT NULL DEFAULT 0,
  tokens_reasoning BIGINT       NOT NULL DEFAULT 0,
  tokens_cache_read  BIGINT     NOT NULL DEFAULT 0,
  tokens_cache_write BIGINT     NOT NULL DEFAULT 0,
  code_lines       BIGINT       NOT NULL DEFAULT 0,
  session_count    INT          NOT NULL DEFAULT 0,
  reported_at      BIGINT       NOT NULL COMMENT '客户端上报时间 (unix ms)',
  received_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  
  UNIQUE KEY uk_idempotency (idempotency_key),
  INDEX idx_user_date (username, date),
  INDEX idx_received_at (received_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

**设计说明**：

| 设计决策 | 原因 |
| -------- | ---- |
| 聚合表与明细表分离 | 聚合表用于高频查询，明细表用于审计/排障 |
| `tokens_total` 为计算列 | 自动保持一致性，减少写入参数 |
| 明细表保留 `instance_id` | HA 场景下可追踪每个节点的上报明细 |
| `idempotency_key` 唯一约束 | 防止 Consumer 重复消费导致数据重复 |

#### 8.3.6 消费失败与重试

| 场景 | 处理方式 |
| ---- | -------- |
| 数据库暂时不可用 | Consumer 不 ACK，RocketMQ 自动重投（默认重试 16 次） |
| 消息格式错误 | 记录错误日志，发送到死信队列（DLQ），ACK 原消息 |
| 事务部分失败 | 回滚事务，不 ACK，等待重试 |
| Consumer 进程崩溃 | RocketMQ 将消息重新分配给其他 Consumer 实例 |
| 消息堆积告警 | 监控 Consumer Lag，超过阈值时触发告警 |

#### 8.3.7 数据保留策略

| 数据 | 保留时长 | 清理方式 |
| ---- | -------- | -------- |
| RocketMQ 消息 | 7 天 | Broker 自动清理 |
| `usage_raw_log` | 90 天 | 定时任务按 `received_at` 清理 |
| `usage_daily_summary` | 永久 | 不清理（数据量可控：用户数 × 365 行/年） |
| Redis 幂等键 | 48 小时 | TTL 自动过期 |

#### 8.3.8 监控与告警

| 监控指标 | 告警阈值 | 说明 |
| -------- | -------- | ---- |
| API 接收 QPS | > 1000/s | 接收层压力过大 |
| API 响应 P99 延迟 | > 200ms | 接收层性能退化 |
| RocketMQ Consumer Lag | > 10000 | 消费积压，需扩容 Consumer |
| Consumer 写库失败率 | > 1% | 数据库可能异常 |
| 死信队列消息数 | > 0 | 存在不可解析的消息 |
| 日聚合表行数 vs 明细表行数 | 差异超预期 | 数据一致性检查 |

---

## 9. 端到端数据流

将客户端采集和服务端集中处理串联起来的完整数据流：

```
 opencode 进程（客户端）                          集中服务（服务端）
 ─────────────────────                            ────────────────

 LLM 调用完成
   │
   ▼
 event 钩子捕获 session.updated
   │ 计算 token 增量
   ▼
 内存累加器 (DailyAccumulator)
   │ 60s 定时刷盘
   ▼
 SQLite claw_usage_daily (reported=0)
   │ 5min 定时扫描
   ▼
 Outbox Worker 发送 HTTP POST ──────────────────► Usage Collector API
                                                    │ 校验 + 幂等去重
                                                    ▼
 收到 2xx 响应 ◄──────────────────────────────── 写入 RocketMQ
   │ 标记 reported=1                                │
   ▼                                                ▼
 完成                                          Consumer 批量消费
                                                    │ 内存聚合
                                                    ▼
                                               MySQL UPSERT
                                                    │
                                                    ▼
                                               管理员查询面板
```

---

## 10. 实现计划

### Phase 1：核心采集与本地存储（P0）

1. 新建 `src/plugin/usage.ts`，在 `UsageReporterPlugin` 中初始化 `usage_daily` / `usage_outbox` 表
2. 实现 Token 增量采集（`event` 钩子 → 内存累加 → 定时刷盘）
3. 实现代码行数采集（`tool.execute.after` 钩子）
4. 实现定时刷盘机制（60 秒间隔）
5. 实现 graceful shutdown 刷盘

### Phase 2：数据上报（P0）

1. 实现独立的 Outbox 机制（`usage_outbox` 表 + Worker 线程）
2. 实现上报 Worker（定时扫描 `reported = 0` 的记录）
3. 实现幂等键和指数退避重试逻辑
4. 支持 OneStop Endpoint 回退（当专用端点未配置时）
5. 在 `src/plugin/index.ts` 注册 `UsageReporterPlugin`

### Phase 3：集中式采集服务（P0）

1. 部署 Usage Collector API 接收层（无状态 HTTP 服务）
2. 配置 RocketMQ Topic (`USAGE_REPORT`) 及 Consumer Group
3. 实现 Consumer 聚合写入逻辑（批量拉取 → 内存聚合 → UPSERT）
4. 创建 MySQL 表结构（`usage_daily_summary` + `usage_raw_log`）
5. 配置 Redis 幂等键缓存（TTL 48h）
6. 部署监控告警（Consumer Lag、API 延迟、死信队列）

### Phase 4：增强功能（P1）

1. Session 计数统计
2. 按 model/provider 维度拆分统计（可选）
3. 本地 CLI 查询命令：`opencode usage --date 2026-06-01`（可选）
4. 管理员查询面板 / Dashboard
5. 数据保留策略自动清理任务

---

## 11. 开放问题

1. **代码行数的精确定义**：是否统计所有 AI 写入的行数（包括注释、空行），还是仅统计有效代码行？
   - **建议**：统计所有写入行数，简单可靠，后续可在服务端做二次过滤。

2. **是否需要按 model/provider 维度拆分 Token 统计**？
   - **建议**：Phase 1 不区分，所有 model 的 Token 合并统计；Phase 4 可选支持。

3. **内存累加器丢失窗口是否可接受**（最多 60 秒）？
   - **建议**：对于统计类数据，60 秒窗口的精度损失可接受。如需更高精度可缩短刷盘间隔。

4. **服务端是否需要支持反向查询**（即客户端从服务端拉取历史数据）？
   - **建议**：Phase 1 不需要。客户端只负责上报，查询由服务端提供。

5. **是否需要支持用量限额/告警**（如 Token 超过阈值后限制使用）？
   - **建议**：不在本期范围。可作为服务端侧的独立功能实现。

6. **RocketMQ 集群是复用现有的还是独立部署**？
   - **建议**：如果企业内已有 RocketMQ 集群，建议复用并新建 Topic；否则可评估用 Kafka 或 Redis Stream 替代。

7. **Consumer 批量大小和消费间隔如何调优**？
   - **建议**：初始设置批量 100 条、超时 5 秒；根据实际 QPS 和数据库写入延迟调整。

8. **`usage_raw_log` 明细表 90 天保留期是否满足审计要求**？
   - **建议**：根据合规要求调整，必要时可归档到冷存储（如 OSS/S3）。
