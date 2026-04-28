import { createServer, IncomingMessage, ServerResponse } from "node:http"
import { URL } from "node:url"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js"
import { createMcpServer } from "./server/mcp"

export function createServerFromMcp(mcpServer: McpServer) {
  const transports = new Map<string, StreamableHTTPServerTransport>()

  function sendJson(res: ServerResponse, status: number, data: unknown) {
    res.writeHead(status, { "Content-Type": "application/json" })
    res.end(JSON.stringify(data))
  }

  async function handleMcp(req: IncomingMessage, res: ServerResponse, body?: unknown) {
    const sessionId = req.headers["mcp-session-id"] as string | undefined

    // GET request - SSE streaming for existing session
    if (req.method === "GET" && sessionId && transports.has(sessionId)) {
      const transport = transports.get(sessionId)!
      return transport.handleRequest(req, res)
    }

    // DELETE request - terminate session
    if (req.method === "DELETE" && sessionId && transports.has(sessionId)) {
      const transport = transports.get(sessionId)!
      transports.delete(sessionId)
      await transport.close()
      return sendJson(res, 200, {})
    }

    // POST request
    if (req.method === "POST") {
      if (sessionId && transports.has(sessionId)) {
        const transport = transports.get(sessionId)!
        return transport.handleRequest(req, res, body as object)
      }

      // New session - must be initialize
      const parsedBody = (body || {}) as object
      if (isInitializeRequest(parsedBody)) {
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => crypto.randomUUID(),
          onsessioninitialized: (sid) => {
            transports.set(sid, transport)
          },
        })

        transport.onclose = () => {
          if (transport.sessionId) transports.delete(transport.sessionId)
        }

        await mcpServer.connect(transport)
        return transport.handleRequest(req, res, parsedBody)
      }

      return sendJson(res, 400, { error: "Bad Request: First request must be initialize" })
    }

    return sendJson(res, 405, { error: "Method not allowed" })
  }

  async function handleRequest(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`)

    if (url.pathname === "/health") {
      return sendJson(res, 200, { status: "ok" })
    }

    if (url.pathname === "/mcp") {
      try {
        let body: unknown
        if (req.method === "POST" || req.method === "DELETE") {
          const chunks: Buffer[] = []
          for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
          const raw = Buffer.concat(chunks)
          if (raw.length > 0) {
            body = JSON.parse(raw.toString("utf-8"))
          }
        }
        await handleMcp(req, res, body)
      } catch (error) {
        console.error("MCP request error:", error)
        if (!res.headersSent) {
          sendJson(res, 500, { error: "Internal server error" })
        }
      }
    } else {
      sendJson(res, 404, { error: "Not found" })
    }
  }

  return createServer(handleRequest)
}
