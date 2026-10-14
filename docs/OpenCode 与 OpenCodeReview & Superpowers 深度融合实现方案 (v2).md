# OpenCode 与 OpenCodeReview & Superpowers 深度融合实现方案 (v2)

> **状态**：待用户评审确认 (Ready for Review)  
> **代码仓库**：
> - OpenCode 源码：`/Users/bigc/Downloads/claw/opencode`
> - OpenCodeReview 源码：`/Users/bigc/Downloads/codereview/open-code-review`
> - Superpowers 源码：`/Users/bigc/Downloads/claw/superpowers`

---

## 一、方案核心目标与价值

根据您的评审意见，本方案进行重大优化演进，实现三大维度的能力闭环：

1. **OCR 原生二进制直接内嵌打包在 OpenCode 中（零外部下载）**：
   - 仿照 IDEA 插件与 VS Code 扩展的内嵌打包设计，在 OpenCode 构建时将各架构原生 Go 二进制打包进内部资源（resources），启动或调用时自动释放至 `~/.aicr/bin/opencode/<version>/ocr`，彻底告别外网拉取与任何 Node/npm 依赖。
2. **Superpowers 源码默认打包进 OpenCode（免用户手动安装）**：
   - 将位于 `/Users/bigc/Downloads/claw/superpowers` 的 Superpowers 插件与技能系统作为 OpenCode 默认内置模块（Built-in Skills）整体打包，用户打开 OpenCode 即原生拥有完整的 Superpowers 软件工程工作流。
3. **全面复用 OpenCode 企业 AD 域模型进行审查（免独立 LLM 配置）**：
   - OCR 专注于确定性工程能力（`ocr delegate preview` 过滤无关变更、`ocr delegate rule` 注入企业规约）。
   - 代码审查的实际大模型推理，**直接走 OpenCode 企业 AD 域背后拉取的统一模型网络**，不给 OCR 额外配置模型与密钥，天然与企业私有化模型体系融为一体。

---

## 二、模块架构与交互时序图

### 1. 核心架构关系图

```mermaid
graph TD
    subgraph OpenCodeAllInOne["OpenCode 宿主应用 packages/opencode"]
        CoreDispatcher["Core 调度引擎"]
        EmbeddedOCR["内嵌 OCR 原生二进制 ~/.aicr/bin/opencode/ocr"]
        EmbeddedSP["内嵌 Superpowers 技能树 packages/superpowers"]
        ADModelClient["企业 AD 域统一模型客户端"]
    end

    User["开发者 / 终端用户"] --> CoreDispatcher
    CoreDispatcher --> EmbeddedSP
    EmbeddedSP -->|"1. 确定性过滤与规约提取"| EmbeddedOCR
    EmbeddedSP -->|"2. 驱动 Reviewer Subagent"| ADModelClient
    ADModelClient -->|"3. 深度代码审计推理"| EmbeddedSP
    EmbeddedSP -->|"4. 质量门禁 / 修复闭环"| CoreDispatcher
```

### 2. 深度结合交互时序图

```mermaid
sequenceDiagram
    autonumber
    actor Dev as 开发者 (Developer)
    participant Core as OpenCode 主引擎 (Core)
    participant SP as 内置 Superpowers (Skills)
    participant OCR as 内嵌 OCR 原生引擎 (Go Binary)
    participant AD as 企业 AD 域模型平台 (OpenCode Models)
    participant Sub as 审查子智能体 (Reviewer Subagent)

    Dev->>Core: 提交任务或触发 /review 命令
    Core->>SP: 激活 requesting-code-review 流程
    Note over SP,OCR: 第一阶段：OCR 确定性工程过滤与规则匹配
    SP->>OCR: 执行 ocr delegate preview (过滤 lock、生成物与无关文件)
    OCR-->>SP: 返回精准待审文件清单 + merge_base 基准信息 (JSON)
    SP->>OCR: 执行 ocr delegate rule (查询待审文件对应的规范)
    OCR-->>SP: 返回 .opencodereview/rule.json 企业规约 (JSON)

    Note over SP,AD: 第二阶段：使用 OpenCode AD 域模型进行深度审查
    SP->>Sub: 派发审查子智能体 (注入精准 Diff + 项目规约)
    Sub->>AD: 调用 OpenCode 配置的 AD 域模型进行上下文分析
    AD-->>Sub: 返回结构化缺陷判定 (行号、原因、等级)
    Sub-->>SP: 提交审查报告 (Findings: Critical / High / Medium / Low)

    Note over SP,Dev: 第三阶段：质量门禁与自动修复闭环
    alt 存在 High 或 Critical 阻断缺陷
        SP->>Core: 质量门禁阻断，派发 Fix Subagent 自动修复代码
        Core->>Dev: 报告发现的高危缺陷并展示自动修复结果
        Core->>SP: 重新触发 OCR 复检
    else 无高危缺陷 / 修复验证通过
        SP->>Core: verification-before-completion 门禁放行
        Core->>Dev: 审查通过，允许任务完成并准备合并
    end
```

---

