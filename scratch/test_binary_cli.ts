import { $ } from "bun"
import path from "path"

const binaryPath = path.resolve(import.meta.dirname, "../packages/opencode/dist/opencode-darwin-x64/bin/opencode")

console.log(`=== Starting Compiled Binary Validation ===`)
console.log(`Binary Path: ${binaryPath}\n`)

let failures = 0

// 1. Verify --version
console.log(`[Test 1] Executing --version...`)
let detectedVersion = ""
try {
  const versionOutput = (await $`${binaryPath} --version`.text()).trim()
  console.log(`Output: ${versionOutput}`)
  if (versionOutput && (versionOutput.startsWith("v") || versionOutput.startsWith("0."))) {
    detectedVersion = versionOutput
    console.log(`✅ Version Verification: Passed`)
  } else {
    console.error(`❌ Version Verification Failed: got '${versionOutput}'`)
    failures++
  }
} catch (e) {
  console.error(`❌ --version Command Failed to run:`, e)
  failures++
}
console.log(`----------------------------------------`)

// 2. Verify debug paths
console.log(`[Test 2] Executing debug paths...`)
try {
  const pathsOutput = (await $`${binaryPath} debug paths`.text()).trim()
  console.log(`Output:\n${pathsOutput}`)
  if (pathsOutput.includes("config") && pathsOutput.includes("data") && pathsOutput.includes("log")) {
    console.log(`✅ Paths Verification: Passed`)
  } else {
    console.error(`❌ Paths Verification Failed`)
    failures++
  }
} catch (e) {
  console.error(`❌ debug paths Command Failed to run:`, e)
  failures++
}
console.log(`----------------------------------------`)

// 3. Verify debug info and plugins
console.log(`[Test 3] Executing debug info...`)
try {
  const infoOutput = (await $`${binaryPath} debug info`.text()).trim()
  console.log(`Output:\n${infoOutput}`)
  if (infoOutput.includes(detectedVersion) && infoOutput.includes("claw.ts")) {
    console.log(`✅ Debug Info and Plugin Verification: Passed (ClawPlugin is successfully loaded!)`)
  } else {
    console.error(`❌ Debug Info Verification Failed (Version mismatch or claw.ts not loaded)`)
    failures++
  }
} catch (e) {
  console.error(`❌ debug info Command Failed to run:`, e)
  failures++
}
console.log(`----------------------------------------`)

// 4. Verify session list
console.log(`[Test 4] Executing session list...`)
try {
  const sessionOutput = (await $`${binaryPath} session list`.text()).trim()
  console.log(`Output:\n${sessionOutput}`)
  if (sessionOutput.includes("Session ID") || sessionOutput.includes("ses_")) {
    console.log(`✅ Session Retrieval Verification: Passed`)
  } else {
    console.error(`❌ Session Retrieval Verification Failed`)
    failures++
  }
} catch (e) {
  console.error(`❌ session list Command Failed to run:`, e)
  failures++
}
console.log(`----------------------------------------`)

// 5. Verify mcp list liveness
console.log(`[Test 5] Executing mcp list...`)
try {
  const mcpOutput = (await $`${binaryPath} mcp list`.text()).trim()
  console.log(`Output:\n${mcpOutput}`)
  if (mcpOutput.includes("MCP Servers") && mcpOutput.includes("docx-vision") && mcpOutput.includes("docling-mcp")) {
    console.log(`✅ MCP Heartbeat and Liveness Verification: Passed`)
  } else {
    console.error(`❌ MCP Verification Failed`)
    failures++
  }
} catch (e) {
  console.error(`❌ mcp list Command Failed to run:`, e)
  failures++
}
console.log(`----------------------------------------`)

// 6. Verify startup serve under private intranet environment configuration
console.log(`[Test 6] Executing serve under private intranet env...`)
try {
  const proc = Bun.spawn([binaryPath, "serve", "--port", "0"], {
    env: {
      ...process.env,
      OPENCODE_DISABLE_MODEL_FETCH: "true",
      OPENCODE_DISABLE_LSP_DOWNLOAD: "true",
      OPENCODE_DISABLE_AUTOUPDATE: "true",
      OPENCODE_DISABLE_WEB_TOOLS: "true", // Crucial: triggers the Claw Plugin JSON Schema override crash bug!
      OPENCODE_TOKEN_SERVICE_URL: "http://10.88.0.237:5000/user/validate",
      OPENCODE_PUBLIC_KEY: "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCVSaVkCjKRLNS0INTaDk68HJh01h/vbc1YwcWPiYvjxW1cdW7GQ1Obuwddg/5zGFA/M8skLyxsnX0UAshlQTvknpYv7EQIDAQAB",
      OPENCODE_TARGET_URL_PREFIX: "http://10.88.0.237:5000",
      // Resiliency to user typo/wrap in their terminal command
      OPENCODE_DISABLEKEN_SERVICE_URL: "http://10.88.0.237:5000/user/validate",
      TOKEN_PUBLIC_KEY: "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCVSaVkCjKRLNS0INTaDk68HJh01h/vbc1YwcWPiYvjxW1cdW7GQ1Obuwddg/5zGFA/M8skLyxsnX0UAshlQTvknpYv7EQIDAQAB",
      TARGET_URL_PREFIX: "http://10.88.0.237:5000",
    },
    stdout: "pipe",
    stderr: "pipe",
  })

  // Watch stdout for "listening on http://"
  const reader = proc.stdout.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let started = false
  let url = ""

  // Set a timeout of 15 seconds
  const timeout = setTimeout(() => {
    if (!started) {
      console.error("❌ Serve did not start within 15 seconds")
      failures++
      proc.kill()
    }
  }, 15000)

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const match = buffer.match(/listening on (http:\/\/([^\s:]+):(\d+))/)
    if (match) {
      url = match[1]
      started = true
      console.log(`Serve successfully started on ${url}`)
      break
    }
  }

  clearTimeout(timeout)

  if (started) {
    // Ping the health check endpoint
    const res = await fetch(`${url}/global/health`)
    const body = await res.json()
    if (res.status === 200 && body) {
      console.log(`✅ Private Env Serve Verification: Passed`)
    } else {
      console.error(`❌ Health check failed: status ${res.status}`)
      failures++
    }
    proc.kill()
    await proc.exited
  } else {
    // Print stderr logs if startup failed
    const stderrReader = proc.stderr.getReader()
    let stderrText = ""
    while (true) {
      const { value, done } = await stderrReader.read()
      if (done) break
      stderrText += decoder.decode(value)
    }
    console.error(`❌ Serve startup failed. Stderr:\n${stderrText}`)
    failures++
    proc.kill()
  }
} catch (e) {
  console.error(`❌ Serve Command Failed to run:`, e)
  failures++
}
console.log(`----------------------------------------`)

console.log(`\n=== Compiled Binary Validation Completed ===`)
if (failures === 0) {
  console.log(`🎉 ALL BINARY INTEGRATION TESTS PASSED SUCCESSFULLY! 🎉`)
  process.exit(0)
} else {
  console.error(`❌ ${failures} TEST(S) FAILED.`)
  process.exit(1)
}

