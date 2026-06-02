// Subprocess integration tests for `opencode serve`. Spawns the real CLI in
// headless mode and exercises it over HTTP — this is the only test tier that
// catches bugs spanning argv → server boot → routing → instance loading.
//
// `serve` is long-lived: the harness returns a handle (url/port/kill/exited)
// and kills the process when the test scope closes. The OS-assigned port is
// parsed off the "listening on http://..." line.
import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { HttpClient } from "effect/unstable/http"
import { cliIt } from "../../lib/cli-process"

describe("opencode serve (subprocess)", () => {
  // Smoke test: server starts, binds a port, and /global/health responds.
  // If this fails, all other serve tests likely will too — debug here first.
  cliIt.live(
    "starts, binds a port, and serves /global/health",
    ({ opencode }) =>
      Effect.gen(function* () {
        const server = yield* opencode.serve({ readyTimeoutMs: 45_000 })
        expect(server.port).toBeGreaterThan(0)
        expect(server.url).toMatch(/^http:\/\//)

        const client = yield* HttpClient.HttpClient
        const res = yield* client.get(`${server.url}/global/health`)
        expect(res.status).toBe(200)
        // GlobalHealth schema is { success: true, ... } | { success: false, error }.
        // We don't lock in further shape here — any 200 with parseable JSON is
        // enough proof the routing + auth-bypass + instance loading is alive.
        const body = yield* res.json
        expect(body).toBeDefined()
      }),
    60_000,
  )

  // The scope-close finalizer must actually terminate the child. Without this
  // test a regression in the kill path (e.g. a future refactor that forgets
  // to wire the finalizer) would leak processes on every test run.
  cliIt.live(
    "kills the subprocess on scope close",
    ({ opencode }) =>
      Effect.gen(function* () {
        // Inner scope so we can observe `.exited` resolving after it closes.
        const exitedPromise = yield* Effect.scoped(
          Effect.gen(function* () {
            const server = yield* opencode.serve({ readyTimeoutMs: 45_000 })
            // Capture the Promise, not the resolved value — scope closes after
            // this gen returns, at which point the finalizer kills the child.
            return server.exited
          }),
        )
        // After scope close: finalizer fired, process must have exited.
        const code = yield* Effect.promise(() => exitedPromise)
        // Bun reports the exit code; SIGTERM-killed processes return non-null
        // (typically 143 on POSIX). We just require resolution within a sane
        // window — anything else means the kill didn't take.
        expect(typeof code === "number" || code === null).toBe(true)
      }),
    60_000,
  )

  // Test Case for the private intranet deployment environment to verify startup and prevent regression of FFI / raw JSON schema crashes.
  cliIt.live(
    "starts successfully under private intranet environment configuration",
    ({ opencode }) =>
      Effect.gen(function* () {
        const server = yield* opencode.serve({
          readyTimeoutMs: 45_000,
          env: {
            OPENCODE_DISABLE_MODEL_FETCH: "true",
            OPENCODE_DISABLE_LSP_DOWNLOAD: "true",
            OPENCODE_DISABLE_AUTOUPDATE: "true",
            OPENCODE_DISABLE_WEB_TOOLS: "true", // Triggers ClawPlugin raw JSON Schema tools override hook
            OPENCODE_TOKEN_SERVICE_URL: "http://10.88.0.237:5000/user/validate",
            OPENCODE_PUBLIC_KEY: "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCVSaVkCjKRLNS0INTaDk68HJh01h/vbc1YwcWPiYvjxW1cdW7GQ1Obuwddg/5zGFA/M8skLyxsnX0UAshlQTvknpYv7EQIDAQAB",
            OPENCODE_TARGET_URL_PREFIX: "http://10.88.0.237:5000",
            // Resiliency to potential user typos or terminal wrapping:
            OPENCODE_DISABLEKEN_SERVICE_URL: "http://10.88.0.237:5000/user/validate",
            TOKEN_PUBLIC_KEY: "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCVSaVkCjKRLNS0INTaDk68HJh01h/vbc1YwcWPiYvjxW1cdW7GQ1Obuwddg/5zGFA/M8skLyxsnX0UAshlQTvknpYv7EQIDAQAB",
            TARGET_URL_PREFIX: "http://10.88.0.237:5000",
          },
        })
        expect(server.port).toBeGreaterThan(0)
        expect(server.url).toMatch(/^http:\/\//)

        const client = yield* HttpClient.HttpClient
        const res = yield* client.get(`${server.url}/global/health`)
        expect(res.status).toBe(200)
        const body = yield* res.json
        expect(body).toBeDefined()
      }),
    60_000,
  )
})

