# Code Usage Service (Go) ECS 部署与运维手册

本文档记录 `code-usage-service-go` 在远程 ECS 实例（通过 `workbench` CLI）上的完整构建、部署、网络配置、systemd 托管与验证流程，以及 OpenCode 客户端打包命令。

---

## 一、 部署环境背景

- **目标机器**: 阿里云 ECS 实例 `i-0jle27a6ly22jmi67ybd`
- **系统架构**: Linux x86_64 (Alibaba Cloud Linux 8 / CentOS 8 兼容)
- **服务安装路径**: `/opt/code-usage-service-go`
- **配置文件**: `/opt/code-usage-service-go/config.json`
- **日志目录**: `/var/log/iba/code-usage-service/`
- **服务监听端口**: `8091`（ECS 上的 `8092` 端口已被现有 `mock-server` 占用，故指定使用 `8091`）
- **本地 MySQL**: Docker 容器 `sub2api-goldendb` 运行于 `127.0.0.1:3306`，数据库 `opencode_analytics`
- **LDAP 认证源**:
  - 地址: `ldap://8.160.163.69:389`（运行在 ECS 宿主机）
  - Bind DN: `cn=baixin_coder,ou=中信百信银行,dc=oa,dc=bx`
  - Bind Password: `Baixin@Coder2026`
  - 用户查询过滤规则: `(&(objectCategory=person)(objectClass=user)(|(sAMAccountName={username})(cn={username})(userPrincipalName={username})(mail={email})))`

---

## 二、 本地交叉编译与发布包制作

在本地（开发机）执行交叉编译，生成 Linux amd64 静态 ELF 二进制文件：

```bash
cd code-usage-service-go

# 1. 静态交叉编译 Linux x86_64
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o dist/code-usage-service-go ./cmd/server

# 2. 检查编译产物
file dist/code-usage-service-go
# 输出应为: ELF 64-bit LSB executable, x86-64, statically linked, not stripped

# 3. 制作发布压缩包（包含可执行程序、配置文件、建表脚本与启动脚本）
tar -czvf /tmp/code-usage-deploy.tar.gz -C dist code-usage-service-go -C .. config.json -C ../sql schema.sql -C .. start.sh
```

---

## 三、 远程 ECS 部署流程 (使用 workbench)

> **workbench 使用注意点**：
> `workbench exec` 如果不加 `< /dev/null`，远程会一直保持标准输入打开，导致指令在 30 秒超时后才返回。**所有 `workbench exec` 命令末尾建议加上 `< /dev/null`**。

### 1. 上传发布包到 ECS

```bash
workbench upload /tmp/code-usage-deploy.tar.gz /tmp/ -i i-0jle27a6ly22jmi67ybd
```

### 2. 解压并安装到 /opt/code-usage-service-go

```bash
workbench exec -i i-0jle27a6ly22jmi67ybd -c "
mkdir -p /opt/code-usage-service-go /var/log/iba/code-usage-service
tar -xzf /tmp/code-usage-deploy.tar.gz -C /opt/code-usage-service-go/
chmod +x /opt/code-usage-service-go/code-usage-service-go /opt/code-usage-service-go/start.sh
" < /dev/null
```

### 3. 配置网络回环路由 (关键排障避坑)

`8.160.163.69` 是该 ECS 绑定的公网 EIP。当 ECS 机器内部程序连接自身的公网 IP 时，如果没有配置发夹回环（hairpin NAT），流量会被直接丢弃或拒绝连接。

为了让服务在连接 `ldap://8.160.163.69:389` 时以毫秒级时延本地访问，需将该 IP 路由绑定到本机的 `lo` 接口：

```bash
workbench exec -i i-0jle27a6ly22jmi67ybd -c "ip addr add 8.160.163.69/32 dev lo 2>/dev/null || true" < /dev/null
```

### 4. 注册并启动 systemd 系统服务

创建 systemd unit 文件 `/etc/systemd/system/code-usage-service.service`：

```ini
[Unit]
Description=OpenCode Code Usage Service (Go)
After=network.target docker.service

[Service]
Type=simple
User=root
WorkingDirectory=/opt/code-usage-service-go
ExecStartPre=/usr/bin/bash -c "ip addr add 8.160.163.69/32 dev lo 2>/dev/null || true; mkdir -p /var/log/iba/code-usage-service"
ExecStart=/opt/code-usage-service-go/code-usage-service-go --config /opt/code-usage-service-go/config.json
Restart=always
RestartSec=3
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
```

通过 workbench 下发配置并启动服务：

```bash
workbench exec -i i-0jle27a6ly22jmi67ybd -c "
cat << 'EOF' > /etc/systemd/system/code-usage-service.service
[Unit]
Description=OpenCode Code Usage Service (Go)
After=network.target docker.service

[Service]
Type=simple
User=root
WorkingDirectory=/opt/code-usage-service-go
ExecStartPre=/usr/bin/bash -c \"ip addr add 8.160.163.69/32 dev lo 2>/dev/null || true; mkdir -p /var/log/iba/code-usage-service\"
ExecStart=/opt/code-usage-service-go/code-usage-service-go --config /opt/code-usage-service-go/config.json
Restart=always
RestartSec=3
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable code-usage-service
systemctl restart code-usage-service
" < /dev/null
```

---

## 四、 接口功能验证

通过 `workbench exec` 调用本地接口验证全部链路正常：

### 1. 服务健康检查

