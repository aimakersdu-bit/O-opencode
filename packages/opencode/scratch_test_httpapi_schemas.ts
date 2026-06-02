import { RootHttpApi, InstanceHttpApi, OpenCodeHttpApi } from "./src/server/routes/instance/httpapi/api"
import { Schema } from "effect"
import { OpenApi } from "effect/unstable/httpapi"

async function main() {
  console.log("Checking HttpApi schemas...")
  try {
    console.log("Compiling OpenCodeHttpApi to OpenAPI...")
    const openapi = OpenApi.fromApi(OpenCodeHttpApi)
    console.log("Successfully compiled! OpenAPI spec keys:", Object.keys(openapi))
  } catch (err) {
    console.error("FAILED to compile OpenCodeHttpApi to OpenAPI! Error:", err)
    if (err instanceof Error) {
      console.error("Stack:", err.stack)
    }
  }
}

main().catch(console.error)
