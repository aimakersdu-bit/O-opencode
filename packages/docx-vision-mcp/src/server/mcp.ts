import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import * as fs from "fs"
import * as path from "path"
import { parseDocx, parseDocxFromBase64 } from "../docx/parser"
import { describeImages } from "../vision/client"
import { merge } from "../merger/merger"

export function createMcpServer() {
  const server = new McpServer({
    name: "docx-vision-mcp",
    version: "0.1.0",
  })

  server.tool(
    "process_docx",
    "读取 .docx 文件，提取图片，调用视觉模型转为 markdown 描述。适用于包含流程图、表格截图的 Word 需求文档。",
    {
      filePath: z.string().describe("绝对路径到 .docx 文件"),
    },
    async ({ filePath }) => {
      try {
        const resolvedPath = path.resolve(filePath)
        if (!fs.existsSync(resolvedPath)) {
          return {
            content: [{ type: "text", text: `文件不存在: ${resolvedPath}` }],
            isError: true,
          }
        }

        const parsed = parseDocx(resolvedPath)
        const images = parsed.elements.filter((e) => e._tag === "image")

        if (images.length === 0) {
          // 没有图片，直接返回文本元素
          const text = parsed.elements
            .filter((e) => e._tag === "text")
            .map((e) => e.content)
            .join("\n")
          return { content: [{ type: "text", text }] }
        }

        const descriptions = await describeImages(images, (idx, total, desc) => {
          // 可选：输出进度
          console.error(`[${idx + 1}/${total}] 已处理: ${desc.filename}`)
        })

        const result = merge(parsed.elements, descriptions)
        return {
          content: [{ type: "text", text: result.markdown }],
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        return {
          content: [{ type: "text", text: `处理失败: ${msg}` }],
          isError: true,
        }
      }
    },
  )

  server.tool(
    "process_docx_from_base64",
    "接收 base64 编码的 .docx 内容，提取图片并调用视觉模型转为 markdown。",
    {
      base64Content: z.string().describe("base64 编码的 .docx 文件内容"),
    },
    async ({ base64Content }) => {
      try {
        const parsed = parseDocxFromBase64(base64Content)
        const images = parsed.elements.filter((e) => e._tag === "image")

        if (images.length === 0) {
          const text = parsed.elements
            .filter((e) => e._tag === "text")
            .map((e) => e.content)
            .join("\n")
          return { content: [{ type: "text", text }] }
        }

        const descriptions = await describeImages(images)
        const result = merge(parsed.elements, descriptions)
        return { content: [{ type: "text", text: result.markdown }] }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        return {
          content: [{ type: "text", text: `处理失败: ${msg}` }],
          isError: true,
        }
      }
    },
  )

  return server
}
