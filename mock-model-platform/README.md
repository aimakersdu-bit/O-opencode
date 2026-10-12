# opencode model platform mock

本地模拟模型平台的 3 个接口：

- `POST /api/opencode/auth/ldap-login`
- `POST /api/v1/integrations/model-routes/list`
- `POST /api/v1/integrations/api-keys/getOrCreate`
- `POST /v1/chat/completions`

启动：

```sh
bun run dev
```

默认地址：

```txt
http://127.0.0.1:40192
```

默认 `EXTERNAL_ACCESS_TOKEN`：

```txt
iy8MCojtQzVKSc6vAhwdU0lOL3TE4DbN
```

默认 LDAP 测试账号：

```txt
username: zhangcheng
password: zhangcheng
```

可用模型通过环境变量调整：

```sh
MOCK_MODEL_ROUTES=coding-fast,coding-pro bun run dev
```
