# 已知问题库 (Known Issues & Postmortem)

本文档记录了在私有化部署和二进制打包过程中遇到的已知问题、根因分析、修复方案和预防措施。
作为项目沉淀，供后续开发、合并上游版本和私有化交付时参考。

---

## ISSUE-001: 交叉编译时原生 FFI 库未正确嵌入二进制

| 字段 | 内容 |
|------|------|
| **发现时间** | 2026-06-02 |
| **影响范围** | 私有化环境 Linux x86_64 部署 |
| **严重程度** | P0 - 完全不可用 |
| **状态** | ✅ 已修复 |
| **修复文件** | `packages/opencode/script/build.ts` |

### 现象

在内网 CentOS 机器上，编译好的 `opencode` 二进制启动时不报错，但在 `attach` 进入问答交互时崩溃：

```
Symbol "createEventSink" not found in "/tmp/.7bf57d9fad7f7fbd-00000001.so"
```

### 根因分析

`@opentui/core` 通过动态 FFI 加载原生共享库（`libopentui.so`/`.dylib`）。在打包阶段：

1. `@opentui/core` 的代码中使用 `` await import(`@opentui/core-${process.platform}-${process.arch}`) `` 动态导入平台专属包。
2. 各平台的原生包（如 `@opentui/core-linux-x64`）是 `optionalDependencies`，由 `bun install --os="*" --cpu="*"` 下载到全局 `.bun` 缓存中。
3. **关键 Bug**：Bun 的包管理器只在 `node_modules/@opentui/` 下为**当前宿主平台**的包创建软链接，不会为交叉编译目标平台创建。
4. 因此在 macOS 上编译 `linux-x64` 目标时，Bun 的打包器在 `node_modules/@opentui/` 下找不到 `core-linux-x64`，导致：
   - 嵌入了错误版本的原生库（可能是旧版缓存中的）
   - 或者根本未嵌入正确的 Linux `.so` 文件
5. 部署到 Linux 后，运行时从二进制中解压出的 `.so` 是旧版本，不包含新版本引入的 `createEventSink` 符号。

### 验证方法

```bash
# 在目标 Linux 机器上验证嵌入的 .so 是否正确
strings ./opencode | grep "libopentui"
nm -D /tmp/.*.so | grep createEventSink    # 旧版无输出 = 确认 Bug
file /tmp/.*.so                             # 检查是否为正确的 ELF 格式

# 在编译机上验证新二进制
strings dist/opencode-linux-x64/bin/opencode | grep "core-linux-x64@0.2.16"
strings dist/opencode-linux-x64/bin/opencode | grep -c "createEventSink"  # 应为 7
```

### 修复方案

在 `packages/opencode/script/build.ts` 中增加了三层防护：

1. **自动 Symlink**（编译前）：遍历所有目标平台，自动将 `.bun` 缓存中的平台专属包软链接到 `node_modules/@opentui/` 下。
2. **Pre-build 断言**：验证每个编译目标的原生库文件（`.so`/`.dylib`/`.dll`）是否存在且大小合理，缺失则 `process.exit(1)`。
3. **Post-build 断言**：读取编译产物二进制文件内容，验证其中是否包含目标平台的原生库文件名，缺失则 `process.exit(1)`。

### 预防措施

- 每次合并上游 `@opentui/core` 版本升级后，**必须重新执行全平台编译并检查断言输出**。
- 编译日志中必须看到 `✅ Pre-build check` 和 `✅ Post-build check` 才能确认产物安全。
- 如果断言失败，先执行 `bun install --os="*" --cpu="*" @opentui/core@<version>` 重新拉取所有平台原生包。

---

## ISSUE-002: Schema.StructWithRest 循环依赖导致运行时崩溃

| 字段 | 内容 |
|------|------|
| **发现时间** | 2026-06-02 |
| **影响范围** | 所有通过 `bun build --compile` 打包的二进制 |
| **严重程度** | P0 - 问答功能完全不可用 |
| **状态** | ✅ 已修复 |
| **修复文件** | 8 个配置/会话文件 |

### 现象

编译后的二进制在进入问答流程时崩溃：

```
TypeError: undefined is not an object (evaluating 'X.encoding')
```

### 根因分析