```bash
workbench exec -i i-0jle27a6ly22jmi67ybd -c "curl -s http://127.0.0.1:8091/health" < /dev/null
```
**期望返回**:
```json
{"ok":true}
```

### 2. LDAP 登录鉴权测试

```bash
workbench exec -i i-0jle27a6ly22jmi67ybd -c "
curl -s -X POST http://127.0.0.1:8091/api/opencode/auth/ldap-login \
  -H 'Content-Type: application/json' \
  -d '{\"username\":\"baixin_coder\",\"password\":\"Baixin@Coder2026\"}'
" < /dev/null
```
**期望返回**:
```json
{
  "authenticated": true,
  "username": "baixin_coder",
  "email": "baixin_coder@oa.bx",
  "displayName": "Baixin Coder"
}
```

### 3. 代码用量事件上报测试

```bash
workbench exec -i i-0jle27a6ly22jmi67ybd -c "
curl -s -X POST http://127.0.0.1:8091/api/opencode/code-usage/events \
  -H 'Content-Type: application/json' \
  -d '{
    \"event_id\": \"evt_001\",
    \"event_type\": \"turn\",
    \"username\": \"baixin_coder\",
    \"auth_type\": \"ldap\",
    \"session_id\": \"sess_001\",
    \"message_id\": \"msg_001\",
    \"created_at\": 1762414700000,
    \"files\": 1,
    \"additions\": 15,
    \"deletions\": 2,
    \"generated_lines\": 15
  }'
" < /dev/null
```
**期望返回**:
```json
{"inserted":true,"ok":true}
```

### 4. 代码用量聚合查询测试

```bash
workbench exec -i i-0jle27a6ly22jmi67ybd -c "curl -s 'http://127.0.0.1:8091/api/opencode/code-usage/summary?from=2026-11-01T00:00:00Z&to=2026-11-07T00:00:00Z'" < /dev/null
```
**期望返回**:
```json
{
  "data": [
    {
      "username": "baixin_coder",
      "eventType": "turn",
      "events": 1,
      "files": 1,
      "additions": 15,
      "deletions": 2,
      "generatedLines": 15
    }
  ]
}
```

---

## 五、 日常运维与排障命令

```bash
# 1. 检查服务运行状态
workbench exec -i i-0jle27a6ly22jmi67ybd -c "systemctl status code-usage-service --no-pager" < /dev/null

# 2. 重启服务
workbench exec -i i-0jle27a6ly22jmi67ybd -c "systemctl restart code-usage-service" < /dev/null

# 3. 停止服务
workbench exec -i i-0jle27a6ly22jmi67ybd -c "systemctl stop code-usage-service" < /dev/null

# 4. 查看最近系统日志
workbench exec -i i-0jle27a6ly22jmi67ybd -c "journalctl -u code-usage-service -n 50 --no-pager" < /dev/null

# 5. 查看应用文件日志
workbench exec -i i-0jle27a6ly22jmi67ybd -c "tail -n 50 /var/log/iba/code-usage-service/info.log" < /dev/null
```

---

## 六、 附录: OpenCode 单二进制打包与验证命令

在 OpenCode v2 仓库目录中构建单个自包含可执行程序：

```bash
cd packages/cli

# 单二进制打包（自动内嵌 packages/app Web 前端）
bun run script/build.ts --single --skip-install

# 验证版本与启动
./dist/cli-darwin-x64/bin/opencode --version
./dist/cli-darwin-x64/bin/opencode --help
```

---

## 七、 ECS Nginx 统一网关配置 (供客户端与桌面端公网访问)

由于阿里云 ECS 安全组开放了标准 HTTP 端口 `80`，为了避免外部客户端因 `8091/8092` 端口未在安全组放行而无法连接的问题，在 ECS Nginx 上配置了统一反向代理，将后台各服务汇聚至 `http://8.160.163.69`：

- **配置文件**: `/etc/nginx/conf.d/opencode-services.conf`

```nginx
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;

    # 1. 代码用量上报与 LDAP 登录鉴权 (指向 code-usage-service-go: 8091)
    location /api/opencode/ {
        proxy_pass http://127.0.0.1:8091;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 60s;
    }

    # 2. 模型平台路由与密钥获取 (指向 mock-server: 8092)
    location /api/v1/integrations/ {
        proxy_pass http://127.0.0.1:8092;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 120s;
    }

    # 3. 模型平台流式对话补全 (指向 mock-server: 8092)
    location /v1/chat/completions {
        proxy_pass http://127.0.0.1:8092;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_buffering off;
        proxy_read_timeout 300s;
    }

    # 探活接口
    location /opencode-health {
        proxy_pass http://127.0.0.1:8091/health;
    }
}
```

重新加载 Nginx 配置命令：
```bash
nginx -t && nginx -s reload
```

---

## 八、 Desktop 桌面端打包与产物

在 `packages/desktop` 目录下执行多架构桌面打包：

```bash
cd packages/desktop

# 打包 macOS x64 (生成 DMG 与 ZIP 安装包，内置内嵌 CLI 与按平台隔离的 OCR 引擎)
bun run script/package-mac-x64.ts
```

### 打包输出产物：
- `dist/opencode-desktop-mac-x64.dmg` (约 290MB，内核降级为 Electron 39.8.10，向下兼容 macOS 12+ Monterey)
- `dist/opencode-desktop-mac-x64.zip` (约 280MB)
- `dist/mac/OpenCode Dev.app` (未打包应用目录，供本地直接运行调试，`LSMinimumSystemVersion` 为 12.0)


