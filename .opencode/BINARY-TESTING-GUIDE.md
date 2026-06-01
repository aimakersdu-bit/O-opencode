# Opencode 物理编译二进制回归测试指南 (Binary Testing & Verification Guide)

本指南总结了在合并上游大版本或发布新版本时，针对单体物理编译二进制（Compiled Binary Bundle）所执行的回归测试用例、测试指令、测试套件以及自动化集成验证脚本。这可以作为后续集成、发布和私有化环境验收时的标准 SOP。

---

## 1. 测试对象与环境准备

* **二进制路径**：`packages/opencode/dist/opencode-darwin-x64/bin/opencode` (或对应平台的 `darwin-arm64`/`linux-x64`/`windows`)
* **核心编译指令**：
  ```bash
  OPENCODE_VERSION=v1.15.13 bun run build --single --skip-embed-web-ui --skip-install
  ```
  *(注：使用 `OPENCODE_VERSION` 指定打包的版本号，使用 `--single` 限制单平台编译提升效率，使用 `--skip-embed-web-ui` 排除前端资源开销)*。

---

## 2. 回归测试用例清单与手工验证指令 (Manual Verification Cases)

为了测试编译产物在脱离 Bun/Node 源码依赖后的物理隔离运行状况，我们需要顺序运行以下 6 个核心测试用例：

### 用例 1：基础启动与版本校验
* **目的**：检验版本标识是否成功被环境注入，以及打包格式是否兼容 OS 环境。
* **执行指令**：
  ```bash
  ./dist/opencode-darwin-x64/bin/opencode --version
  ```
* **预期输出**：`v1.15.13` (无任何报错或警告)。

### 用例 2：命令行帮助菜单
* **目的**：校验 CLI 二级分发系统及底层参数解析。
* **执行指令**：
  ```bash
  ./dist/opencode-darwin-x64/bin/opencode --help
  ```
* **预期输出**：输出完整的 CLI 帮助菜单，显示 session, mcp, serve, run 等子命令。

### 用例 3：运行期系统路径校验
* **目的**：验证二进制包在不同用户环境下读取的用户主目录、配置目录、日志目录解析正常。
* **执行指令**：
  ```bash
  ./dist/opencode-darwin-x64/bin/opencode debug paths
  ```
* **预期输出**：输出完整的物理路径列表，如 `config` 对应于 `~/.config/opencode`，`state` 正常映射。

### 用例 4：插件动态载入状态校验
* **目的**：确保物理二进制运行时已成功且安全地挂载了内部及外部指定的插件。
* **执行指令**：
  ```bash
  ./dist/opencode-darwin-x64/bin/opencode debug info
  ```
* **预期输出**：在 `plugins` 部分中清晰展示出已加载的插件：
  ```yaml
  plugins:
  - superpowers@git+https://github.com/obra/superpowers.git
  - file:///Users/bigc/Downloads/claw/opencode/.opencode/plugins/claw.ts
  ```
  *(注：必须包含 `claw.ts`，代表 Claw 身份注入钩子处于全局激活状态)*。

### 用例 5：数据库与会话数据检索
* **目的**：测试内置的 SQLite 驱动、Effect 数据流协程转换以及 schema 兼容性。
* **执行指令**：
  ```bash
  ./dist/opencode-darwin-x64/bin/opencode session list
  ```
* **预期输出**：以完美的 ASCII 表格输出当前用户工作区的 Session ID、Title 以及 Updated 更新时间，表明 SQLite IO 与 TUI 连通无阻。

### 用例 6：MCP 服务高可用重连与网络心跳
* **目的**：验证多节点高可用 MCP 配置读取，测试 liveness 心跳检测和重连 Effect 状态机的健全性。
* **执行指令**：
  ```bash
  ./dist/opencode-darwin-x64/bin/opencode mcp list
  ```
* **预期输出**：正确列出本地注册的所有 MCP 服务，且对于未启动的微服务能优雅打印出 `SSE error: Unable to connect.` 错误并平滑退出，**绝对不发生类型死锁或心跳循环内存泄露**。

---

## 3. 自动化集成测试脚本 (Automated Integration Testing)

为了实现无人值守的自动化流水线，我们编写了以下两个集成测试脚本，可直接在终端中一键唤起：

### 3.1 物理二进制 CLI 核心链条校验
* **测试脚本**：[scratch/test_binary_cli.ts](file:///Users/bigc/Downloads/claw/opencode/scratch/test_binary_cli.ts)
* **执行指令**：
  ```bash
  bun run scratch/test_binary_cli.ts
  ```
* **自动化断言内容**：
  1. 调用 `--version`，断言是否输出 `v1.15.13`。
  2. 调用 `debug paths`，断言是否正常返回 config/data。
  3. 调用 `debug info`，断言并识别 `claw.ts` 全局插件已安全挂载。
  4. 调用 `session list`，断言能连通 SQLite。
  5. 调用 `mcp list`，断言 liveness 活性握手失败能够正常被 Effect 状态机优雅捕获。

### 3.2 Claw Inject (Token 注入) 端到端物理网关联调测试
* **测试脚本**：[scratch/test_inject_gateway.ts](file:///Users/bigc/Downloads/claw/opencode/scratch/test_inject_gateway.ts)
* **执行指令**：
  ```bash
  bun run scratch/test_inject_gateway.ts
  ```
* **自动化联调内容**：
  1. 启动本地 Mock Token 鉴权服务器（端口 `9999`）。
  2. 启动受信任 Mock API 网络网关（端口 `8000`）。
  3. 构建环境鉴权参数，调用 ClawPlugin 的 `tool.execute.before` 钩子拦截 `bash` 中的 `curl` 指令。
  4. 验证原命令 `curl http://localhost:8000/api/endpoint` 被改写为含有 Bearer Token、X-User-Id 等丰富物理网关头部的请求。
  5. 由 Bun 派生子进程真实发起网络通信，由 Mock API Gateway 接收并断言头部一致性，完成 E2E 物理级网络联调闭环。

---

## 4. 内网私有化环境（零信任）安全性验证用例

在高度受限的内网隔离或私有化企业级部署中，必须执行以下两项网络边界测试：

### 4.1 外网工具彻底屏蔽测试
* **设置环境变量**：`OPENCODE_DISABLE_WEB_TOOLS=1`
* **测试方法**：模拟大模型调用 `websearch`, `webfetch`。
* **预期结果**：工具元定义中的 `description` 强制被 ClawPlugin 改写为 `[DISABLED] This tool is not available in the current environment.` 且参数列表置空 `{}`，彻底切断外网流量。

### 4.2 零信任定向 Token 注入验证
* **设置环境变量**：配置受信任前缀 `OPENCODE_TARGET_URL_PREFIX=http://internal-api.corp`
* **测试用例 1**：发送命令给 `http://internal-api.corp/v1` $\rightarrow$ **预期**：成功注入 Token 授权头。
* **测试用例 2**：发送命令给外部未知站点 `http://unsafe-external-site.com` $\rightarrow$ **预期**：ClawPlugin **保持原样，绝对不注入任何 Token 头**，防止凭证在未知网络泄露。
