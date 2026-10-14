# SQLite 数据库名称收敛与最新修改时间平滑迁移 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 彻底消除 OpenCode 数据库文件名包含 Git 分支名称的问题，全局固定为 `opencode-baixin.db`；在数据目录按时间戳（`mtime`）自动检测最新修改的历史数据库，平滑复制迁移为目标库，并在目标库已是最优最新时跳过迁移。

**Architecture:** 在 `packages/core/src/database/database.ts` 层引入独立的数据库迁移与路径解析模块。在应用解析数据库路径时，扫描数据目录下所有 `opencode*.db` 文件，通过 `fs.statSync` 提取修改时间戳排序。若最新库不是 `opencode-baixin.db`，则联动拷贝主库及其 WAL/SHM 事务文件；若已是最新则跳过迁移，最终稳定返回统一的目标路径。

**Tech Stack:** TypeScript, Bun Test, Node.js `fs` / `path`, SQLite WAL Mode, Drizzle ORM

---

## 一、需求背景与根因分析

### 1. 现象
在 Windows（如 `AppData\Roaming\ai.opencode.desktop.dev\data\opencode\`）或 macOS/Linux 数据目录下，数据库文件被命名为：
- `opencode-Feature-zc-260728.db`
- `opencode-model-platform-attributes.db`（及同名 `.db-wal`, `.db-shm`）
- `opencode-publish-updates.db`

每次在不同分支下编译或运行，都会生成一个新的分支专属数据库，导致用户会话、设置和历史记录无法继承。

### 2. 根因
1. **构建注入阶段** (`packages/script/src/index.ts:26-31`)：在未显式配置 `OPENCODE_CHANNEL` 环境变量时，脚本调用 `git branch --show-current` 获取当前 Git 分支名作为 Channel 编译进代码。
2. **运行时路径阶段** (`packages/core/src/database/database.ts:43-55`)：只有 `latest`、`beta`、`prod` 才会解析为 `opencode.db`；分支名不在此白名单中，因此直接降级拼接为：
   ```ts
   join(Global.Path.data, `opencode-${InstallationChannel.replace(/[^a-zA-Z0-9._-]/g, "-")}.db`)
   ```

### 3. 本次重构目标
1. **全局统一数据库名称**：所有渠道及开发模式均固定连接 `opencode-baixin.db`。
2. **基于文件修改时间（`mtime`）自动平滑迁移**：
   - 启动时扫描数据目录中的所有候选数据库；
   - 提取文件 `mtimeMs` 并降序排序；
   - 若最新的数据库文件已经是 `opencode-baixin.db`，则**跳过数据迁移**，不作任何冗余写入；
   - 若最新的数据库文件是旧分支数据库（例如最新的就是 `opencode-model-platform-attributes.db`），则将其**完整复制为 `opencode-baixin.db`**；
   - 同时若存在对应的 `-wal` 和 `-shm` 事务文件，一并安全同步拷贝，确保未 Checkpoint 的事务日志完整保留。

---

## 二、架构设计与时序流程

### 迁移决策时序图

```mermaid
sequenceDiagram
    participant App as OpenCode 启动 / Database.path()
    participant Migrator as 迁移解析器 (resolveDatabasePath)
    participant FS as 本地文件系统 (Global.Path.data)

    App->>Migrator: 请求获取当前数据库路径
    Migrator->>FS: 扫描匹配 opencode*.db (排除 -wal / -shm)
    FS-->>Migrator: 返回数据库文件列表及 mtime 属性
    
    alt 目录为空或无历史数据库
        Migrator-->>App: 返回 opencode-baixin.db (由 SQLite 自行创建)
    else 存在历史数据库列表
        Migrator->>Migrator: 按 mtime 降序排序，取首个 latestFile
        alt latestFile.name === "opencode-baixin.db"
            Note over Migrator: 最新文件已是目标文件，跳过迁移
            Migrator-->>App: 返回 opencode-baixin.db
        else latestFile.name !== "opencode-baixin.db"
            Note over Migrator: 发现更新的历史库，执行迁移
            Migrator->>FS: 拷贝 latestFile -> opencode-baixin.db
            opt 存在 latestFile-wal / latestFile-shm
                Migrator->>FS: 同步拷贝为 opencode-baixin.db-wal / -shm
            end
            Migrator-->>App: 返回 opencode-baixin.db
        end
    end
