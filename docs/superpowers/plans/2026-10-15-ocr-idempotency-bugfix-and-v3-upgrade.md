# OCR Review Idempotency, Superpowers Bugfix Integration & v1.18.15-bx.3 Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 解决切页签状态丢失导致重复审查的问题、版本号升至 `1.18.15-bx.3`、实现审查生成 Markdown 报告、记录三大按钮点击决策以保障幂等性（已标问题不重复标注）、实现单条及一站式应用修复触发 Superpowers Bugfix 闭环。

**Architecture:** 
1. **会话级持久化 Store**：将 `OcrReviewStore` 按 `sessionID` 单例化管理，切换页签或开关侧边栏时保持审查阶段（idle/running/done）和发现列表不被重置，完全交由人工选择触发审查。
2. **决策持久化与幂等审查**：在 `.opencodereview/decisions.json` 记录「忽略/误报/应用修复」决策指纹，二次复审时自动跳过或继承已处理项，不再重复标注；每次审查及操作自动生成并同步 `.opencodereview/latest-review.md` 审查报告。
3. **Superpowers Bugfix 与一站应用修复**：点击「应用修复」和「一站应用修复」按钮时，组装标准的 Superpowers 调试与修复指令（携带行号、规约编号、问题和修复代码）推入当前会话，触发 `systematic-debugging` 与 `test-driven-development` 自动化修复闭环。

**Tech Stack:** Solid.js, TypeScript, Effect, Bun Test, Superpowers Workflow.

---

### File Structure Map

| 模块 | 负责文件 | 职责 |
|---|---|---|
| **版本升级** | `packages/opencode/package.json`<br>`packages/desktop/package.json`<br>`packages/app/package.json` | 将应用版本统一升级至 `1.18.15-bx.3` |
| **状态持久化** | `packages/app/src/pages/session/ocr-review/ocr-review-store.ts`<br>`packages/app/src/pages/session/ocr-review/use-ocr-review.ts` | 按 `sessionID` 缓存 Store，切页签保持状态，杜绝自动二次复查 |
| **报告与决策存储** | `packages/opencode/src/ocr/report-generator.ts`<br>`packages/opencode/src/server/routes/ocr.ts`<br>`packages/opencode/src/ocr/runner.ts` | 负责生成 Markdown 评审报告与 `.opencodereview/decisions.json` 读写及过滤 |
| **UI 按钮与一站修复** | `packages/app/src/pages/session/ocr-review/ocr-finding-card.tsx`<br>`packages/app/src/pages/session/ocr-review/ocr-done-view.tsx`<br>`packages/app/src/pages/session/ocr-review/types.ts` | 增加「一站应用修复」按钮，持久化三大按钮状态并格式化 Superpowers bugfix prompt |
| **测试套件** | `packages/app/src/pages/session/ocr-review/ocr-review.test.ts`<br>`packages/opencode/test/ocr/idempotency.test.ts` | 验证切页签状态持久性、决策幂等过滤、一站修复 prompt 组装及报告生成 |

---

### Task 1: 升级版本号至 1.18.15-bx.3

**Files:**
- Modify: `packages/opencode/package.json`
- Modify: `packages/desktop/package.json`
- Modify: `packages/app/package.json`

- [x] **Step 1: 更新三个 package.json 中的版本字段**
将 `"version": "1.18.15-bx.2"` 统一更新为 `"1.18.15-bx.3"`。

- [x] **Step 2: 验证版本号正确性**
运行 `grep -n "1.18.15-bx.3" packages/*/package.json`，确保三个包版本一致。

---

### Task 2: 解决切页签重复审查问题（Store 会话级单例化与人工选择触发）

**Files:**
- Modify: `packages/app/src/pages/session/ocr-review/ocr-review-store.ts`
- Modify: `packages/app/src/pages/session/ocr-review/use-ocr-review.ts`
- Modify: `packages/app/src/pages/session/ocr-review/ocr-review-panel.tsx`
- Test: `packages/app/src/pages/session/ocr-review/ocr-review.test.ts`

