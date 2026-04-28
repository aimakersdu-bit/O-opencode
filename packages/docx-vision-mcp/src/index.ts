import { createMcpServer } from "./server/mcp"
import { createServerFromMcp } from "./server/app"

const PORT = parseInt(process.env.PORT ?? "3000", 10)
const DASHSCOPE_API_KEY = process.env.DASHSCOPE_API_KEY

if (!DASHSCOPE_API_KEY) {
  console.error("Error: DASHSCOPE_API_KEY environment variable is required")
  process.exit(1)
}

const mcpServer = createMcpServer()
const server = createServerFromMcp(mcpServer)

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`)
  console.log(`MCP endpoint: http://localhost:${PORT}/mcp`)
})
