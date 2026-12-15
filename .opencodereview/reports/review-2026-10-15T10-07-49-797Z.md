# AICodeReview 审查报告

> 自动生成于：`2026-10-15 10:07:49` | 审查范围：`uncommitted`

## 质量综合判定

- **综合健康得分**：`38` / 100
- **质量结论**：⚠️ 需改进 (NEEDS_FIX)
- **处置统计**：共 `13` 处缺陷（待处理: `13` / 已应用修复: `0` / 已忽略: `0` / 误报: `0`）

### 缺陷等级分布

| 严重程度 (Severity) | 待处理数量 | 扣分权重 |
|---|---|---|
| 🔴 严重 (Critical) | 0 | -25 分 / 项 |
| 🟠 高危 (High) | 0 | -15 分 / 项 |
| 🟡 中危 (Medium) | 12 | -5 分 / 项 |
| ⚪ 低危 (Low) | 1 | -2 分 / 项 |

## 详细审查项清单

| 序号 | 状态 | 严重级别 | 文件位置 | 规则编号 | 核心问题 |
|---|---|---|---|---|---|
| 1 | 🔴 待处理 | `MEDIUM` | `packages/app/package.json:1` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/package.json]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 2 | 🔴 待处理 | `MEDIUM` | `packages/app/src/pages/session/ocr-review/ocr-done-view.tsx:8` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 3 | 🔴 待处理 | `MEDIUM` | `packages/app/src/pages/session/ocr-review/ocr-log-drawer.tsx:6` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 4 | 🔴 待处理 | `MEDIUM` | `packages/app/src/pages/session/ocr-review/ocr-review-panel.tsx:10` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 5 | 🔴 待处理 | `MEDIUM` | `packages/app/src/pages/session/ocr-review/ocr-review-store.ts:28` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 6 | 🔴 待处理 | `MEDIUM` | `packages/app/src/pages/session/ocr-review/types.ts:1` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 7 | 🔴 待处理 | `MEDIUM` | `packages/app/src/pages/session/ocr-review/use-ocr-review.ts:15` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 8 | 🔴 待处理 | `LOW` | `packages/app/src/pages/session/session-side-panel.tsx:611` | `STYLE-004` | 深层嵌套条件分支增加认知负荷，建议提取为卫语句早期返回。 |
| 9 | 🔴 待处理 | `MEDIUM` | `packages/desktop/package.json:1` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/package.json]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 10 | 🔴 待处理 | `MEDIUM` | `packages/opencode/package.json:1` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/package.json]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 11 | 🔴 待处理 | `MEDIUM` | `packages/opencode/src/ocr/runner.ts:21` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 12 | 🔴 待处理 | `MEDIUM` | `packages/opencode/src/server/routes/ocr.ts:7` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 13 | 🔴 待处理 | `MEDIUM` | `packages/opencode/src/ocr/report-generator.ts:5` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |

---

### 缺陷修复建议详情

#### [Issue #1] packages/app/package.json:1 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/package.json]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #2] packages/app/src/pages/session/ocr-review/ocr-done-view.tsx:8 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #3] packages/app/src/pages/session/ocr-review/ocr-log-drawer.tsx:6 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #4] packages/app/src/pages/session/ocr-review/ocr-review-panel.tsx:10 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #5] packages/app/src/pages/session/ocr-review/ocr-review-store.ts:28 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #6] packages/app/src/pages/session/ocr-review/types.ts:1 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #7] packages/app/src/pages/session/ocr-review/use-ocr-review.ts:15 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #8] packages/app/src/pages/session/session-side-panel.tsx:611 [LOW]
- **规约**：`STYLE-004` (代码复杂度与早期返回优化)
- **状态**：`open`
- **问题描述**：深层嵌套条件分支增加认知负荷，建议提取为卫语句早期返回。

**修复建议**：
```
将反向条件提前处理：if (!condition) return; 简化主干执行流程。
```

#### [Issue #9] packages/desktop/package.json:1 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/package.json]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #10] packages/opencode/package.json:1 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/package.json]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #11] packages/opencode/src/ocr/runner.ts:21 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #12] packages/opencode/src/server/routes/ocr.ts:7 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #13] packages/opencode/src/ocr/report-generator.ts:5 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```