- [x] **Step 1: 编写测试验证 Store 实例按 sessionID 复用**
在 `ocr-review.test.ts` 中增加测试用例：同一个 `sessionID` 调用 `getOrCreateOcrReviewStore` 返回同一状态对象，切换回已完成审查的 session 不会变回 `idle`。

- [x] **Step 2: 实现 `getOrCreateOcrReviewStore(sessionID: string)`**
在 `ocr-review-store.ts` 中建立 `Map<string, OcrReviewStore>()` 单例映射。

- [x] **Step 3: 优化 `use-ocr-review.ts` 初始化生命周期**
1. 绑定传入的 `props.sessionID()` 获取或复用已有 Store。
2. 当 `store.state.stage === "done"` 或已完成初次探测时，切换页签不再重复触发 `loadModeFiles()` 与 `loadRules()`，完全保留已有评审结果。
3. 审查必须且仅能由用户点击「开始审查」或「重新复审」人工触发。

- [x] **Step 4: 运行前端单元测试**
Run: `bun test src/pages/session/ocr-review/ocr-review.test.ts` (在 `packages/app` 下)
Expected: PASS

---

### Task 3: 后端审查生成 Markdown 报告与决策持久化（幂等性）

**Files:**
- Create: `packages/opencode/src/ocr/report-generator.ts`
- Modify: `packages/opencode/src/ocr/runner.ts`
- Modify: `packages/opencode/src/ocr/types.ts`
- Modify: `packages/opencode/src/server/routes/ocr.ts`
- Test: `packages/opencode/test/ocr/idempotency.test.ts`

- [x] **Step 1: 编写决策持久化与幂等过滤单元测试**
测试场景：
1. 传入已标记为 `discarded` 或 `false_positive` 的 finding 指纹，重复运行 review 时自动过滤或继承状态，不计入扣分。
2. 运行 review 成功后，自动在 `.opencodereview/reports/` 生成 Markdown 报告文件，并更新 `.opencodereview/latest-review.md`。

- [x] **Step 2: 实现 `ReportGenerator` 生成 Markdown 报告**
在 `packages/opencode/src/ocr/report-generator.ts` 中实现：
- 渲染元数据（时间、模式、基准、文件数）
- 渲染总分、质量门禁判定与分类统计表
- 渲染规约命中清单
- 渲染各缺陷详情及当前处置状态（待处理、已忽略、误报、已修复）

- [x] **Step 3: 实现 `.opencodereview/decisions.json` 决策读写与过滤逻辑**
在 `runner.ts` 中：
- `saveDecision(cwd: string, findingId: string, status: OcrFindingStatus, metadata: ...)`：将决策按 `fingerprint`（`hash(file:line:ruleId:issue)`）追加或更新到 `.opencodereview/decisions.json`。
- 在 `runReview` 返回前，读取 `decisions.json`，已处置的问题自动标记为对应的 `status`，避免重复扣分与重复告警。
- 调用 `ReportGenerator` 同步生成/刷新 Markdown 审查报告。

- [x] **Step 4: 新增 `/ocr/decision` 与 `/ocr/report` 路由**
在 `packages/opencode/src/server/routes/ocr.ts` 中注册：
- `POST /ocr/decision`：前端点击忽略/误报/修复时异步持久化决策并更新报告。
- `GET /ocr/report`：获取当前最新的 Markdown 报告内容或路径。

- [x] **Step 5: 运行后端单元测试**
Run: `bun test --timeout 30000 test/ocr/idempotency.test.ts` (在 `packages/opencode` 下)
Expected: PASS

---

### Task 4: 前端三大按钮持久化与 Superpowers Bugfix 流程触发

**Files:**
- Modify: `packages/app/src/pages/session/ocr-review/use-ocr-review.ts`
- Modify: `packages/app/src/pages/session/ocr-review/ocr-finding-card.tsx`
- Modify: `packages/app/src/pages/session/ocr-review/ocr-done-view.tsx`
- Modify: `packages/app/src/pages/session/ocr-review/types.ts`
- Test: `packages/app/src/pages/session/ocr-review/ocr-review.test.ts`

