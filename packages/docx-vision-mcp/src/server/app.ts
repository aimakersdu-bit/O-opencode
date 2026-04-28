import { Hono } from "hono"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js"
import { createMcpServer } from "./mcp"

export function createApp(mcpServer: McpServer) {
  const app = new Hono()

  const transports = new Map<string, StreamableHTTPServerTransport>()

  app.post("/mcp", async (c) => {
    let sessionId = c.req.header("mcp-session-id")

    if (sessionId && transports.has(sessionId)) {
      const transport = transports.get(sessionId)!
      return transport.handleRequest(c.req, c.res.raw, await c.req.json())
    }

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
      onsessioninitialized: (sid) => {
        transports.set(sid, transport)
      },
    })

    transport.onclose = () => {
      if (transport.sessionId) transports.delete(transport.sessionId)
    }

    const body = await c.req.json().catch(() => undefined)
    if (body && isInitializeRequest(body)) {
      await mcpServer.connect(transport)
      return transport.handleRequest(c.req, c.res.raw, body)
    }

    return c.json({ error: "Bad Request: Invalid initialize request" }, 400)
  })

  app.get("/mcp", async (c) => {
    const sessionId = c.req.header("mcp-session-id")
    if (sessionId && transports.has(sessionId)) {
      const transport = transports.get(sessionId)!
      return transport.handleRequest(c.req, c.res.raw)
    }
    return c.json({ error: "Bad Request: No session initialized" }, 400)
  })

  app.delete("/mcp", async (c) => {
    const sessionId = c.req.header("mcp-session-id")
    if (sessionId && transports.has(sessionId)) {
      const transport = transports.get(sessionId)!
      await transport.handleRequest(c.req, c.res.raw)
      transports.delete(sessionId)
    }
    return c.json({ error: "Bad Request: No session initialized" }, 400)
  })

  app.get("/health", (c) => c.json({ status: "ok" }))

  return app
}
