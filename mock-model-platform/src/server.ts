const port = Number(process.env.PORT ?? 8092)
const accessToken = process.env.EXTERNAL_ACCESS_TOKEN ?? "iy8MCojtQzVKSc6vAhwdU0lOL3TE4DbN"
const ldapUsername = process.env.MOCK_LDAP_USERNAME ?? "zhangcheng"
const ldapPassword = process.env.MOCK_LDAP_PASSWORD ?? "zhangcheng"
const apiKeys = new Map<string, string>()
const routes = (process.env.MOCK_MODEL_ROUTES ?? "coding-fast,coding-pro,coding-balanced")
  .split(",")
  .map((item) => item.trim())
  .filter(Boolean)

function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: {
      "content-type": "application/json",
      ...init?.headers,
    },
  })
}

function unauthorized() {
  return json({ error: { type: "invalid_request_error", message: "invalid token" } }, { status: 401 })
}

function authFailed() {
  return json({ message: "Authentication failed" }, { status: 401 })
}

function bearer(request: Request) {
  const header = request.headers.get("authorization")
  if (!header?.startsWith("Bearer ")) return
  return header.slice("Bearer ".length)
}

async function body(request: Request) {
  return (await request.json().catch(() => undefined)) as Record<string, unknown> | undefined
}

function mockContent(model: string) {
  return `这是来自 mock 模型平台的长文本响应，当前路由模型是 ${model}。这段内容用于验证 opencode 桌面端在调用模型平台 Chat Completions 接口时，是否能够正确处理较长回答、流式增量返回、模型名称透传以及 API Key 鉴权。为了让测试更接近真实编码场景，响应会包含多段连续说明：首先，客户端应该先通过模型路由接口获取 coding-fast、coding-pro 等 route_alias；其次，登录用户会通过 getOrCreate 接口换取一个 sk-mock 开头的 API Key；最后，真正问答时请求会发往 /v1/chat/completions，并在 Authorization Bearer 或 x-api-key 中携带这个 API Key。若这里能正常显示，说明模型列表、密钥获取、模型调用和流式解析四条链路基本连通。接下来这段文字只是为了拉长响应长度：在真实业务中，模型可能会返回代码解释、设计方案、风险提示、测试建议和后续操作步骤；客户端需要稳定展示这些增量内容，不能因为文本较长、分片较多或网络稍慢就卡住。mock 服务不会调用真实模型，也不会产生费用，它只模拟公司模型平台的协议形态，方便本地反复验证桌面端集成。`
}

function chunks(input: string) {
  const result: string[] = []
  for (let index = 0; index < input.length; index += 24) result.push(input.slice(index, index + 24))
  return result
}

function logChatAuth(token: string | undefined, source: string) {
  console.log(
    `mock chat auth source=${source} hasApiKey=${Boolean(token)} prefix=${token ? token.slice(0, 12) : ""}`,
  )
}

function mask(value: string) {
  if (value.length <= 2) return "*".repeat(value.length)
  return `${value.slice(0, 2)}***${value.slice(-2)}`
}

function sse(model: string) {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      async start(controller) {
        for (const content of chunks(mockContent(model))) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                id: "chatcmpl_mock",
                object: "chat.completion.chunk",
                choices: [{ index: 0, delta: { content }, finish_reason: null }],
              })}\n\n`,
            ),
          )
          await new Promise((resolve) => setTimeout(resolve, 25))
        }
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({
              id: "chatcmpl_mock",
              object: "chat.completion.chunk",
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            })}\n\n`,
          ),
        )
        controller.enqueue(encoder.encode("data: [DONE]\n\n"))
        controller.close()
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  )
}