## 三、详细实施任务清单

### Task 1: 将原生 OCR 二进制打包内嵌进 OpenCode 构建体系

**目标**：将多架构的 OCR 原生静态二进制放入 OpenCode 的资源目录，在打包（Desktop / CLI）时自动随包分发，运行时自动释放到 `~/.aicr/bin/opencode/<version>/ocr`，彻底实现“开箱即用”。

**Files:**
- Create: `/Users/bigc/Downloads/claw/opencode/packages/opencode/src/ocr/embedded-bin.ts`
- Modify: `/Users/bigc/Downloads/claw/opencode/packages/desktop/electron-builder.config.ts`
- Modify: `/Users/bigc/Downloads/claw/opencode/packages/desktop/package.json`
- Create: `/Users/bigc/Downloads/claw/opencode/packages/opencode/test/ocr/embedded.test.ts`

- [ ] **Step 1: 编写二进制内嵌与自愈释放单元测试**
测试场景：
1. 运行环境首次启动时，测试能自动从应用打包资源路径检测到内置二进制；
2. 自动解压/释放到 `~/.aicr/bin/opencode/1.12.8/ocr` 并设置权限 `0755`；
3. 如果已有 IDEA 或 VS Code 释放的二进制，建立软链或直接复用。

- [ ] **Step 2: 实现 `embedded-bin.ts` 运行时管理器**
实现方法：
- `ensureEmbeddedOcrBinary(): Promise<string>`：返回就绪的 OCR 二进制绝对路径；
- 架构映射：自动识别当前系统（`process.platform` 与 `process.arch`），提取对应二进制文件；
- 释放逻辑：版本隔离存储在 `~/.aicr/bin/opencode/<version>/ocr`。

- [ ] **Step 3: 配置打包脚本拷贝静态二进制**
在 `packages/desktop/electron-builder.config.ts` 的 `extraResources` 中添加原生二进制路径，确保桌面端与命令行打包时完整内嵌。

- [ ] **Step 4: 运行测试并验证通过**
运行：`bun test packages/opencode/test/ocr/embedded.test.ts`
期望：测试通过。

---

### Task 2: 将 Superpowers 源码默认打包内置至 OpenCode

**目标**：将位于 `/Users/bigc/Downloads/claw/superpowers` 的 Superpowers 插件与技能树直接作为 OpenCode 默认内置模块打包，不需要用户单独安装。

**Files:**
- Modify: `/Users/bigc/Downloads/claw/opencode/packages/opencode/src/skill/index.ts`
- Modify: `/Users/bigc/Downloads/claw/opencode/packages/opencode/src/plugin/loader.ts`
- Modify: `/Users/bigc/Downloads/claw/opencode/package.json`
- Create: `/Users/bigc/Downloads/claw/opencode/packages/opencode/test/skill/superpowers-builtin.test.ts`

- [ ] **Step 1: 编写内置 Superpowers 发现与加载测试**
测试 OpenCode 在未配置外部插件的情况下，依然默认加载 Superpowers 技能清单（`brainstorming`, `writing-plans`, `requesting-code-review`, `verification-before-completion`, `subagent-driven-development` 等）。

- [ ] **Step 2: 在 OpenCode 技能加载器中内置 Superpowers 技能源**
在 `packages/opencode/src/skill/index.ts` 中：
- 将 `/Users/bigc/Downloads/claw/superpowers/skills` 中的核心技能引入内置发现列表；
- 赋予内置技能优先加载权，免除用户在 `opencode.json` 中配置 git 地址。

- [ ] **Step 3: 运行测试并验证通过**
运行：`bun test packages/opencode/test/skill/superpowers-builtin.test.ts`
期望：所有 Superpowers 技能被识别为内置技能。

---

### Task 3: 实现 OCR 委托执行引擎（基于 OpenCode AD 域模型复用）

**目标**：封装原生 OCR 的 Delegation Mode（`preview` 与 `rule`），彻底解除 OCR 端对外部独立 LLM 服务的依赖，所有模型分析直接复用 OpenCode 企业 AD 域所拉取的模型。

**Files:**
- Create: `/Users/bigc/Downloads/claw/opencode/packages/opencode/src/ocr/runner.ts`
- Create: `/Users/bigc/Downloads/claw/opencode/packages/opencode/src/ocr/types.ts`
- Create: `/Users/bigc/Downloads/claw/opencode/packages/opencode/test/ocr/runner.test.ts`

- [ ] **Step 1: 编写 Delegation Mode 执行测试**
测试对 `ocr delegate preview --format json` 和 `ocr delegate rule --format json` 的调用与 JSON 解析。

- [ ] **Step 2: 实现 `runner.ts`**
- `runDelegatePreview(cwd: string, options?: PreviewOptions): Promise<DelegatePreviewResult>`：
  - 调用内置的 `~/.aicr/bin/opencode/.../ocr`；
  - 自动传入 `--format json`；
  - 返回精准待审文件清单（`reviewable_files`）、排除原因（`excluded_files`）及分支基准（`merge_base`）。
