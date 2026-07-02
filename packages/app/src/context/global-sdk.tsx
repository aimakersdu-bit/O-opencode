import type { Event } from "@opencode-ai/sdk/v2/client"
import { createSimpleContext } from "@opencode-ai/ui/context"
import { createGlobalEmitter } from "@solid-primitives/event-bus"
import { makeEventListener } from "@solid-primitives/event-listener"
import { batch, createEffect, createSignal, on, onCleanup, onMount } from "solid-js"
import z from "zod"
import { createSdkForServer } from "@/utils/server"
import { useLanguage } from "./language"
import { usePlatform } from "./platform"
import { ServerConnection, useServer } from "./server"

const abortError = z.object({
  name: z.literal("AbortError"),
})

const authMe = z.object({
  required: z.boolean(),
  authenticated: z.boolean(),
  user: z
    .object({
      username: z.string(),
      type: z.string(),
    })
    .optional(),
  expiresAt: z.number().optional(),
})

const authLogin = z.object({
  token: z.string(),
  user: z.object({
    username: z.string(),
    type: z.string(),
  }),
  expiresAt: z.number(),
})

export const { use: useGlobalSDK, provider: GlobalSDKProvider } = createSimpleContext({
  name: "GlobalSDK",
  init: () => {
    const language = useLanguage()
    const server = useServer()
    const platform = usePlatform()
    const abort = new AbortController()

    const eventFetch = (() => {
      if (!platform.fetch || !server.current) return
      try {
        const url = new URL(server.current.http.url)
        const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "::1"
        if (url.protocol === "http:" && !loopback) return platform.fetch
      } catch {
        return
      }
    })()

    const currentServer = server.current
    if (!currentServer) throw new Error(language.t("error.globalSDK.noServerAvailable"))

    const authStorageKey = `opencode.auth:${currentServer.http.url}`
    const storedAuthToken = () => sessionStorage.getItem(authStorageKey) ?? undefined
    const [authToken, setAuthToken] = createSignal<string | undefined>(storedAuthToken())
    const [auth, setAuth] = createSignal<
      | { status: "checking" }
      | { status: "required"; error?: string }
      | { status: "authenticated"; user?: { username: string; type: string }; expiresAt?: number }
    >({ status: "checking" })
    const [sessionTtl, setSessionTtl] = createSignal(0)
    const [activeRequests, setActiveRequests] = createSignal(0)
    const [busySessions, setBusySessions] = createSignal(0)
    const workingSessions = new Set<string>()

    const authHeader = () => {
      const token = authToken()
      if (!token) return
      return `Bearer ${token}`
    }

    const rawFetch = () => platform.fetch ?? fetch
    const serverUrl = (pathname: string) => new URL(pathname, currentServer.http.url).toString()
    const withAuthToken = (input: RequestInfo | URL) => {
      const token = authToken()
      if (!token) return input
      const url =
        input instanceof Request
          ? new URL(input.url)
          : input instanceof URL
            ? new URL(input.toString())
            : new URL(input, currentServer.http.url)
      url.searchParams.set("auth_token", token)
      return input instanceof Request ? new Request(url, input) : url
    }
    const withAuthFetch =
      (base: typeof fetch): typeof fetch =>
      (async (input, init) => {
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
        const header = authHeader()
        if (header) headers.set("authorization", header)
        const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase()
        const pathname = new URL(
          input instanceof Request ? input.url : input instanceof URL ? input.toString() : input,
          currentServer.http.url,
        ).pathname
        const active =
          method !== "GET" &&
          method !== "HEAD" &&
          method !== "OPTIONS" &&
          pathname !== "/log" &&
          !pathname.startsWith("/sync/")
        if (active) setActiveRequests((count) => count + 1)
        return base(withAuthToken(input), {
          ...init,
          headers,
        })
          .then((response) => {
            const state = auth()
            if (response.ok && active && sessionTtl() > 0 && state.status === "authenticated") {
              setAuth({ ...state, expiresAt: Date.now() + sessionTtl() })
            }
            return response
          })
          .finally(() => {
            if (active) setActiveRequests((count) => Math.max(0, count - 1))
          })
      }) as typeof fetch
    const authFetch: typeof fetch = ((input, init) => {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
      const header = authHeader()
      if (header) headers.set("authorization", header)
      return rawFetch()(input, {
        ...init,
        headers,
      })
    }) as typeof fetch

    const checkAuth = async (token = authToken()) => {
      const headers = new Headers()
      if (token) headers.set("authorization", `Bearer ${token}`)
      const response = await rawFetch()(serverUrl("/auth/me"), { headers })
      const body = authMe.parse(await response.json())
      if (!body.required || body.authenticated) {
        if (body.expiresAt) setSessionTtl(Math.max(0, body.expiresAt - Date.now()))
        setAuth({
          status: "authenticated",
          user: body.user,
          expiresAt: body.expiresAt,
        })
        return
      }
      setAuth({ status: "required" })
    }

    const login = async (username: string, password: string) => {
      const response = await rawFetch()(serverUrl("/auth/login"), {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ username, password }),
      }).catch(() => undefined)
      if (!response || !response.ok) {
        setAuth({ status: "required", error: "用户名或密码不正确" })
        return false
      }
      const body = await response
        .json()
        .then((value) => authLogin.parse(value))
        .catch(() => undefined)
      if (!body) {
        setAuth({ status: "required", error: "用户名或密码不正确" })
        return false
      }
      setAuthToken(body.token)
      setSessionTtl(Math.max(0, body.expiresAt - Date.now()))
      sessionStorage.setItem(authStorageKey, body.token)
      setAuth({
        status: "authenticated",
        user: body.user,
        expiresAt: body.expiresAt,
      })
      return true
    }

    const logout = async () => {
      const token = authToken()
      if (token) {
        await rawFetch()(serverUrl("/auth/logout"), {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
          },
        }).catch(() => {})
      }
      stop()
      setAuthToken(undefined)
      sessionStorage.removeItem(authStorageKey)
      setAuth({ status: "required" })
    }

    const renewSession = async () => {
      const response = await authFetch(serverUrl("/auth/renew"), { method: "POST" }).catch(() => undefined)
      if (!response?.ok) return false
      const body = (await response.json()) as { expiresAt: number }
      const state = auth()
      if (state.status !== "authenticated") return false
      setSessionTtl(Math.max(0, body.expiresAt - Date.now()))
      setAuth({ ...state, expiresAt: body.expiresAt })
      return true
    }

    createEffect(() => {
      if (busySessions() === 0) return
      void renewSession()
      const timer = setInterval(() => void renewSession(), 30_000)
      onCleanup(() => clearInterval(timer))
    })

    createEffect(() => {
      const state = auth()
      if (state.status !== "authenticated" || !state.expiresAt) return
      if (activeRequests() > 0 || busySessions() > 0) return
      const timer = setTimeout(() => void logout(), Math.max(0, state.expiresAt - Date.now()))
      onCleanup(() => clearTimeout(timer))
    })

    createEffect(
      on(
        () => server.key,
        () => {
          const token = storedAuthToken()
          setAuthToken(token)
          setAuth({ status: "checking" })
          void checkAuth(token).catch(() => setAuth({ status: "required" }))
        },
      ),
    )

    const eventSdk = createSdkForServer({
      signal: abort.signal,
      fetch: withAuthFetch(eventFetch ?? fetch),
      server: currentServer.http,
    })
    const emitter = createGlobalEmitter<{
      [key: string]: Event
    }>()

    type Queued = { directory: string; payload: Event }
    const FLUSH_FRAME_MS = 16
    const STREAM_YIELD_MS = 8
    const RECONNECT_DELAY_MS = 250

    let queue: Queued[] = []
    let buffer: Queued[] = []
    const coalesced = new Map<string, number>()
    const staleDeltas = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | undefined
    let last = 0

    const deltaKey = (directory: string, messageID: string, partID: string) => `${directory}:${messageID}:${partID}`

    const key = (directory: string, payload: Event) => {
      if (payload.type === "session.status") return `session.status:${directory}:${payload.properties.sessionID}`
      if (payload.type === "lsp.updated") return `lsp.updated:${directory}`
      if (payload.type === "message.part.updated") {
        const part = payload.properties.part
        return `message.part.updated:${directory}:${part.messageID}:${part.id}`
      }
    }

    const flush = () => {
      if (timer) clearTimeout(timer)
      timer = undefined

      if (queue.length === 0) return

      const events = queue
      const skip = staleDeltas.size > 0 ? new Set(staleDeltas) : undefined
      queue = buffer
      buffer = events
      queue.length = 0
      coalesced.clear()
      staleDeltas.clear()

      last = Date.now()
      batch(() => {
        for (const event of events) {
          if (skip && event.payload.type === "message.part.delta") {
            const props = event.payload.properties
            if (skip.has(deltaKey(event.directory, props.messageID, props.partID))) continue
          }
          emitter.emit(event.directory, event.payload)
        }
      })

      buffer.length = 0
    }

    const schedule = () => {
      if (timer) return
      const elapsed = Date.now() - last
      timer = setTimeout(flush, Math.max(0, FLUSH_FRAME_MS - elapsed))
    }

    let streamErrorLogged = false
    const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
    const aborted = (error: unknown) => abortError.safeParse(error).success

    let attempt: AbortController | undefined
    let run: Promise<void> | undefined
    let started = false
    const HEARTBEAT_TIMEOUT_MS = 15_000
    let lastEventAt = Date.now()
    let heartbeat: ReturnType<typeof setTimeout> | undefined
    const resetHeartbeat = () => {
      lastEventAt = Date.now()
      if (heartbeat) clearTimeout(heartbeat)
      heartbeat = setTimeout(() => {
        attempt?.abort()
      }, HEARTBEAT_TIMEOUT_MS)
    }
    const clearHeartbeat = () => {
      if (!heartbeat) return
      clearTimeout(heartbeat)
      heartbeat = undefined
    }

    const start = () => {
      if (started) return run
      started = true
      run = (async () => {
        // oxlint-disable-next-line no-unmodified-loop-condition -- `started` is set to false by stop() which also aborts; both flags are checked to allow graceful exit
        while (!abort.signal.aborted && started) {
          attempt = new AbortController()
          lastEventAt = Date.now()
          const onAbort = () => {
            attempt?.abort()
          }
          abort.signal.addEventListener("abort", onAbort)
          try {
            const events = await eventSdk.global.event({
              signal: attempt.signal,
              onSseError: (error) => {
                if (aborted(error)) return
                if (streamErrorLogged) return
                streamErrorLogged = true
                console.error("[global-sdk] event stream error", {
                  url: currentServer.http.url,
                  fetch: eventFetch ? "platform" : "webview",
                  error,
                })
              },
            })
            let yielded = Date.now()
            resetHeartbeat()
            for await (const event of events.stream) {
              resetHeartbeat()
              streamErrorLogged = false
              const directory = event.directory ?? "global"
              if (event.payload.type === "sync") {
                continue
              }

              const payload = event.payload as Event

              if (payload.type === "session.status") {
                if (payload.properties.status.type === "idle") workingSessions.delete(payload.properties.sessionID)
                else workingSessions.add(payload.properties.sessionID)
                setBusySessions(workingSessions.size)
                if (workingSessions.size === 0) void renewSession()
              }

              const k = key(directory, payload)
              if (k) {
                const i = coalesced.get(k)
                if (i !== undefined) {
                  queue[i] = { directory, payload }
                  if (payload.type === "message.part.updated") {
                    const part = payload.properties.part
                    staleDeltas.add(deltaKey(directory, part.messageID, part.id))
                  }
                  continue
                }
                coalesced.set(k, queue.length)
              }
              queue.push({ directory, payload })
              schedule()

              if (Date.now() - yielded < STREAM_YIELD_MS) continue
              yielded = Date.now()
              await wait(0)
            }
          } catch (error) {
            if (!aborted(error) && !streamErrorLogged) {
              streamErrorLogged = true
              console.error("[global-sdk] event stream failed", {
                url: currentServer.http.url,
                fetch: eventFetch ? "platform" : "webview",
                error,
              })
            }
          } finally {
            abort.signal.removeEventListener("abort", onAbort)
            attempt = undefined
            clearHeartbeat()
          }

          if (abort.signal.aborted || !started) return
          await wait(RECONNECT_DELAY_MS)
        }
      })().finally(() => {
        run = undefined
        flush()
      })
      return run
    }

    const stop = () => {
      started = false
      attempt?.abort()
      clearHeartbeat()
    }

    onMount(() => {
      makeEventListener(document, "visibilitychange", () => {
        if (document.visibilityState !== "visible") return
        if (!started) return
        if (Date.now() - lastEventAt < HEARTBEAT_TIMEOUT_MS) return
        attempt?.abort()
      })
    })

    onCleanup(() => {
      stop()
      abort.abort()
      flush()
    })

    const sdk = createSdkForServer({
      server: server.current.http,
      fetch: authFetch,
      throwOnError: true,
    })

    return {
      url: currentServer.http.url,
      credentialKey: ServerConnection.key(currentServer),
      client: sdk,
      auth: {
        status: auth,
        login,
        logout,
      },
      event: {
        on: emitter.on.bind(emitter),
        listen: emitter.listen.bind(emitter),
        start,
      },
      createClient(opts: Omit<Parameters<typeof createSdkForServer>[0], "server" | "fetch">) {
        const s = server.current
        if (!s) throw new Error(language.t("error.globalSDK.serverNotAvailable"))
        return createSdkForServer({
          server: s.http,
          fetch: authFetch,
          ...opts,
        })
      },
    }
  },
})
