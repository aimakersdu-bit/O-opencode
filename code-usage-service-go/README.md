# opencode code usage service (Go)

这是 `code-usage-service` 的 Go 语言版本，保留 Java Spring Boot 版本不变。两个服务使用同一组 HTTP 接口和同一套 MySQL 表，客户端无需因为切换实现而修改上报地址。

## 功能

- `GET /health`
- `POST /api/opencode/code-usage/events`
- `GET /api/opencode/code-usage/summary?from=...&to=...`
- `GET /api/opencode/code-usage/export.csv?from=...&to=...`
- `POST /api/opencode/auth/ldap-login`

## 数据库

Go 版本启动时会自动创建表，DDL 同步放在 `sql/schema.sql`。

默认连接：

```bash
root:zzzccc129@tcp(127.0.0.1:3306)/opencode_analytics?parseTime=true&charset=utf8mb4&loc=Local
```

可以通过环境变量覆盖：

```bash
CODE_USAGE_MYSQL_DSN='root:zzzccc129@tcp(127.0.0.1:3306)/opencode_analytics?parseTime=true&charset=utf8mb4&loc=Local'
```

或者拆开配置：

```bash
CODE_USAGE_MYSQL_USERNAME=root
CODE_USAGE_MYSQL_PASSWORD=zzzccc129
CODE_USAGE_MYSQL_ADDR=127.0.0.1:3306
CODE_USAGE_MYSQL_DATABASE=opencode_analytics
```

## LDAP 配置

默认配置和 Java 版本保持一致：

```bash
CODE_USAGE_LDAP_ENABLED=true
CODE_USAGE_LDAP_SERVER_URI='ldap://172.19.130.3:389'
CODE_USAGE_LDAP_USE_SSL=false
CODE_USAGE_LDAP_BIND_DN='baixin_coder@oa.bx'
CODE_USAGE_LDAP_BIND_PASSWORD='8dErNZ8@'
CODE_USAGE_LDAP_USER_SEARCH_BASE='OU=中信百信银行,DC=oa,DC=bx'
CODE_USAGE_LDAP_USER_SEARCH_FILTER='(&(objectCategory=person)(objectClass=user)(|(userPrincipalName={username})(mail={email})))'
CODE_USAGE_LDAP_USERNAME_ATTRIBUTE=cn
CODE_USAGE_LDAP_EMAIL_ATTRIBUTE=mail
CODE_USAGE_LDAP_DISPLAY_NAME_ATTRIBUTE=displayName
CODE_USAGE_LDAP_USER_STATUS_ATTRIBUTE=userAccountControl
CODE_USAGE_LDAP_SEARCH_SCOPE=sub
CODE_USAGE_LDAP_TIMEOUT=5000
```

## 启动

```bash
cd code-usage-service-go
go mod tidy
go run ./cmd/server
```

服务默认监听 `8091`：

```bash
curl http://127.0.0.1:8091/health
```

## 编译

```bash
cd code-usage-service-go
go mod tidy
go build -o dist/code-usage-service-go ./cmd/server
```

## 日志

默认同时输出到控制台和：

```text
/var/log/iba/code-usage-service/info.log
```

可用 `CODE_USAGE_LOG_FILE` 覆盖。

## 鉴权

和 Java 版本一致：如果配置了 `CODE_USAGE_SERVICE_TOKEN`，除 `/health` 和 `/api/opencode/auth/ldap-login` 外，其它接口需要请求头：

```text
Authorization: Bearer <token>
```

## ECS 部署与运维 (Workbench)

针对远程 ECS 实例（如 `i-0jle27a6ly22jmi67ybd`）的自动化上传、静态交叉编译、发夹路由回环配置、systemd 服务托管与接口验证，详细操作步骤请参阅：
👉 [DEPLOY.md](./DEPLOY.md)