- `runDelegateRule(cwd: string, files: string[]): Promise<RuleGroupResult>`：
  - 查询待审文件匹配的 `.opencodereview/rule.json` 规则分组。

- [ ] **Step 3: 运行测试并验证通过**
运行：`bun test packages/opencode/test/ocr/runner.test.ts`
期望：测试通过。

---

### Task 4: 注册 OpenCode 原生 OCR 委托工具 (`packages/opencode/src/tool/ocr.ts`)

**目标**：在 OpenCode 内部注册原生工具 `ocr_delegate_preview` 与 `ocr_delegate_rule`，让 OpenCode 智能体能自主驱动审查。

**Files:**
- Create: `/Users/bigc/Downloads/claw/opencode/packages/opencode/src/tool/ocr.ts`
- Modify: `/Users/bigc/Downloads/claw/opencode/packages/opencode/src/tool/registry.ts`
- Create: `/Users/bigc/Downloads/claw/opencode/packages/opencode/test/tool/ocr.test.ts`

- [ ] **Step 1: 编写 OCR 工具类定义**
定义 `OcrDelegatePreviewTool` 与 `OcrDelegateRuleTool`：
- 参数 Schema 支持 `from`, `to`, `commit`, `exclude`；
- 输出纯结构化数据，专供 Reviewer Subagent 消费。

- [ ] **Step 2: 在 `tool/registry.ts` 中注册内置工具**
将工具挂载到 OpenCode 运行时系统工具列表中。

- [ ] **Step 3: 运行测试并验证通过**
运行：`bun test packages/opencode/test/tool/ocr.test.ts`
期望：工具注册并执行成功。

---

### Task 5: 改造 Superpowers 源码中的 `requesting-code-review` 审查流

**目标**：直接修改 `/Users/bigc/Downloads/claw/superpowers` 源码，将传统的生硬 `git diff` 升级为基于 OCR 委托的深度审查模式。

**Files:**
- Modify: `/Users/bigc/Downloads/claw/superpowers/skills/requesting-code-review/SKILL.md`
- Modify: `/Users/bigc/Downloads/claw/superpowers/skills/requesting-code-review/code-reviewer.md`

- [ ] **Step 1: 改造 `code-reviewer.md` 提示词模板**
指示 Reviewer Subagent：
1. 先调用 `ocr_delegate_preview` 获取经过工程过滤的变更文件列表（排除自动生成物、锁定文件）；
2. 调用 `ocr_delegate_rule` 提取对应的规范检查清单；
3. 直接使用 OpenCode 当前配置的 AD 域模型进行行级代码审查；
4. 按 `CRITICAL` / `HIGH` / `MEDIUM` / `LOW` 输出结构化问题定位与修复建议。

- [ ] **Step 2: 改造 `requesting-code-review/SKILL.md` 调度规范**
在任务闭环中，当存在 High 或 Critical 级别问题时，强制拦截并触发自动修复逻辑。

---

### Task 6: 改造 Superpowers 源码中的 `verification-before-completion` 质量门禁

**目标**：在智能体宣称“任务完成 / PR 准备合并”前，将 OCR 规则扫描与审查覆盖率纳入强制验证门禁。

**Files:**
- Modify: `/Users/bigc/Downloads/claw/superpowers/skills/verification-before-completion/SKILL.md`

- [ ] **Step 1: 注入 OCR 质量检查项**
在门禁清单中增加：
- 规则扫描：验证变更文件 100% 覆盖 `.opencodereview/rule.json` 红线要求；
- 覆盖率验证：验证 `reviewed_files / total_files` 达到 100%；
- 零高危阻断：确认无遗留的 Critical / High 问题。

---

### Task 7: 升级 OpenCode 内置 Slash Command `/review`

**目标**：用户在输入框键入 `/review` 时，直接享受内置 OCR 过滤 + Superpowers 审查 + AD 域模型分析的全流程服务。

**Files:**
- Modify: `/Users/bigc/Downloads/claw/opencode/packages/opencode/src/command/template/review.txt`
- Modify: `/Users/bigc/Downloads/claw/opencode/packages/opencode/src/command/index.ts`

- [ ] **Step 1: 更新 `/review` 命令提示词模板**
指示模型直接调用 `ocr_delegate_preview` 与 `ocr_delegate_rule` 启动结构化审查流。

---

### Task 8: 全链路端到端构建与协同验证

**目标**：完成打包构建，并在真实场景中验证：
1. 启动 OpenCode，验证 OCR 二进制已自动就绪（`~/.aicr/bin/opencode/`）；
2. 验证 Superpowers 技能已开箱即用（无需额外安装）；
3. 验证触发 `/review` 或任务提交时，成功调用 OCR 委托过滤，并通过 OpenCode AD 域模型生成结构化审查结论与自动修复闭环。

- [ ] **Step 1: 编译与类型检查**
运行：`bun run build && bun run test`（在 `/Users/bigc/Downloads/claw/opencode` 下）。

- [ ] **Step 2: 端到端功能闭环验证**
运行实测用例，验证完整时序图逻辑全部跑通。
