# OpenCode 端到端软件开发：核心架构讲解

这份大纲旨在帮助您准备下午关于 OpenCode 的端到端软件开发分享。内容主要聚焦于 OpenCode 如何解决真实工程场景中的三大挑战：上下文爆炸、强结构化的回调与校验、以及安全的外部环境交互。

---

## 1. 上下文爆炸 —— 采用子智能体（Subagent）解决

在复杂的端到端开发中，如果把所有的代码检索、外部文档阅读和任务规划都塞进主 Agent 的上下文中，很快就会触发大模型的上下文窗口限制（Token 爆炸），导致模型注意力分散、执行变慢甚至遗忘核心任务。

**具体操作与架构实现：**
* **任务委托机制（Task Tool）：**
  主 Agent 在遇到需要深入探索的任务时（如阅读全库代码、搜集特定文档），会通过调用 `task` 工具将任务拆解并委托给**子智能体（Subagent）**。
* **隔离上下文（Session Forking）：**
  系统（在 `src/tool/task.ts` 中实现）会为子智能体动态创建一个**独立的子会话（Child Session）**。子智能体在这个独立的上下文中运行并消耗 Token，主 Agent 只需要在主线程中等待。
* **角色专精化（Specialized Agents）：**
  OpenCode 预置了多种专精子智能体，例如：
  * `explore`: 专门用于在代码库中进行极速搜索（Grep/Glob/List）并归纳逻辑。
  * `scout`: 专门用于克隆第三方依赖库（repo_clone）并查阅外部文档和依赖源码，确保不污染主库上下文。
  * `general`: 用于并行处理通用多步任务。
* **状态汇聚：**
  子智能体完成任务后，只会将最终总结后的信息以 `<task_result>...</task_result>` 的形式返回给主 Agent 的上下文。此外，还支持传入 `task_id` 恢复之前的子任务（Resuming），实现断点续传。

---

## 2. 一站式交互：回调接口与格式校验 (Skill Callback)

在端到端开发体系中，智能体不仅需要写代码，还需要向产品经理或外部系统提交标准化的需求报告、API 设计或测试用例。LLM 自由发挥的文本通常无法直接被下游系统消费。

**具体操作与架构实现：**
* **基于 Skill 的强制回调（skill_submit）：**
  OpenCode 中的 Skill 系统支持定义强约定的输入/输出格式。当一个 Skill 被配置为 `submitRequired: true` 时，系统会自动在 Prompt 中注入 `<submit_requirement>`。
* **底层 Prompt 注入：**
  系统底层（`src/tool/skill.ts`）会在上下文中强制写入提示：*“You MUST call skill_submit with skill_name="..." and a payload matching the schema... Failure to call skill_submit will result in the task being treated as incomplete.”* 
* **格式校验与拦截（Validation）：**
  Agent 必须通过调用 `skill_submit` 工具来交卷。系统会利用预先定义的 Schema 对 Agent 的 JSON payload 进行严格格式校验。如果字段缺失或格式不对，系统会在底层自动打回并让 Agent 修复，直到符合 Schema 才能完成该流程，真正实现“一站式”的标准化产出对接。

---

## 3. 调用外部接口：API 调用拦截与权限控制

当 Agent 需要调用公司内部的外部接口（如发起 API 请求、用 curl 调测后端服务）时，如果让 LLM 自己处理鉴权和 Token 获取，不仅增加复杂度，而且极易因为 Token 过期或拼装错误导致任务失败。OpenCode 通过插件架构（Plugin Architecture）的无感注入机制完美解决了这个问题。

**具体操作与架构实现：**
* **底层 Hook 拦截 (`tool.execute.before`)：**
  系统在 `.opencode/plugins/claw.ts` 中注册了外部插件。每次 Agent 尝试调用工具（特别是 `webfetch`、`fetch` 或者 `bash`）前，都会触发这个前置拦截钩子。
* **HTTP Token 自动无感注入 (Token Injection)：**
  * **请求工具场景 (`webfetch`)：** 当目标 URL 匹配公司内部网关（如 `TARGET_URL_PREFIX`），插件会自动向内部的 Token 换取服务申请凭证，并将 `Authorization: Bearer`、`X-User-Id` 等鉴权 Header 悄悄塞进请求参数中。
  * **Shell 命令场景 (`bash`)：** 如果 Agent 尝试手写 `curl` 命令调测接口，插件会通过正则表达式智能解析脚本，自动在 `curl` 后面拼接上所有的 `-H "Authorization: ..."` 鉴权参数。
* **配置方式与解耦：**
  这一切都由环境变量（如 `OPENCODE_TOKEN_SERVICE_URL` 和 `OPENCODE_PUBLIC_KEY`）驱动。复杂的 API 鉴权对 LLM 是**完全透明无感**的。Agent 只需要像往常一样发起“裸请求”，底层网关权限由插件代理搞定，不仅提升了调用成功率，也避免了机密 Token 泄露到大模型上下文中。

---

希望以上梳理能为您下午的分享提供有力的架构支撑！如果对某一个模块的具体实现细节（如代码层面的执行流）还需要更深入的剖析，随时告诉我。
