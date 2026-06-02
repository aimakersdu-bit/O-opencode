import { dynamicTool, jsonSchema, asSchema } from "ai"
import { z } from "zod"

const t = dynamicTool({
  description: "Test",
  inputSchema: jsonSchema(z.object({ value: z.string() })),
  execute: async (args) => {
    return args
  }
})

console.log("t:", Object.keys(t))
console.log("t.inputSchema:", t.inputSchema)
try {
  const schema = asSchema(t.inputSchema)
  console.log("asSchema keys:", Object.keys(schema))
  console.log("asSchema jsonSchema:", schema.jsonSchema)
} catch (e) {
  console.error("asSchema failed:", e)
}
