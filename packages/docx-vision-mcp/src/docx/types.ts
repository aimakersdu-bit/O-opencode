/**
 * 从 .docx 解析出的单个文档元素
 */
export type DocElement = TextElement | ImageElement

export interface TextElement {
  readonly _tag: "text"
  readonly content: string
}

export interface ImageElement {
  readonly _tag: "image"
  readonly rId: string
  readonly filename: string
  readonly buffer: Buffer
  readonly mimeType: string
}

/**
 * 文档解析结果
 */
export interface ParsedDocx {
  readonly elements: readonly DocElement[]
}

/**
 * 图片的视觉描述结果
 */
export interface ImageDescription {
  readonly rId: string
  readonly filename: string
  readonly description: string
}

/**
 * process_docx 工具的最终输出
 */
export interface ProcessResult {
  readonly markdown: string
  readonly imageCount: number
  readonly errors: readonly string[]
}
