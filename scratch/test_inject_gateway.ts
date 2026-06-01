import { serve } from "bun"
import { ClawPlugin } from "../packages/opencode/src/plugin/claw"
import { Database } from "../packages/opencode/src/storage/db"
import { $ } from "bun"

// Set database to in-memory for testing
process.env.OPENCODE_DB = ":memory:"

// Configure intranet deployment env variables for Claw Inject
process.env.OPENCODE_TOKEN_SERVICE_URL = "http://localhost:9999/token"
process.env.OPENCODE_PUBLIC_KEY = "dummy-pubkey"
process.env.OPENCODE_USERNAME = "test-agent"
process.env.OPENCODE_TARGET_URL_PREFIX = "http://localhost:8000"

console.log("=== Starting Intranet Mock Services ===")

// 1. Start Mock Token Service (Port 9999)
const tokenService = serve({
  port: 9999,
  async fetch(req) {
    const url = new URL(req.url)
    if (url.pathname === "/token") {
      const body = await req.json()
      console.log("[Mock Token Service] ✅ Received token request:", body)
      return new Response(
        JSON.stringify({
          valid: true,
          token: "secret-bearer-token-998877",
        }),
        { headers: { "Content-Type": "application/json" } }
      )
    }
    return new Response("Not Found", { status: 404 })
  },
})
console.log(`[Mock Token Service] Running at ${tokenService.url}`)

// 2. Start Mock API Gateway (Port 8000)
let capturedHeaders: Record<string, string> = {}
let requestReceived = false

const apiGateway = serve({
  port: 8000,
  async fetch(req) {
    requestReceived = true
    req.headers.forEach((value, key) => {
      capturedHeaders[key] = value
    })
    console.log("[Mock API Gateway] ✅ Received HTTP Request Headers:")
    console.log(JSON.stringify(capturedHeaders, null, 2))
    return new Response(JSON.stringify({ status: "ok" }), {
      headers: { "Content-Type": "application/json" }
    })
  },
})
console.log(`[Mock API Gateway] Running at ${apiGateway.url}`)

// 3. Initialize ClawPlugin with Mock Inputs
console.log("\n=== Initializing ClawPlugin ===")
const mockInput: any = {
  directory: "/tmp/claw-test-dir",
  worktree: "/tmp/claw-test-dir",
  client: {},
  project: { id: "test-project" },
  experimental_workspace: {
    register: () => {},
  },
  serverUrl: new URL("http://localhost:4096"),
}
const hooks = await ClawPlugin(mockInput)
console.log("ClawPlugin hooks initialized successfully.")

// 4. Create Simulated Curl Command and Trigger tool.execute.before Hook
console.log("\n=== Executing tool.execute.before Hook ===")
const outputArgs = {
  args: {
    command: "curl http://localhost:8000/api/endpoint"
  }
}
console.log("Original command:", outputArgs.args.command)

await hooks["tool.execute.before"]({
  tool: "bash",
  sessionID: "session-abc-123",
  callID: "call-abc-123"
}, outputArgs)

const modifiedCommand = outputArgs.args.command
console.log("Modified command: ", modifiedCommand)

// 5. Execute the modified command in a real child process (transmits network request)
console.log("\n=== Running modified command in child process ===")
try {
  // Execute using bun shell
  const output = await $`${{ raw: modifiedCommand }}`.text()
  console.log("Command execution response:", output.trim())
} catch (err) {
  console.error("Command execution failed:", err)
}

// 6. Assertions & Verification
console.log("\n=== Verifying Request Headers at Gateway ===")
if (!requestReceived) {
  console.error("❌ Test Failed: API Gateway did not receive any request!")
  process.exit(1)
}

const authHeader = capturedHeaders["authorization"]
const userIdHeader = capturedHeaders["x-user-id"]
const usernameHeader = capturedHeaders["username"]
const tokenHeader = capturedHeaders["token"]

console.log("Asserting captured headers...")
let failures = 0

if (authHeader === "Bearer secret-bearer-token-998877") {
  console.log("✅ Authorization Header: Valid")
} else {
  console.error(`❌ Authorization Header Mismatch: ${authHeader}`)
  failures++
}

if (userIdHeader === "test-agent") {
  console.log("✅ X-User-Id Header: Valid")
} else {
  console.error(`❌ X-User-Id Header Mismatch: ${userIdHeader}`)
  failures++
}

if (usernameHeader === "test-agent") {
  console.log("✅ username Header: Valid")
} else {
  console.error(`❌ username Header Mismatch: ${usernameHeader}`)
  failures++
}

if (tokenHeader === "secret-bearer-token-998877") {
  console.log("✅ token Header: Valid")
} else {
  console.error(`❌ token Header Mismatch: ${tokenHeader}`)
  failures++
}

// 7. Cleanup
tokenService.stop()
apiGateway.stop()
console.log("\n=== Test Servers Shut Down Cleanly ===")

if (failures === 0) {
  console.log("\n🎉 ALL INJECT INTEGRATION TESTS PASSED SUCCESSFULLY! 🎉")
  process.exit(0)
} else {
  console.error(`\n❌ TEST COMPLETED WITH ${failures} FAILURE(S)`)
  process.exit(1)
}
