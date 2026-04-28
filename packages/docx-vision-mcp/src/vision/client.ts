import { createOpenAICompatible } from "@ai-sdk/openai-compatible"
import { generateText } from "ai"
import type { ImageDescription, ImageElement } from "../docx/types"

const VISION_MODEL = process.env.VISION_MODEL ?? "qwen-vl-max-latest"
const DASHSCOPE_API_KEY = process.env.DASHSCOPE_API_KEY ?? ""
const DASHSCOPE_API_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1"

const DASHSCOPE_PROMPT = `请分析这张图片的内容，并将其转换为 markdown 格式的文本描述：
- 如果是流程图，请转换为步骤列表或决策树
- 如果是表格截图，请转换为 markdown 表格
- 如果是架构图/示意图，请描述各组件及其关系
- 如果是其他内容，请详细描述看到的元素`

const client = createOpenAICompatible({
  name: "dashscope",
  apiKey: DASHSCOPE_API_KEY,
  baseURL: DASHSCOPE_API_URL,
})

export async function describeImage(image: ImageElement): Promise<ImageDescription> {
  const base64Data = image.buffer.toString("base64")
  const dataUrl = `data:${image.mimeType};base64,${base64Data}`

  const { text } = await generateText({
    model: client(VISION_MODEL),
    messages: [
      { role: "system", content: DASHSCOPE_PROMPT },
      {
        role: "user",
        content: [
          { type: "image", image: dataUrl },
        ],
      },
    ],
  })

  return {
    rId: image.rId,
    filename: image.filename,
    description: text,
  }
}

export async function describeImages(
  images: readonly ImageElement[],
  onProgress?: (index: number, total: number, result: ImageDescription) => void,
): Promise<ImageDescription[]> {
  const descriptions: ImageDescription[] = []
  let index = 0

  for (const image of images) {
    try {
      const desc = await describeImage(image)
      descriptions.push(desc)
      onProgress?.(index, images.length, desc)
    } catch (error) {
      const errorMsg = `[图片 ${image.filename} 识别失败: ${error instanceof Error ? error.message : String(error)}]`
      descriptions.push({
        rId: image.rId,
        filename: image.filename,
        description: errorMsg,
      })
    }
    index++
  }

  return descriptions
}
