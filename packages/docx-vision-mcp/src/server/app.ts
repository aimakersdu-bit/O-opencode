import { Hono } from "hono"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { streamableHttp } from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import { createMcpServer } from "./mcp"

export function createApp(mcpServer: McpServer) {
  const app = new Hono()

  app.post(
    "/mcp",
    streamableHttp(() => ({
      endpoint: "/mcp",
      server: mcpServer,
      enableJsonResponse: true,
    })),
  )

  app.get("/health", (c) => c.json({ status: "ok" }))

  return app
}
