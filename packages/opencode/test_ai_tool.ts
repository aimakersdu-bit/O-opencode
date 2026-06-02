import { Schema } from "effect"

try {
  Schema.toJsonSchemaDocument(undefined as any)
} catch (e: any) {
  console.log("toJsonSchemaDocument(undefined) error name:", e.name)
  console.log("toJsonSchemaDocument(undefined) error message:", e.message)
  console.log("toJsonSchemaDocument(undefined) error stack:", e.stack)
}
