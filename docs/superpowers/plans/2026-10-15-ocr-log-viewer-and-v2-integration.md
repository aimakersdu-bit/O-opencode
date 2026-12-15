# OCR Log Viewer & OpenCodeReview-Superpowers v2 Integration Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现 OCR 原生调用的结构化日志采集与可随时展开/收起的终端式日志展示界面，并闭环 Superpowers 审查与门禁规则及 `/review` 命令。

**Architecture:** 后端在 `OcrRunner` 与路由层收集 OCR 每次二进制调用命令（参数、工作区、耗时、标准输出与错误），前端在 `ocr-review-store` 中维护日志状态流，并开发高度可折叠的 `OcrLogDrawer` 组件嵌入 `OcrReviewPanel`，配合顶部状态栏一键收起/展开与清空复制；最后使用浏览器自动化进行真实界面测试。

**Tech Stack:** Solid.js, TypeScript, TailwindCSS, Bun Test, Playwright / Antigravity Browser Agent.

---

### Task 1: 扩展后端 OCR 调用日志收集与路由协议

**Files:**
- Modify: `packages/opencode/src/ocr/types.ts`
- Modify: `packages/opencode/src/ocr/runner.ts`
- Modify: `packages/opencode/src/server/routes/ocr.ts`
- Test: `packages/opencode/test/ocr/runner.test.ts`

- [x] **Step 1: 在 types.ts 中定义 OcrLogEntry 接口**
在 `packages/opencode/src/ocr/types.ts` 中增加：
```typescript
export interface OcrLogEntry {
  id: string
  timestamp: string
  level: "cmd" | "info" | "success" | "warn" | "error"
  message: string
  durationMs?: number
  command?: string
  details?: string
}
```

- [x] **Step 2: 在 runner.ts 中记录每次执行的命令、耗时与标准输出**
在 `OcrRunner.runCommand` 与各执行函数中记录执行时间戳、命令全路径、参数和耗时，并返回或缓冲日志。

- [x] **Step 3: 更新 /ocr/preview, /ocr/rules, /ocr/review 返回结构中携带 logs**
确保前端每次请求均能收到服务端执行原生二进制的真实输出与耗时。

- [x] **Step 4: 运行后端单元测试验证日志生成**
Run: `bun test --timeout 30000 test/ocr/runner.test.ts` (在 `packages/opencode` 下)
Expected: PASS

---

### Task 2: 扩展前端 OCR Store 状态与日志管理

**Files:**
- Modify: `packages/app/src/pages/session/ocr-review/types.ts`
- Modify: `packages/app/src/pages/session/ocr-review/ocr-review-store.ts`
- Modify: `packages/app/src/pages/session/ocr-review/use-ocr-review.ts`
- Test: `packages/app/src/pages/session/ocr-review/ocr-review.test.ts`

- [x] **Step 1: 在前端 types.ts 中增加 OcrLogEntry 与 logs 状态字段**
定义 `logs: OcrLogEntry[]` 以及 `isLogsOpen: boolean`。

- [x] **Step 2: 在 ocr-review-store.ts 中实现日志的增加、清空与展开/收起切换**
增加 `addLog`, `clearLogs`, `toggleLogs`, `setLogsOpen` 操作方法。

- [x] **Step 3: 在 use-ocr-review.ts 中全流程埋入精准日志**
在生命周期、分支变更、OCR 二进制调用、规则加载与审查推理各个阶段记录带有明确级别（`[CMD]`, `[INFO]`, `[SUCCESS]`, `[ERROR]`）的日志条目。

- [x] **Step 4: 编写并运行前端 Store 单元测试**
Run: `bun test src/pages/session/ocr-review/ocr-review.test.ts` (在 `packages/app` 下)
Expected: PASS

---

### Task 3: 实现可自由收起的 OCR 日志抽屉组件 (`OcrLogDrawer`)

**Files:**
- Create: `packages/app/src/pages/session/ocr-review/ocr-log-drawer.tsx`
- Modify: `packages/app/src/pages/session/ocr-review/ocr-review-panel.tsx`

- [x] **Step 1: 开发 OcrLogDrawer 组件**
特性：
1. **收起态（Collapsed）**：底部紧凑工具条，显示终端图标、最新一条日志简报、日志总数徽标、一键展开按钮。
2. **展开态（Expanded）**：平滑升起终端视窗，深色高对比度控制台风格；每条日志展示时分秒时间戳、级别标签（蓝绿红黄）、高亮命令行；支持折叠展示 details 详尽输出。
3. **收起控制（Collapse control）**：提供明显的“收起日志”按钮、快捷关闭图标，并支持随时一键关闭收回。
4. **实用操作**：支持“清空”与“一键复制全部日志到剪贴板”。

- [x] **Step 2: 在 OcrReviewPanel 中集成日志抽屉与顶部快捷入口**
在面板顶部操作区增加“日志”切换按钮（带徽标提示），在面板底部挂载 `OcrLogDrawer`，确保在 idle/running/done 三种状态下均能随时收起与展开查看。

- [x] **Step 3: 运行 app 单元测试**
Run: `bun test src/pages/session/ocr-review/ocr-review.test.ts` (在 `packages/app` 下)
Expected: PASS

---

### Task 4: 闭环 Superpowers 技能与 `/review` 提示词模板 (v2 剩余任务)

**Files:**
- Modify: `packages/opencode/resources/superpowers/skills/requesting-code-review/code-reviewer.md`
- Modify: `packages/opencode/resources/superpowers/skills/verification-before-completion/SKILL.md`
- Modify: `packages/opencode/src/command/template/review.txt`

- [x] **Step 1: 升级 code-reviewer.md**
注入优先调用 `ocr_delegate_preview` 与 `ocr_delegate_rule` 进行工程文件过滤与企业红线规范提取的指令。

- [x] **Step 2: 升级 verification-before-completion 门禁**
要求完成前进行 OCR 规约符合度核验与零高危阻断确认。

- [x] **Step 3: 升级 review.txt 命令模板**
提示词直接指引使用 OCR 原生委托工具进行结构化代码审计。

---

### Task 5: 调起浏览器进行端到端全功能实测与视觉验证

**Tools:**
- `browser_subagent`

- [x] **Step 1: 导航至 Web 会话界面**
打开 `http://localhost:3000/L1VzZXJzL2JpZ2MvRG93bmxvYWRzL2NsYXcvb3BlbmNvZGU/session`。

- [x] **Step 2: 切换到 AICodeReview 面板并触发审查**
点击右侧面板 AICodeReview Tab，切换不同审查模式（未提交修改 / 对比基准分支），观察日志实时写入。

- [x] **Step 3: 测试日志界面的展开与收起**
点击“展开日志”，验证控制台日志窗口显示命令行输出、时间戳、详细信息；然后点击“收起”按钮，验证日志界面立即顺畅收起，不遮挡文件列表和审查结果。

- [x] **Step 4: 截图取证确认完成**
保存日志展开态与收起态的高清截图存入 artifacts。