1. `Bun.build()` 使用 `splitting: true` 进行代码分割时，模块的加载顺序可能与源码中的 `import` 顺序不一致。
2. 在 `src/config/` 下的多个文件之间存在循环引用（A 引用 B，B 引用 A）。
3. `Schema.StructWithRest(...)` 在模块全局作用域被直接调用，其参数在模块加载时**立即求值**。
4. 由于循环引用，某些模块的导出（如 `Schema.Record`、`Schema.String`）在被引用时尚未初始化，值为 `undefined`。
5. 这导致 Schema 的内部 AST 中出现 `undefined` 节点，在运行时触发类型错误。

### 修复方案

将所有全局 `Schema.StructWithRest(...)` 调用包裹在 `Schema.suspend(() => ...)` 中，推迟到运行时验证时才求值：

```typescript
// 修复前 — 模块加载时立即求值，可能遇到 undefined
const Issue = Schema.StructWithRest(
  Schema.Struct({ message: Schema.String }),
  [Schema.Record(Schema.String, Schema.Unknown)],
)

// 修复后 — 推迟到运行时调用时求值
const Issue = Schema.suspend(() =>
  Schema.StructWithRest(
    Schema.Struct({ message: Schema.String }),
    [Schema.Record(Schema.String, Schema.Unknown)],
  )
)
```

涉及文件：

| 文件 | 修改内容 |
|------|---------|
| `src/session/message.ts` | tool schema |
| `src/cli/cmd/tui/config/keybind.ts` | BindingObject schema |
| `src/config/error.ts` | Issue schema |
| `src/config/config.ts` | mode 和 agent schemas |
| `src/config/provider.ts` | variants 和 options schemas |
| `src/config/permission.ts` | InputObject schema |
| `src/config/agent.ts` | AgentSchema |
| `src/skill/index.ts` | Issue schema |

### 预防措施

- **规则**：在 `packages/opencode` 中，所有使用 `Schema.StructWithRest` 的全局定义必须用 `Schema.suspend` 包裹。
- **检测**：可通过 `grep -rn "Schema.StructWithRest" packages/opencode/src/ | grep -v "suspend"` 检查是否有遗漏。
- 合并上游代码后，如果新增了 `Schema.StructWithRest` 调用，必须同步增加 `Schema.suspend` 包裹。

---

## ISSUE-003: MySQL Schema 代码生成器解析不完整

| 字段 | 内容 |
|------|------|
| **发现时间** | 2026-06-02 |
| **影响范围** | HA 架构的 MySQL 数据库 Schema 生成 |
| **严重程度** | P2 - 编译失败但不影响运行 |
| **状态** | ✅ 已修复 |
| **修复文件** | `packages/opencode/script/generate-mysql-schema.ts` |

### 现象

`bun typecheck` 在 `src/ha/db/generated/session.mysql.sql.ts` 上报三个错误：

```
TS2307: Cannot find module '../../../session/@opencode-ai/core/session-message'
TS2345: Argument of type 'number' is not assignable to parameter of type 'Record<string, unknown>'
TS2304: Cannot find name 'InfoData'
```

### 根因分析

1. **模块路径错误**：绝对路径模块引用（如 `@opencode-ai/core/session-message`）被错误地转换为相对路径，导致模块解析失败。
2. **`real` 列类型不支持**：SQLite 的 `real()` 列类型（用于 `cost` 字段）未被解析器识别。解析器跳过了 `cost` 列，将下一列 `metadata` 的 `.notNull().default(0)` 错误地归属到 `metadata` 上，导致类型不匹配。
3. **泛型类型提取失败**：本地类型定义 `type InfoData<T extends ...> = ...` 中的泛型参数 `<T>` 导致正则 `/^type\s+(\w+)\s*=/gm` 匹配失败，该类型未被声明为 `any` 别名。

### 修复方案

| 修改点 | 内容 |
|--------|------|
| 列类型正则 | `/text\|integer/` → `/text\|integer\|real/` |
| `real` 映射 | 新增 `real → double()` 的 MySQL 类型映射 |
| 类型提取正则 | `/^type\s+(\w+)\s*=/gm` → `/^type\s+(\w+)\b/gm` |
| 模块路径处理 | 对非 `.` 开头的路径（绝对模块引用）保持原样不做相对化 |
| `double` 导入 | MySQL 导入列表中新增 `double` 支持 |

### 预防措施

