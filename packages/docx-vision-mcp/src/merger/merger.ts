import type { DocElement, ImageDescription, ProcessResult } from "../docx/types"

const PLACEHOLDER_PREFIX = "[图片"
const PLACEHOLDER_SUFFIX = "]"

/**
 * 将文档元素和图片描述合并为完整的 markdown。
 * 图片位置被替换为视觉模型的描述。
 */
export function merge(elements: readonly DocElement[], descriptions: readonly ImageDescription[]): ProcessResult {
  const descMap = new Map(descriptions.map((d) => [d.rId, d]))
  const errors: string[] = []
  const parts: string[] = []
  let imageCounter = 0

  for (const element of elements) {
    if (element._tag === "text") {
      parts.push(element.content)
      continue
    }

    imageCounter++
    const desc = descMap.get(element.rId)
    if (!desc) {
      parts.push(`${PLACEHOLDER_PREFIX} ${imageCounter}: 未识别${PLACEHOLDER_SUFFIX}`)
      errors.push(`[图片 ${element.filename} 缺少描述]`)
      continue
    }

    if (desc.description.startsWith("[图片") && desc.description.includes("识别失败")) {
      errors.push(desc.description)
      parts.push(`${PLACEHOLDER_PREFIX} ${imageCounter}: 识别失败${PLACEHOLDER_SUFFIX}`)
      parts.push(`> ${desc.description}`)
      continue
    }

    parts.push(`${PLACEHOLDER_PREFIX} ${imageCounter}: ${element.filename}${PLACEHOLDER_SUFFIX}`)
    parts.push(desc.description)
    parts.push("")
  }

  return {
    markdown: parts.join("\n"),
    imageCount: imageCounter,
    errors,
  }
}
