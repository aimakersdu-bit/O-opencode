# opencode Code Usage Service

独立的 Spring Boot 统计服务，用于接收 opencode TUI/Web/桌面端生成代码量事件，并写入 MySQL。

## Project Structure

服务按 MVC 和数据访问职责分层：

- `controller`：HTTP 接口和响应组装
- `service`：统计业务、时间范围解析和 CSV 导出
- `dao`：MyBatis Mapper 接口及持久化模型
- `dto`：请求及响应数据结构
- `config`：服务配置和访问令牌校验
- `migration`：数据库兼容迁移
- `src/main/resources/mapper`：MyBatis XML Mapper 和 SQL
- `src/main/resources/schema.sql`：首次启动建表 DDL

## MySQL

先创建数据库：

```sql
CREATE DATABASE opencode_analytics
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;
```

服务启动时会自动执行 `src/main/resources/schema.sql` 建表：

- `opencode_code_usage_event`：事件汇总表，`event_id` 幂等去重
- `opencode_code_usage_file`：文件明细表

事件类型：

- `tool_code`：每次 AI 工具调用产生的文件差异，是 AI 实际落盘代码量的唯一统计事件
- `generated_text_code`：聊天回复中 Markdown 代码块的代码量

## Start

```bash
cd packages/code-usage-service
CODE_USAGE_MYSQL_URL='jdbc:mysql://127.0.0.1:3306/opencode_analytics?useUnicode=true&characterEncoding=utf8&serverTimezone=Asia/Shanghai' \
CODE_USAGE_MYSQL_USERNAME='root' \
CODE_USAGE_MYSQL_PASSWORD='zzzccc129' \
CODE_USAGE_SERVICE_TOKEN='internal-secret-token' \
mvn spring-boot:run
```

如果不配置 `CODE_USAGE_SERVICE_TOKEN`，服务不会校验 `Authorization`，便于内网或本地调试。

## opencode Config

opencode 默认会向本机统计服务上报：

```text
http://127.0.0.1:8091/api/opencode/code-usage/events
```

所以本机默认部署时不需要额外配置。

如果要覆盖默认地址，使用 opencode 服务端配置文件 `~/.config/opencode/server-analytics.json`。客户端只允许访问 `8091` 端口，配置成其它端口时会回退到默认地址：

```json
{
  "codeUsage": {
    "enabled": true,
    "endpoint": "http://127.0.0.1:8091/api/opencode/code-usage/events",
    "token": "internal-secret-token",
    "timeoutMs": 3000
  }
}
```

也可以用环境变量覆盖：

```bash
OPENCODE_CODE_USAGE_ENDPOINT='http://127.0.0.1:8091/api/opencode/code-usage/events'
```

如果要关闭上报：

```bash
OPENCODE_CODE_USAGE_ENABLED=false
```

## APIs

写入事件：

```http
POST /api/opencode/code-usage/events
Authorization: Bearer internal-secret-token
Content-Type: application/json
```

按用户聚合：

```http
GET /api/opencode/code-usage/summary?from=2026-06-01T00:00:00Z&to=2026-07-01T00:00:00Z
```

返回结果会按 `username + eventType` 分组。

CSV 导出：

```http
GET /api/opencode/code-usage/export.csv?from=2026-06-01T00:00:00Z&to=2026-07-01T00:00:00Z
```