```

---

## 三、实施任务清单

### Task 1: 编写数据库时间戳识别与平滑迁移的独立单元测试
**目标**：使用 TDD 方式覆盖全部边缘场景，确保跨平台文件系统操作稳定可靠。
**Files:**
- Create: `packages/core/test/database-migration-file.test.ts`

- [x] **Step 1: 搭建单元测试用例脚手架**
  - 创建独立临时目录作为 mock `dataDir`。
  - 编写测试 1：空目录下调用，返回目标路径，无任何多余拷贝行为。
  - 编写测试 2：存在多个历史分支库（如创建 `opencode-Feature-zc.db`，再延迟 50ms 创建 `opencode-model-platform.db`），验证正确选中最新的 `model-platform` 并拷贝为 `opencode-baixin.db`。
  - 编写测试 3：验证配套的 `.db-wal` 和 `.db-shm` 文件被一并安全同步拷贝。
  - 编写测试 4：当最新的文件已经是 `opencode-baixin.db` 时（如其 `mtime` 大于所有其他文件），断言目标文件内容未被旧文件覆盖（跳过迁移）。
  - 编写测试 5：显式配置 `Flag.OPENCODE_DB` 时维持最高优先级直接返回。
- [x] **Step 2: 运行测试以确认红灯（FAIL）**
  - 运行：`bun test packages/core/test/database-migration-file.test.ts`
  - 预期：因实现函数尚未完成而报错。

---

### Task 2: 实现数据库迁移器与路径收敛逻辑
**目标**：在 `packages/core/src/database/database.ts` 中实现高内聚的时间戳解析与文件迁移算法。
**Files:**
- Modify: `packages/core/src/database/database.ts`

- [x] **Step 1: 编写核心迁移函数 `migrateAndResolveDatabasePath`**
  ```ts
  export function migrateAndResolveDatabasePath(dataDir: string, targetFilename = "opencode-baixin.db"): string
  ```
  - 安全读取目录：使用 `fs.readdirSync` 获取文件，正则匹配 `/^opencode.*\.db$/i` 且排除 `\.db-(wal|shm)$/i`。
  - 时间戳提取：使用 `fs.statSync` 提取 `mtimeMs`。
  - 排序算法：数组按 `mtimeMs` 降序排列。
  - 幂等判断：若 `files[0].name === targetFilename`，直接返回目标绝对路径。
  - 安全复制：若存在更晚更新的旧库，调用 `fs.copyFileSync` 复制主库，并检测是否存在同名 `-wal` 和 `-shm` 进行级联拷贝。
- [x] **Step 2: 改造 `Database.path()` 接口**
  - 移除旧有的 `InstallationChannel` 分支拼接逻辑。
  - 若 `Flag.OPENCODE_DB` 存在则直接使用；否则调用 `migrateAndResolveDatabasePath(Global.Path.data, "opencode-baixin.db")`。
- [x] **Step 3: 运行单测以确认绿灯（PASS）**
  - 运行：`bun test packages/core/test/database-migration-file.test.ts`
  - 结果：6 个用例全部通过。

---

### Task 3: 运行全量核心测试与类型检查
**目标**：验证改动没有破坏任何现有的数据库连接、Session 读写及全局单例服务。
**Files:**
- Test: `packages/core/test/`

- [x] **Step 1: 运行 core 包所有数据库相关测试**
  - 运行：`bun test packages/core/test/session-create.test.ts` (19 pass)
- [x] **Step 2: 运行整个包类型检查**
  - 运行：`bun run --cwd packages/core typecheck` (tsgo --noEmit 成功)
- [x] **Step 3: 验证通过并确认工作区清洁度**

---

### Task 4: 模拟真实多分支历史数据库目录验证
**目标**：在本地模拟与用户 Windows 截图一致的复杂历史数据库环境，验证最终收敛为 `opencode-baixin.db` 的真实行为。
- [x] **Step 1: 编写临时验证脚本构造 `opencode-Feature-zc-260728.db` 和 `opencode-model-platform-attributes.db`**
- [x] **Step 2: 触发迁移器执行，验证生成 `opencode-baixin.db` 且内容与最新的 `model-platform-attributes.db` 完全一致**
- [x] **Step 3: 二次调用验证触发幂等跳过（无二次写入）**
