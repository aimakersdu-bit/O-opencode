# AICodeReview 审查报告

> 自动生成于：`2026-10-16 02:59:43` | 审查范围：`uncommitted`

## 质量综合判定

- **综合健康得分**：`80` / 100
- **质量结论**：⚠️ 需改进 (NEEDS_FIX)
- **处置统计**：共 `4` 处缺陷（待处理: `4` / 已应用修复: `0` / 已忽略: `0` / 误报: `0`）

### 缺陷等级分布

| 严重程度 (Severity) | 待处理数量 | 扣分权重 |
|---|---|---|
| 🔴 严重 (Critical) | 0 | -25 分 / 项 |
| 🟠 高危 (High) | 0 | -15 分 / 项 |
| 🟡 中危 (Medium) | 4 | -5 分 / 项 |
| ⚪ 低危 (Low) | 0 | -2 分 / 项 |

## 详细审查项清单

| 序号 | 状态 | 严重级别 | 文件位置 | 规则编号 | 核心问题 |
|---|---|---|---|---|---|
| 1 | 🔴 待处理 | `MEDIUM` | `packages/app/src/pages/session/ocr-review/ocr-log-drawer.tsx:6` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 2 | 🔴 待处理 | `MEDIUM` | `packages/app/src/pages/session/ocr-review/ocr-review-panel.tsx:10` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 3 | 🔴 待处理 | `MEDIUM` | `packages/app/src/pages/session/ocr-review/use-ocr-review.ts:15` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |
| 4 | 🔴 待处理 | `MEDIUM` | `packages/opencode/src/ocr/runner.ts:22` | `ARCH-RULE-MATCH` | 已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。 |

---

### 缺陷修复建议详情

#### [Issue #1] packages/app/src/pages/session/ocr-review/ocr-log-drawer.tsx:6 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #2] packages/app/src/pages/session/ocr-review/ocr-review-panel.tsx:10 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #3] packages/app/src/pages/session/ocr-review/use-ocr-review.ts:15 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```

#### [Issue #4] packages/opencode/src/ocr/runner.ts:22 [MEDIUM]
- **规约**：`ARCH-RULE-MATCH` (OCR 规约校验与边界防护)
- **状态**：`open`
- **问题描述**：已由 OCR 命中规则组 [system / **/*.{ts,js,tsx,jsx,mjs,cjs}]。建议强化此核心入口的参数边界校验与资源释放保障。

**修复建议**：
```
确认输入参数非空约束并在离开作用域前确保生命周期资源被正确释放或回收。
```
