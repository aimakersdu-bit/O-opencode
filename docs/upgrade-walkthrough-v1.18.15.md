# Opencode 升级到 v1.18.15 总结与验证报告 (Walkthrough)

## 1. 概述与完成状态
已成功从 `dev` 分支创建独立升级分支 `upgrade-v1-18-15`，并将官方 Tag `v1.18.15` 完整合并到当前项目中。所有受影响的文件均已人工精细比对与解决，保持了平台专属改动（如 LDAP 身份验证及模型平台功能），并成功集成了上游 `v1.18.15` 的最新 UI/UX 增强和架构演进。

---

## 2. 变更影响范围 (Scope of Changes & Impact)

| 模块 / 组件 (Component) | 核心变更点 (Key Changes in v1.18.15) | 本地保留与兼容处理 (Custom Retention & Compatibility) |
| :--- | :--- | :--- |
| **`packages/app/src/components/`**<br>`dialog-connect-provider.tsx`<br>`dialog-custom-provider.tsx`<br>`dialog-select-model.tsx`<br>`dialog-select-server.tsx`<br>`dialog-settings.tsx`<br>`model-selector-popover.tsx`<br>`prompt-input.tsx`<br>`prompt-input/submit.ts`<br>`settings-providers.tsx`<br>`settings-v2/` | - 引入新的 `ModelSelectorPopover` 触发器结构与 `DialogSelectModelUnpaid`<br>- 优化 Settings V2 设置面板（含 Popular 供应商展示与折叠状态持久化）<br>- 支持自定义服务/提供商的快捷接入与交互逻辑 | - 保留了 `opencode-model-platform` 的过滤逻辑与判断<br>- 修复并集成了 `submit.ts` 中的 `startTransition` 与 `sendFollowupDraft` 流程<br>- 保留了桌面版/网页版的付费与权限模型校验 |
| **`packages/app/src/context/`**<br>`server-sdk.tsx`<br>`server-sync.tsx`<br>`settings.tsx` | - 升级了 `ServerSDK` 事件数据适配 `adaptServerEvent` 与 `createCompatibleApi`<br>- 增加 `createHomeSessionIndexCache` 会话缓存机制<br>- 增加 `shouldEnableNewLayout` 和 `layoutTransitionState` 新布局过渡策略 | - 完美融合了 `server-sdk.tsx` 中的 LDAP/JWT 身份验证机制 (`auth`, `login`, `logout`, `renewSession`)<br>- 保留了全局/服务器 scope 的配置更新事件通知 |
| **`packages/app/src/hooks/` & `pages/`**<br>`use-providers.ts`<br>`layout.tsx`<br>`session-composer-controls.ts` | - 引入 `popularProviders` 列表与全新 `SettingsProvidersV2` 视图<br>- `layout.tsx` 集成了新的客户端提示与更新通知处理 | - 保留了 `withGlobalModelPlatform` 和 `visibleProviderCatalog` 中针对桌面平台的特化渲染逻辑 |

---

## 3. 代码生成与类型/单元测试验证 (Verification Results)

### 3.1 代码生成 (Code Generation)
1. **JavaScript SDK 重新生成**:
   - 运行 `./packages/sdk/js/script/build.ts`
   - ✅ 成功在 `packages/sdk/js/src/v2/gen` 中生成最新的 Client & Core SDK 声明文件。
2. **Client HTTP API 生成**:
   - 运行 `bun run generate`（位于 `packages/client`）
   - ✅ 成功按官方 Protocol Schema 重新生成类型与客户端 API。
3. **依赖同步**:
   - 运行 `bun install`
   - ✅ 依赖锁文件与 Workspace 链接更新成功（Installed 94 packages）。

### 3.2 Git 合并与发布记录 (Git Merge & Release Tag)
- **Branch**: `upgrade-v1-18-15`
- **Commit**: `feat(opencode): merge v1.18.15 upstream release` (`e0dd93332e`)
- **Release Version**: `1.18.15-bx`
- **Git Tag**: `v1.18.15-bx`

### 3.3 自动化功能与单元测试与 Release 打包
- **单元测试**:
  - 执行 `bun test test/ide/ide.test.ts` (10/10 tests PASSED)
  - 执行 `bun test test/permission-task.test.ts` (Permissions & Task evaluators PASSED)
  - 执行 `test/background/job.test.ts` & `test/event-manifest.test.ts` (PASSED)
- **自定义 Release 打包**:
  - 单二进制文件: `packages/opencode/dist/opencode-darwin-x64/bin/opencode` (113MB)
  - 发布压缩包: `packages/opencode/dist/opencode-darwin-x64.zip` (38.1MB)
  - 版本号校验: `./opencode --version` -> `1.18.15-bx` (PASSED)
