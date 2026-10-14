import AdmZip from "adm-zip"
import { XMLParser } from "fast-xml-parser"
import type { DocElement, ParsedDocx, ImageElement } from "./types"

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
})

/**
 * 从 .docx 文件路径解析文档结构和图片
 */
export function parseDocx(filePath: string): ParsedDocx {
  const zip = new AdmZip(filePath)
  return parseZipToElements(zip)
}

/**
 * 从 base64 编码的 .docx 内容解析
 */
export function parseDocxFromBase64(base64: string): ParsedDocx {
  const buffer = Buffer.from(base64, "base64")
  const zip = new AdmZip(buffer)
  return parseZipToElements(zip)
}

function parseZipToElements(zip: AdmZip): ParsedDocx {
  const relXml = zip.getEntry("word/_rels/document.xml.rels")
  if (!relXml) return { elements: [] }

  const relDoc = parser.parse(relXml.getData().toString("utf-8"))
  const relationships = relDoc.Relationships?.Relationship ?? []
  const relArray = Array.isArray(relationships) ? relationships : [relationships]

  const idToFilename = new Map<string, string>()
  for (const rel of relArray) {
    const target = rel["@_Target"] ?? ""
    const normalized = target.replace(/^\.\.\//, "")
    if (normalized.startsWith("media/")) {
      const filename = normalized.replace("media/", "")
      idToFilename.set(rel["@_Id"], filename)
    }
  }

  const docXml = zip.getEntry("word/document.xml")
  if (!docXml) return { elements: [] }

  const xmlDoc = parser.parse(docXml.getData().toString("utf-8"))
  const body = xmlDoc["w:document"]?.["w:body"]
  if (!body) return { elements: [] }

  const elements: DocElement[] = []
  extractElements(body, elements, idToFilename, zip)

  return { elements: elements }
}

/**
 * 递归提取文档元素。
 * Word XML 结构是嵌套的：body → p（段落）→ r（run）→ t（文本）或 drawing（图片）
 */
function extractElements(
  node: unknown,
  elements: DocElement[],
  idToFilename: Map<string, string>,
  zip: AdmZip,
) {
  if (node == null || typeof node !== "object") return

  if (Array.isArray(node)) {
    for (const item of node) extractElements(item, elements, idToFilename, zip)
    return
  }

  const obj = node as Record<string, unknown>

  if ("w:t" in obj) {
    const text = obj["w:t"]
    if (typeof text === "string" && text.trim().length > 0) {
      const last = elements.at(-1)
      if (last && last._tag === "text") {
        elements[elements.length - 1] = { _tag: "text", content: last.content + text }
      } else {
        elements.push({ _tag: "text", content: text })
      }
    }
  }

  if ("w:drawing" in obj) {
    const drawingEntries = Array.isArray(obj["w:drawing"]) ? obj["w:drawing"] : [obj["w:drawing"]]
    for (const drawing of drawingEntries) {
      if (typeof drawing !== "object" || drawing == null) continue
      const blip = findBlip(drawing as Record<string, unknown>)
      if (blip) {
        const rId = blip["@_r:embed"] ?? blip["@_r:link"]
        if (typeof rId === "string" && rId) {
          const image = createImageElement(rId, idToFilename, zip)
          if (image) elements.push(image)
        }
      }
    }
  }

  for (const value of Object.values(obj)) {
    if (typeof value === "object" && value != null) {
      extractElements(value, elements, idToFilename, zip)
    }
  }
}

/**
 * 在 drawing 节点中查找 blip（图片引用）
 */
function findBlip(node: Record<string, unknown>): Record<string, unknown> | null {
  if ("a:blip" in node) {
    const blip = node["a:blip"]
    if (Array.isArray(blip)) return blip[0] as Record<string, unknown>
    return blip as Record<string, unknown>
  }
  for (const value of Object.values(node)) {
    if (typeof value === "object" && value != null) {
      const found = findBlip(value as Record<string, unknown>)
      if (found) return found
    }
  }
  return null
}

/**
 * 根据 rId 创建图片元素
 */
function createImageElement(
  rId: string,
  idToFilename: Map<string, string>,
  zip: AdmZip,
): ImageElement | null {
  const filename = idToFilename.get(rId)
  if (!filename) return null

  const entry = zip.getEntry(`word/media/${filename}`)
  if (!entry) return null

  const buffer = entry.getData()
  const mimeType = detectMimeType(buffer, filename)

  return { _tag: "image", rId, filename, buffer, mimeType }
}

/**
 * 通过 magic bytes + 扩展名检测 MIME 类型
 */
function detectMimeType(buffer: Buffer, filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? ""

  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47)
    return "image/png"
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return "image/jpeg"
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) return "image/gif"
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) return "image/bmp"

  return {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    bmp: "image/bmp",
    webp: "image/webp",
    svg: "image/svg+xml",
    tiff: "image/tiff",
    tif: "image/tiff",
  }[ext] ?? "application/octet-stream"
}
