import { serve } from "@hono/node-server"
import { createMcpServer } from "./server/mcp"
import { createApp } from "./server/app"

const PORT = parseInt(process.env.PORT ?? "3000", 10)
const DASHSCOPE_API_KEY = process.env.DASHSCOPE_API_KEY

if (!DASHSCOPE_API_KEY) {
  console.error("Error: DASHSCOPE_API_KEY environment variable is required")
  process.exit(1)
}

const mcpServer = createMcpServer()
const app = createApp(mcpServer)

console.log(`Starting docx-vision-mcp server on port ${PORT}`)

serve(
  {
    fetch: app.fetch,
    port: PORT,
  },
  (info) => {
    console.log(`Server running at http://localhost:${info.port}`)
    console.log(`MCP endpoint: http://localhost:${info.port}/mcp`)
  },
)