Bun.serve({
  port,
  async fetch(request) {
    const url = new URL(request.url)

    if (url.pathname === "/health") return json({ ok: true })

    if (url.pathname === "/api/opencode/auth/ldap-login" && request.method === "POST") {
      const input = await body(request)
      const username = typeof input?.username === "string" ? input.username.trim() : ""
      const password = typeof input?.password === "string" ? input.password : ""
      console.log(`mock ldap login username=${mask(username)} passwordPresent=${Boolean(password)}`)
      if (username !== ldapUsername || password !== ldapPassword) return authFailed()
      return json({
        authenticated: true,
        username: ldapUsername,
        email: `${ldapUsername}@qa.bx`,
        displayName: ldapUsername,
      })
    }

    if (url.pathname === "/api/v1/integrations/model-routes/list" && request.method === "POST") {
      if (bearer(request) !== accessToken) return unauthorized()
      const input = await body(request)
      if (input?.group_name !== "opencode") {
        return json({ code: 404, message: "GROUP_NOT_FOUND" }, { status: 404 })
      }
      console.log(`mock model routes list user=${ldapUsername} group=opencode routes=${routes.join(",")}`)
      return json({
        code: 0,
        message: "success",
        data: {
          group_name: "opencode",
          routes: routes.map((route) => ({ route_alias: route, upstream_models: [route] })),
        },
      })
    }

    if (url.pathname === "/api/v1/integrations/model-routes/list-attributes" && request.method === "POST") {
      if (bearer(request) !== accessToken) return unauthorized()
      const input = await body(request)
      const groupName = typeof input?.group_name === "string" && input.group_name ? input.group_name : "opencode"
      console.log(
        `mock model routes list-attributes user=${ldapUsername} group=${groupName} routes=${routes.join(",")}`,
      )
      return json({
        code: 0,
        message: "success",
        data: {
          group_name: groupName,
          routes: routes.map((route, idx) => {
            let attributes: Record<string, { description: string; value: unknown }> = {}
            if (idx === 0) {
              attributes = {
                context_window: { description: "上下文窗口", value: 200000 },
                supports_vision: { description: "是否支持视觉输入", value: true },
              }
            } else if (idx === 1) {
              attributes = {
                context_window: { description: "上下文窗口", value: 128000 },
                supports_vision: { description: "是否支持视觉输入", value: false },
              }
            }
            return {
              route_alias: route,
              upstream_models: [
                {
                  model: `${route}-primary`,
                  attributes,
                },
                {
                  model: `${route}-secondary`,
                  attributes: {},
                },
              ],
            }
          }),
        },
      })
    }

    if (url.pathname === "/api/v1/integrations/api-keys/getOrCreate" && request.method === "POST") {
      if (bearer(request) !== accessToken) return unauthorized()
      const input = await body(request)
      const user = typeof input?.user === "string" && input.user ? input.user : ldapUsername
      const group = typeof input?.group_name === "string" && input.group_name ? input.group_name : "opencode"
      const platform = typeof input?.platform === "string" && input.platform ? input.platform : "opencode"
      const key = `${user}:${platform}:${group}`
      const existing = apiKeys.get(key)
      const apiKey = existing ?? `sk-mock-${Buffer.from(key).toString("base64url")}`
      apiKeys.set(key, apiKey)
      console.log(`mock api key getOrCreate user=${user} platform=${platform} group=${group} created=${!existing}`)
      return json({
        code: 0,
        message: "success",
        data: {
          api_key: apiKey,
          user_id: 1,
          user,
          username: user,
          platform,
          user_created: false,
          key_created: false,
          group_id: 1,
          group_name: group,
        },
      })
    }

    if (url.pathname === "/v1/chat/completions" && request.method === "POST") {
      const authToken = bearer(request)
      const apiKeyToken = request.headers.get("x-api-key") ?? undefined
      const token = authToken ?? apiKeyToken
      logChatAuth(token, authToken ? "authorization" : apiKeyToken ? "x-api-key" : "missing")
      if (!token?.startsWith("sk-mock-")) return unauthorized()
      const input = await body(request)
      const model = typeof input?.model === "string" && input.model ? input.model : "coding-fast"
      console.log(`mock chat completions user=${ldapUsername} model=${model} stream=${input?.stream === true}`)
      if (input?.stream === true) return sse(model)
      const content = mockContent(model)
      return json({
        id: "chatcmpl_mock",
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [
          {
            index: 0,
            message: { role: "assistant", content },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 32, completion_tokens: Math.ceil(content.length / 2), total_tokens: 32 + Math.ceil(content.length / 2) },
      })
    }

    return json({ error: { type: "not_found", message: "not found" } }, { status: 404 })
  },
})

console.log(`mock model platform listening on http://127.0.0.1:${port}`)