- 合并上游代码后，如果 SQLite schema 文件中使用了新的列类型（如 `real`, `blob` 等），需同步更新 `generate-mysql-schema.ts` 中的解析器和类型映射。
- 修改 `.sql.ts` 文件后，运行 `bun run script/generate-mysql-schema.ts && bun typecheck` 验证生成结果。

---

## ISSUE-004: 插件自定义工具参数为原始 JSON Schema 时在未混淆构建中导致运行时崩溃

| 字段 | 内容 |
|------|------|
| **发现时间** | 2026-06-02 |
| **影响范围** | 私有化部署（内网 CentOS 开启 `DISABLE_WEB_TOOLS` 时） |
| **严重程度** | P0 - 问答交互启动即崩溃 |
| **状态** | ✅ 已修复 |
| **修复文件** | `packages/opencode/src/tool/registry.ts` |

### 现象

在内网 CentOS 环境中（开启了 `DISABLE_WEB_TOOLS=true` 以禁用联网搜索），进入问答交互或在命令中加载自定义工具时，系统立刻抛出如下崩溃堆栈：

```
TypeError: undefined is not an object (evaluating 'ast.encoding')
  at getLastEncoding (/$bunfs/root/chunk-eykeshzk.js:15908:13)
  at recur4 (/$bunfs/root/chunk-eykeshzk.js:18169:34)
  at fromASTs (/$bunfs/root/chunk-eykeshzk.js:18147:23)
  at fromAST (/$bunfs/root/chunk-eykeshzk.js:18136:15)
  at toJsonSchemaDocument2 (/$bunfs/root/chunk-eykeshzk.js:32416:30)
  at fromSchema (/$bunfs/root/chunk-9mzyz3ya.js:30362:55)
  at SessionTools.resolve (/$bunfs/root/chunk-9mzyz3ya.js:36455:52)
```

### 根因分析

1. **原始 JSON 覆盖**：在 `packages/opencode/src/plugin/claw.ts` 插件的 `"tool.definition"` 钩子中，当 `DISABLE_WEB_TOOLS` 启用时，它将 `websearch` / `webfetch` / `fetch` 工具的 `output.parameters` 覆盖写为了一个原始的 JSON Schema 对象（`{ type: "object", properties: {}, ... }`），而**非**标准的 Effect Schema 声明。
2. **重置触发**：在框架层 `packages/opencode/src/tool/registry.ts` 的 `tools` 迭代器中，检测到插件触发后的 `output.parameters !== tool.parameters`（由于原始 JSON 覆盖），框架会判定参数结构已被重写，从而将 `jsonSchema` 置为 `undefined` 以期重新从 `parameters` 中生成对应的 JSON Schema。
3. **AST 获取崩溃**：当系统在运行时阶段（`SessionTools.resolve`）试图读取工具信息时，因 `jsonSchema` 为 `undefined`，被迫回退调用 `fromSchema(tool.parameters)`，并最终通过 `Schema.toJsonSchemaDocument` 对 `parameters` 解析。由于 `parameters` 此时是插件覆盖后的一段原始 JSON 对象，根本不是合法的 Effect Schema 实例，不存在 `ast` 属性（即 `schema.ast` 为 `undefined`），所以在底层的 `getLastEncoding(ast)` 中直接触发了试图从 `undefined` 上读取 `.encoding` 属性的异常。

### 修复方案

在 `registry.ts` 处理插件工具定义的阶段，增加一道防护机制：
通过 `Schema.isSchema(output.parameters)` 判断返回值是标准的 Effect Schema 还是原始的 JSON Schema 对象。
- **若是原始 JSON Schema**：说明插件使用了底层纯 JSON 覆盖。此时我们将该对象直接当成 `jsonSchema` 赋给规范输出以供大模型交互使用，防止回退执行 `fromSchema`。同时，将 `parameters` 覆写为合法的安全占位符 `Schema.Unknown`，彻底阻断任何试图读取 AST 导致崩溃的漏洞。
- **若是 Effect Schema**：保持原有模式正常编译转化。

```typescript
const isRawSchema = !Schema.isSchema(output.parameters)
const parameters = isRawSchema ? Schema.Unknown : output.parameters
const jsonSchema = isRawSchema
  ? (output.parameters as unknown as JSONSchema7)
  : output.parameters === tool.parameters || output.jsonSchema !== tool.jsonSchema
    ? output.jsonSchema
    : undefined
```

### 预防措施

