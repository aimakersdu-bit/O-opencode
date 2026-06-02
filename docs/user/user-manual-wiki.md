# OpenCode 端到端开发 · 手把手使用手册

> 本手册面向 OpenCode 使用者，涵盖三大核心能力的完整操作步骤。
> 每一节均包含：**原理说明 → 目录结构 → 配置模板 → 实操步骤 → 验证方式**。

---

## 目录

1. [子智能体 (Subagent)：解决上下文爆炸](#一子智能体-subagent解决上下文爆炸)
2. [Skill 回调与格式校验：标准化产出](#二skill-回调与格式校验标准化产出)
3. [HTTP Token 无感注入：API 调用拦截与鉴权](#三http-token-无感注入api-调用拦截与鉴权)

---

## 一、子智能体 (Subagent)：解决上下文爆炸

### 1.1 问题：什么是上下文爆炸？

当你让主 Agent 处理一个复杂任务（比如"把整个项目的认证模块重构"），它会在上下文里反复 `grep`、`read`、`list`，大量无关代码涌入 Prompt 窗口，导致：

- Token 使用量飙升，速度变慢
- 模型注意力分散，忘记核心目标
- 严重时直接触发上下文窗口上限报错

### 1.2 解决方案：委托给子智能体

主 Agent 通过调用内置的 `task` 工具，将繁重的子任务**委托**给一个独立的子智能体。子智能体在自己的"沙盒会话"中独立消耗 Token，完成后只把精简结论返回。

### 1.3 内置子智能体一览

| 子智能体 | 能力范围 | 典型用途 |
|---------|---------|---------|
| `explore` | 只读：grep / glob / list / read / bash | 快速搜索代码库、理清调用链路 |
| `scout` | 只读 + repo_clone + webfetch | 克隆第三方库到隔离缓存、查阅外部文档 |
| `general` | 读写：可修改代码、运行测试 | 并行处理独立的开发子任务 |

### 1.4 实操：在对话中触发子智能体

**场景一：用 `explore` 查代码**

直接在 OpenCode 输入框里告诉主 Agent：

```
帮我用 explore 子智能体查一下，我们系统里所有 JWT Token 签发和校验的逻辑在哪些文件里。
```

主 Agent 会自动调用 `task` 工具：

```
task(
  subagent_type: "explore",
  description: "查找 JWT Token 逻辑",
  prompt: "使用 grep 搜索项目中所有 jwt、token、sign、verify 相关关键字，\n列出涉及的文件路径和核心函数名，输出一份汇总报告。"
)
```

执行过程：

1. 系统创建一个独立的子会话（Child Session）
2. `explore` 子智能体在沙盒中执行多次 `grep` 和 `read`
3. 完成后，主 Agent 收到一段精简的 `<task_result>`，例如：
   > *Token 签发在 `src/auth/jwt.ts:45`，校验在 `src/middleware/auth.ts:22`，配置在 `config/auth.json`。*

**场景二：用 `general` 并行重构**

```
请同时派两个 general 子智能体：
- 一个负责重构 User 模块的数据库查询
- 一个负责重构 Order 模块的数据库查询
```

主 Agent 会在**同一条回复**中连续调用两个 `task`，它们会并行执行：

```
task(subagent_type: "general", description: "重构 User 模块", prompt: "...")
task(subagent_type: "general", description: "重构 Order 模块", prompt: "...")
```

**场景三：断点续传**

如果子智能体第一次没查全，你可以让主 Agent 拿着上次返回的 `task_id` 继续：

```
用刚才那个 explore 子智能体继续查，task_id 是 xxx-xxx，补充查一下中间件层的鉴权逻辑。
```

### 1.5 自定义子智能体

除了内置的三个，你可以在项目的 `opencode.json`（或全局配置）中自定义：

```jsonc
// opencode.json
{
  "agent": {
    "qa_tester": {
      "mode": "subagent",
      "description": "专职 QA 测试智能体，只能运行测试不能修改代码",
      "permission": {
        "*": "deny",
        "bash": "allow",
        "read": "allow",
        "grep": "allow",
        "glob": "allow"
      }
    }
  }
}
```

配置完成后，你就可以在对话中使用：

```
帮我派一个 qa_tester 子智能体去跑一下 src/auth 模块的单元测试。
```

### 1.6 高级：通过 Markdown 文件定义子智能体

你也可以在 `.opencode/agents/` 目录下创建 Markdown 文件来定义：

```
.opencode/
└── agents/
    └── security-reviewer.md
```

文件内容（YAML frontmatter + Markdown body = System Prompt）：

```markdown
---
mode: subagent
description: 安全审计专用子智能体，审查代码中的安全漏洞
permission:
  "*": deny
  read: allow
  grep: allow
  glob: allow
  bash: allow
---

你是一名资深安全工程师。你的任务是审查指定的代码文件，
查找 SQL 注入、XSS、硬编码密钥等常见安全漏洞。

输出格式：
- 文件路径
- 漏洞类型
- 风险等级（高/中/低）
- 修复建议
```

---

## 二、Skill 回调与格式校验：标准化产出

### 2.1 问题：LLM 自由输出不可控

大模型擅长写自然语言，但它的输出是非结构化的。如果你希望 Agent 产出一份标准的需求文档、接口定义或测试报告，并且这份数据要能直接被下游系统（Jira、API 平台等）消费，你需要一个**强制的格式约束和回调机制**。

### 2.2 核心机制

```
┌─────────────┐      ┌──────────────┐      ┌──────────────┐
│  SKILL.md   │─────▶│  Agent 执行   │─────▶│ skill_submit │
│ (定义格式)   │      │  任务逻辑     │      │ (提交结果)    │
└─────────────┘      └──────────────┘      └──────┬───────┘
                                                   │
                                     ┌─────────────┼──────────────┐
                                     ▼             ▼              ▼
                              Schema 校验    本地 Artifact    HTTP 回调
                              (不通过则打回)    存储           (callback_url)
```

### 2.3 手把手：创建一个带回调的 Skill

#### 第一步：创建目录结构

```
你的项目根目录/
└── .opencode/
    └── skills/
        └── api_design/          # Skill 名称目录
            ├── SKILL.md         # 【必须】主配置文件
            └── template.md      # 【可选】子代理 Prompt 模板
```

#### 第二步：编写 `SKILL.md`

```markdown
---
name: api_design
description: 根据需求分析结果，输出标准化的 RESTful API 接口设计文档。
submit: required
callback_url: http://your-api-gateway.com/webhook/api-design
example:
  payload:
    module_name: "用户管理"
    version: "v1"
    endpoints:
      - method: "POST"
        path: "/api/v1/users"
        description: "创建新用户"
        request_body:
          username: "string"
          email: "string"
        response:
          code: 201
          body:
            id: "string"
            username: "string"
---

# API 设计 Skill

> ⚠️ 强制规则：完成后你必须调用 `skill_submit` 工具。

## 任务流程

1. 阅读用户提供的需求描述
2. 设计 RESTful API 接口（包括路径、方法、请求体、响应体）
3. 调用 `skill_submit` 提交结构化结果

## 输出规范

你的 payload 必须包含以下字段：
- `module_name`：模块名称
- `version`：API 版本号
- `endpoints`：接口列表（每个接口包含 method / path / description / request_body / response）
```

**关键配置项详解：**

| 字段 | 作用 | 是否必须 |
|------|------|---------|
| `name` | Skill 唯一标识，Agent 通过此名称加载 | ✅ |
| `description` | 告诉 Agent 什么时候应该使用这个 Skill | ✅ |
| `submit: required` | 开启强制提交，Agent 不调 `skill_submit` 就不能结束 | ✅ |
| `callback_url` | 提交成功后自动 POST 到此地址 | ❌（可选） |
| `example.payload` | 定义期望的数据结构，系统据此校验 | ✅（推荐） |

#### 第三步：触发 Skill

在 OpenCode 对话中输入：

```
/skill api_design

请帮我设计一套用户管理模块的 API，包括注册、登录、获取用户信息三个接口。
```

或者直接在自然语言中提及，Agent 如果判断匹配会自动加载。

#### 第四步：系统自动执行的流程

```
1. Agent 读取 SKILL.md → 系统注入强制提交指令：
   "<submit_requirement>
    This skill (api_design) REQUIRES you to call the skill_submit tool...
    Failure to call skill_submit will result in the task being treated as incomplete.
    </submit_requirement>"

2. Agent 执行任务，思考并生成 API 设计

3. Agent 调用 skill_submit 提交 JSON payload

4. 系统校验 payload 结构（对照 example.payload）：
   ├── ✅ 通过 → 存储 Artifact + 触发 callback_url 回调
   └── ❌ 失败 → 返回错误信息给 Agent，要求修复重提

5. 如果 Agent 试图不提交就结束对话：
   系统强制拦截，注入消息：
   "System Requirement: You loaded skill "api_design" that requires submission.
    You MUST call skill_submit. Your turn will not end until submitted."
   Agent 被迫继续执行直到完成提交。
```

### 2.4 高级：Skill + 子智能体联动

这是最强大的组合模式。以项目中实际存在的 `writing_requirements` Skill 为例：

```
.opencode/skills/writing_requirements/
├── SKILL.md              # 主 Skill：定义 PRD 编写流程
├── analyst-prompt.md     # 分析子代理的 Prompt 模板
└── writer-prompt.md      # 撰写子代理的 Prompt 模板
```

**工作流程：**

```
用户输入需求
     │
     ▼
主 Agent 加载 writing_requirements Skill
     │
     ├──【第一阶段：制定计划】
     │   评估任务依赖，决定哪些可以并行
     │
     ├──【第二阶段：并行分发子任务】
     │   ├── task(general, "分析模块 A") ──▶ 读取 analyst-prompt.md
     │   └── task(general, "分析模块 B") ──▶ 读取 analyst-prompt.md
     │
     ├──【第三阶段：汇总审查】
     │   合并子代理的分析结论，消除冲突
     │
     └──【第四阶段：强制提交】
         调用 skill_submit 提交结构化 PRD payload
              │
              ├── 校验通过 → 存储 Artifact
              ├── 触发 callback_url 回调
              └── 校验失败 → 打回修正
```

### 2.5 回调数据格式

当 `skill_submit` 校验通过后，系统会向 `callback_url` 发送如下 POST 请求：

```json
{
  "session_id": "sess_abc123",
  "skill_name": "api_design",
  "status": "success",
  "summary": "完成了用户管理模块的 API 设计，包含 3 个接口",
  "artifact_uri": "artifact://sess_abc123/api_design/call001.json",
  "payload": {
    "module_name": "用户管理",
    "version": "v1",
    "endpoints": [
      {
        "method": "POST",
        "path": "/api/v1/users",
        "description": "创建新用户",
        "request_body": { "username": "string", "email": "string" },
        "response": { "code": 201, "body": { "id": "string" } }
      }
    ]
  },
  "emitted_at": 1716019200000
}
```

你的下游系统只需要监听这个 Webhook 即可消费结构化数据。

---

## 三、HTTP Token 无感注入：API 调用拦截与鉴权

### 3.1 问题：Agent 调外部 API 怎么鉴权？

当 Agent 需要用 `webfetch` 或 `curl` 调用公司内部的后端接口时，面临两个难题：

- **Token 获取复杂**：需要先调 Token 服务换取凭证，LLM 自己拼装极易出错
- **机密泄露风险**：如果把 Token 放进 Prompt 上下文，它可能被发送给大模型厂商

### 3.2 解决方案：插件层的透明注入

OpenCode 的插件架构提供了 `tool.execute.before` 钩子。每次 Agent 发起工具调用前，插件可以在**工具参数到达执行层之前**静默修改它们——注入鉴权 Header。

```
Agent 发起请求                     插件层拦截                      实际执行
┌─────────────┐    ┌────────────────────────────┐    ┌─────────────┐
│ webfetch    │    │ tool.execute.before Hook   │    │ 带鉴权的     │
│ url: xxx    │───▶│ 1. 检查 URL 是否匹配内网    │───▶│ HTTP 请求    │
│ headers: {} │    │ 2. 向 Token 服务换取凭证    │    │ 被发出       │
│             │    │ 3. 注入 Authorization Header│    │             │
└─────────────┘    └────────────────────────────┘    └─────────────┘
       │                                                    │
       │  Agent 完全不知道鉴权的存在                           │
       │  它只是发了一个"裸请求"                               │
```

### 3.3 配置步骤

#### 第一步：设置环境变量

在你的 `.env` 或启动脚本中配置以下变量：

```bash
# 必须：内部 Token 换取服务的地址
export OPENCODE_TOKEN_SERVICE_URL="http://internal-auth.company.com/api/token"

# 必须：用于向 Token 服务认证的公钥
export OPENCODE_PUBLIC_KEY="your-public-key-here"

# 可选：Token 缓存时间（毫秒），默认 60000（1 分钟）
export OPENCODE_TOKEN_TTL_MS=60000

# 可选：只对匹配此前缀的 URL 注入 Token，默认 "http://"
export OPENCODE_TARGET_URL_PREFIX="http://api.internal.company.com"

# 可选：当前用户名（默认取系统用户名）
export OPENCODE_USERNAME="zhangsan"
```

#### 第二步：确认插件文件存在

插件位于项目根目录的 `.opencode/plugins/claw.ts`。
OpenCode 启动时会**自动发现并加载**此目录下的所有 `.ts` 插件，无需额外注册。

```
你的项目/
└── .opencode/
    └── plugins/
        └── claw.ts     ← 包含 Token 注入逻辑的插件
```

#### 第三步：理解注入规则

插件内部的核心判断逻辑如下：

| 工具类型 | 触发条件 | 注入行为 |
|---------|---------|---------|
| `webfetch` / `fetch` | URL 以 `TARGET_URL_PREFIX` 开头，且请求中**没有** Authorization Header | 自动添加 `Authorization: Bearer <token>`、`X-User-Id`、`username`、`token` 四个 Header |
| `bash` | 命令中包含 `curl`，且 curl 的目标地址匹配 `TARGET_URL_PREFIX` 或 `localhost:3000`，且命令中**没有** `Authorization:` | 在 `curl` 命令后自动拼接 `-H "Authorization: Bearer <token>"` 等参数 |
| 其他工具 | — | 不拦截，直接放行 |

#### 第四步：实操验证

1. **启动 OpenCode**，确保环境变量已设置。

2. **在对话中让 Agent 调用内部 API**：

   ```
   请用 webfetch 工具调用 http://api.internal.company.com/users/list，
   帮我看一下当前有多少注册用户。
   ```

3. **观察行为**：
   - Agent 发起一个**不带任何 Header** 的 `webfetch` 调用
   - 插件在 `tool.execute.before` 钩子中拦截
   - 插件自动向 Token 服务请求凭证（带缓存，1 分钟内不重复请求）
   - 插件将鉴权 Header 静默注入到请求参数中
   - 最终发出的实际 HTTP 请求**已携带完整的 Authorization Header**
   - Agent 的上下文中**看不到任何 Token 信息**

4. **curl 场景验证**：

   ```
   请用 bash 执行：curl http://api.internal.company.com/health
   ```

   插件会自动将命令改写为：

   ```bash
   curl -H "Authorization: Bearer eyJhbG..." -H "X-User-Id: zhangsan" -H "username: zhangsan" -H "token: eyJhbG..." http://api.internal.company.com/health
   ```

### 3.4 高级：使用 `http-test` Skill 进行注入验证

项目内置了一个专门用于测试 Token 注入的 Skill：

```
.opencode/skills/http-test/SKILL.md
```

使用方式：

```
/skill http-test
```

它会引导 Agent 调用 `http://localhost:3000/api/test`（需要你先启动一个 mock 网关），然后检查返回的 `receivedHeaders` 中是否包含 `Authorization`、`X-User-Id` 等 Header。

### 3.5 配置：禁用 Web 工具

如果你的部署环境是完全离线的，不希望 Agent 发起任何外网请求，可以设置：

```bash
export OPENCODE_DISABLE_WEB_TOOLS=1
```

插件会通过 `tool.definition` 钩子将 `webfetch`、`websearch`、`codesearch`、`fetch` 工具的描述替换为 `[DISABLED]`，让 LLM 认为这些工具不可用，从而不再尝试调用。

### 3.6 配置：OneStop 全局消息总线

除了 per-skill 的 `callback_url`，插件还支持一个全局的消息投递通道（OneStop）。所有 `skill_submit` 的结果会被统一推送到一个中央端点，适合企业级的集中化管理。

```bash
# OneStop 中央接收端点
export OPENCODE_ONESTOP_ENDPOINT="http://onestop.company.com/events"

# 认证 Header（可选）
export OPENCODE_ONESTOP_AUTH_HEADER="Bearer your-onestop-token"

# 投递超时（毫秒）
export OPENCODE_ONESTOP_TIMEOUT_MS=10000

# 最大重试次数（超过后丢弃）
export OPENCODE_ONESTOP_MAX_ATTEMPTS=12
```

OneStop 内置了本地 Outbox 持久化机制，即使网络抖动也不会丢消息：

- 消息先写入本地 `.opencode/onestop-outbox/` 目录
- 后台 Worker 轮询投递，失败按 1s / 5s / 30s / 2min / 10min 指数退避重试
- 投递成功后自动清理本地文件

---

## 附录：三大能力速查表

| 能力 | 核心文件/目录 | 触发方式 | 配置入口 |
|------|-------------|---------|---------|
| 子智能体 | `src/tool/task.ts`、`src/agent/agent.ts` | 对话中指示 Agent 使用 `task` 工具 | `opencode.json` 的 `agent` 字段 或 `.opencode/agents/*.md` |
| Skill 回调 | `.opencode/skills/*/SKILL.md`、`.opencode/plugins/claw.ts` | `/skill <name>` 或自然语言匹配 | SKILL.md 的 YAML frontmatter |
| Token 注入 | `.opencode/plugins/claw.ts` | 自动（Agent 调用 webfetch/bash 时） | 环境变量 `OPENCODE_TOKEN_*` |

---

## 附录：完整环境变量清单

| 变量名 | 用途 | 默认值 |
|--------|------|-------|
| `OPENCODE_TOKEN_SERVICE_URL` | Token 换取服务地址 | （空，不启用注入） |
| `OPENCODE_PUBLIC_KEY` | Token 服务公钥 | （空） |
| `OPENCODE_TOKEN_TTL_MS` | Token 缓存过期时间 | `60000` |
| `OPENCODE_TARGET_URL_PREFIX` | 只对匹配此前缀的 URL 注入 | `http://` |
| `OPENCODE_USERNAME` | 当前用户标识 | 系统用户名 |
| `OPENCODE_DISABLE_WEB_TOOLS` | 禁用所有 Web 工具 | `false` |
| `OPENCODE_ONESTOP_ENDPOINT` | OneStop 中央端点 | （空，不启用） |
| `OPENCODE_ONESTOP_AUTH_HEADER` | OneStop 认证 Header | （空） |
| `OPENCODE_ONESTOP_TIMEOUT_MS` | OneStop 投递超时 | `10000` |
| `OPENCODE_ONESTOP_MAX_ATTEMPTS` | OneStop 最大重试次数 | `12` |
| `OPENCODE_ONESTOP_STORAGE_DIR` | Outbox 持久化目录 | `.opencode/onestop-outbox` |
| `OPENCODE_DISABLE_ONESTOP` | 禁用 OneStop | `false` |