- [x] **Step 1: 编写前端应用修复 prompt 与一站修复测试**
测试：
1. 点击单条「应用修复」，生成携带 Superpowers `systematic-debugging` 指令与缺陷上下文的标准 prompt。
2. 点击「一站应用修复」，将全部 open 状态缺陷聚合为批量 Bugfix prompt，同时全部标记为 `applied` 并触发保存。
3. 点击「忽略」与「误报」，调用后端 `/ocr/decision` 持久化，更新本地 Store 状态。

- [x] **Step 2: 升级 `applyFix` 提示词模板**
在 `use-ocr-review.ts` 中：
点击「应用修复」时，向当前 Session 发送格式化指令：
```markdown
/superpowers:systematic-debugging
请基于 AICodeReview 审查建议，对以下代码缺陷执行系统化 Bugfix 修复流程：

### 缺陷详情
- **文件与位置**：`{finding.file}:{finding.line}`
- **规约编号**：`{finding.ruleId}` ({finding.ruleName})
- **严重等级**：`{finding.severity.toUpperCase()}`
- **问题判定**：{finding.issue}

### 建议修复方案
```{ext}
{finding.recommendation}
```

### Superpowers Bugfix 执行要求
1. 运用 `systematic-debugging` 技能定位问题根因并复现；
2. 运用 `test-driven-development` 补充测试用例并执行精准修复；
3. 确保类型安全、零回归，修复后运行 `verification-before-completion` 校验。
```
并调用 `/ocr/decision` 将状态持久化为 `"applied"`。

- [x] **Step 3: 实现「一站应用修复」能力**
1. 在 `ocr-done-view.tsx` 顶部操作区新增「一站应用修复」按钮（显示待修复项数量，例如：`一站应用修复 (3)`）。
2. 在 `use-ocr-review.ts` 中实现 `applyAllFixes()`：
   - 提取所有 `status === "open"` 且具备修复建议的 findings；
   - 批量发送包含全部缺陷条目的 Superpowers 批量修复 prompt；
   - 批量更新状态为 `applied` 并调用 `/ocr/decision` 同步持久化；
   - 记入 OCR 执行日志。

- [x] **Step 4: 联动忽略与误报持久化**
在 `discardFinding` 和 `markFalsePositive` 中，异步调用 `/ocr/decision` 存储到 `.opencodereview/decisions.json` 并刷新 Markdown 报告。

- [x] **Step 5: 运行前端单元测试**
Run: `bun test src/pages/session/ocr-review/ocr-review.test.ts` (在 `packages/app` 下)
Expected: PASS

---

### Task 5: 全链路端到端验证与浏览器实测

- [x] **Step 1: 全项目类型检查**
Run: `bun typecheck` in `packages/opencode` && `bun typecheck` in `packages/app`
Expected: 0 errors

- [x] **Step 2: 全量单元测试**
Run: `bun test --timeout 30000 test/ocr/` in `packages/opencode`
Run: `bun test src/pages/session/ocr-review/` in `packages/app`
Expected: ALL PASS

- [x] **Step 3: 浏览器端真实交互验证**
使用 Browser Agent 验证：
1. 打开 `http://localhost:3000/.../session`；
2. 切换到 `AICodeReview`，手动点击「开始审查」，审查完成显示得分与缺陷；
3. 点击其中一条「忽略」，一条「误报」；
4. 切换到文件 Diff 页签，再切换回 `AICodeReview` 页签，验证评审结果完整保留，没有重新进行审查；
5. 点击「一站应用修复」，验证当前对话输入区/消息流成功接收到带 Superpowers 格式的 bugfix 提示词；
6. 检查 `.opencodereview/decisions.json` 与 `.opencodereview/latest-review.md` 已准确落盘。