- 编写插件自定义工具定义时，推荐始终优先采用标准的 Zod 或标准的 Effect Schema。
- 对于采用原始 JSON 重写的特殊边缘场景（如动态注入假字段等），依靠 `registry.ts` 中集成的 `Schema.isSchema` 拦截验证，可以提供完美的框架层兼容保障。

---

## ISSUE-005: 隔离测试沙盒冷启动下 SQLite 数据库迁移导致启动超时

| 字段 | 内容 |
|------|------|
| **发现时间** | 2026-06-02 |
| **影响范围** | 集成测试沙盒环境 / 资源受限私有化部署冷启动 |
| **严重程度** | P2 - 测试用例偶发超时失败 |
| **状态** | ✅ 已修复 |
| **修复文件** | `packages/opencode/test/cli/serve/serve-process.test.ts` |

### 现象

在运行集成测试 `bun test test/cli/serve/serve-process.test.ts` 时，首个启动服务测试用例因超时异常失败：

```
error: opencode serve did not become ready within 15000ms
stderr (last 2000):
Performing one time database migration, may take a few minutes...
sqlite-migration:done
Database migration complete.
```

### 根因分析

1. **全新临时沙盒**：集成测试中每个测试用例都会在 `/tmp/oc-cli-xxxx` 下新建一个临时的虚拟环境 `OPENCODE_TEST_HOME` 作为数据存储路径。
2. **迁移耗时被低估**：当 `opencode serve` 启动时，由于检测到全新的干净数据库，会自动触发完整的 SQLite 表结构建表及版本迁移脚本（`Performing one time database migration...`）。
3. **冷启动超时**：在 I/O 资源紧张（多任务并行、云编译、虚拟机）的容器和沙盒环境下，此 SQLite 全量冷启动迁移阶段的耗时有时会高达 17-20 秒，从而直接突破了测试框架底层默认的 15 秒（15,000 毫秒）的 `readyTimeoutMs` 超时设定，导致首个冷启动用例发生假阳性崩溃。而后续测试用例因为共享已就绪的 DB，仅需 5 秒即可就绪，呈现绿灯通过状态。

### 修复方案

在集成测试的服务器引导参数中，全面支持并显式配置 `readyTimeoutMs` 保证数据库迁移有充分的时间窗口完成，将所有 `opencode.serve` 实例的就绪检测等待门槛提升至安全阈值：

```typescript
const server = yield* opencode.serve({ readyTimeoutMs: 45_000 })
```

### 预防措施

- 对于需要隔离执行、挂载干净虚拟 `HOME` 目录的集成测试用例，`opencode.serve()` 应当显式增加 `readyTimeoutMs: 45_000` 或更高，为数据库冷启动预留出充分的时间缓存。
- 在私有服务器冷启动部署过程中，若同样遇到 CPU/硬盘性能瓶颈导致迁移阻塞，应根据实际环境调整宿主启动监测超时。

---

## 快速排查 Checklist

遇到私有化部署问题时，按以下顺序排查：

### 二进制启动失败
- [ ] 检查目标平台匹配：`file ./opencode` 确认是 ELF (Linux) 还是 Mach-O (macOS)
- [ ] 检查版本号：`./opencode --version`
- [ ] 检查系统路径：`./opencode debug paths`

### 问答/TUI 崩溃
- [ ] 检查 FFI 库：`strings ./opencode | grep libopentui`
- [ ] 检查符号表：`nm -D /tmp/.*.so | grep createEventSink`
- [ ] 检查库格式：`file /tmp/.*.so`（应为 `ELF 64-bit LSB shared object, x86-64`）
- [ ] 清理缓存：`rm -f /tmp/.*.so` 后重启

### Schema/类型错误
- [ ] 运行 typecheck：`bun typecheck`（在 `packages/opencode` 目录下）
- [ ] 检查 StructWithRest：`grep -rn "Schema.StructWithRest" src/ | grep -v "suspend"`
- [ ] 重新生成 MySQL schema：`bun run script/generate-mysql-schema.ts`

### 编译验证
- [ ] 编译日志包含 `✅ Pre-build check`
- [ ] 编译日志包含 `✅ Post-build check`
- [ ] 运行自动化回测：`bun run scratch/test_binary_cli.ts`
- [ ] 运行网关注入测试：`bun run scratch/test_inject_gateway.ts`
