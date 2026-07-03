import { createOpencodeClient } from "@opencode-ai/sdk/v2"
import type { GlobalEvent } from "@opencode-ai/sdk/v2"
import { Flag } from "@opencode-ai/core/flag/flag"
import { createSimpleContext } from "./helper"
import { batch, createSignal, onCleanup, onMount } from "solid-js"

export type EventSource = {
  subscribe: (handler: (event: GlobalEvent) => void) => Promise<() => void>
}

export const { use: useSDK, provider: SDKProvider } = createSimpleContext({
  name: "SDK",
  init: (props: {
    url: string
    directory?: string
    fetch?: typeof fetch
    headers?: RequestInit["headers"]
    events?: EventSource
  }) => {
    const abort = new AbortController()
    let sse: AbortController | undefined
    const [auth, setAuth] = createSignal<
      | { status: "checking" }
      | { status: "required"; message?: string }
      | { status: "authenticated"; user?: { username: string; type: string }; expiresAt?: number }
    >({ status: "checking" })
    let token: string | undefined

    function headers() {
      return {
        ...(props.headers instanceof Headers ? Object.fromEntries(props.headers.entries()) : props.headers),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      }
    }

    const fetchWithAuthToken: typeof fetch = ((input, init) => {
      if (!token) return (props.fetch ?? fetch)(input, init)
      const url =
        input instanceof Request
          ? new URL(input.url)
          : input instanceof URL
            ? new URL(input.toString())
            : new URL(input, props.url)
      url.searchParams.set("auth_token", token)
      return (props.fetch ?? fetch)(input instanceof Request ? new Request(url, input) : url, init)
    }) as typeof fetch

    function createSDK() {
      return createOpencodeClient({
        baseUrl: props.url,
        signal: abort.signal,
        directory: props.directory,
        fetch: fetchWithAuthToken,
        headers: headers(),
      })
    }

    let sdk = createSDK()

    const handlers = new Set<(event: GlobalEvent) => void>()
    const emitter = {
      emit(_type: "event", event: GlobalEvent) {
        for (const handler of handlers) handler(event)
      },
      on(_type: "event", handler: (event: GlobalEvent) => void) {
        handlers.add(handler)
        return () => {
          handlers.delete(handler)
        }
      },
    }

    let queue: GlobalEvent[] = []
    let timer: Timer | undefined
    let last = 0
    const retryDelay = 1000
    const maxRetryDelay = 30000

    const flush = () => {
      if (queue.length === 0) return
      const events = queue
      queue = []
      timer = undefined
      last = Date.now()
      // Batch all event emissions so all store updates result in a single render
      batch(() => {
        for (const event of events) {
          emitter.emit("event", event)
        }
      })
    }

    const handleEvent = (event: GlobalEvent) => {
      queue.push(event)
      const elapsed = Date.now() - last

      if (timer) return
      // If we just flushed recently (within 16ms), batch this with future events
      // Otherwise, process immediately to avoid latency
      if (elapsed < 16) {
        timer = setTimeout(flush, 16)
        return
      }
      flush()
    }

    function startSSE() {
      sse?.abort()
      const ctrl = new AbortController()
      sse = ctrl
      ;(async () => {
        let attempt = 0
        while (true) {
          if (abort.signal.aborted || ctrl.signal.aborted) break

          const events = await sdk.global.event({
            signal: ctrl.signal,
            sseMaxRetryAttempts: 0,
          })

          if (Flag.OPENCODE_EXPERIMENTAL_WORKSPACES) {
            // Start syncing workspaces, it's important to do this after
            // we've started listening to events
            await sdk.sync.start().catch(() => {})
          }

          for await (const event of events.stream) {
            if (ctrl.signal.aborted) break
            handleEvent(event)
          }

          if (timer) clearTimeout(timer)
          if (queue.length > 0) flush()
          attempt += 1
          if (abort.signal.aborted || ctrl.signal.aborted) break

          // Exponential backoff
          const backoff = Math.min(retryDelay * 2 ** (attempt - 1), maxRetryDelay)
          await new Promise((resolve) => setTimeout(resolve, backoff))
        }
      })().catch(() => {})
    }

    async function startWorkspaceSync() {
      if (!props.events) return
      if (!Flag.OPENCODE_EXPERIMENTAL_WORKSPACES) return
      await sdk.sync.start().catch(() => {})
    }

    async function authFetch(path: string, init?: RequestInit) {
      return (props.fetch ?? fetch)(new URL(path, props.url), {
        ...init,
        headers: {
          "content-type": "application/json",
          ...(init?.headers instanceof Headers ? Object.fromEntries(init.headers.entries()) : init?.headers),
          ...headers(),
        },
      })
    }

    async function checkAuth() {
      const response = await authFetch("/auth/me").catch(() => undefined)
      if (!response) {
        setAuth({ status: "required", message: "Unable to reach the server" })
        return
      }
      if (response.status === 401) {
        setAuth({ status: "required" })
        return
      }
      if (!response.ok) {
        setAuth({ status: "required", message: `Authentication check failed (${response.status})` })
        return
      }
      const body = (await response.json()) as {
        user?: { username: string; type: string }
        expiresAt?: number
      }
      setAuth({ status: "authenticated", user: body.user, expiresAt: body.expiresAt })
      await startWorkspaceSync()
      if (!props.events) startSSE()
    }

    async function login(username: string, password: string) {
      const response = await authFetch("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      })
      if (!response.ok) {
        throw new Error("用户名或密码不正确")
      }
      const body = (await response.json()) as {
        token: string
        expiresAt: number
        user: { username: string; type: string }
      }
      token = body.token
      sdk = createSDK()
      setAuth({ status: "authenticated", user: body.user, expiresAt: body.expiresAt })
      await startWorkspaceSync()
      if (!props.events) startSSE()
    }

    async function logout() {
      await authFetch("/auth/logout", { method: "POST" }).catch(() => {})
      token = undefined
      sse?.abort()
      sse = undefined
      sdk = createSDK()
      setAuth({ status: "required" })
    }

    onMount(async () => {
      if (props.events) {
        const unsub = await props.events.subscribe(handleEvent)
        onCleanup(unsub)
      }
      await checkAuth()
    })

    onCleanup(() => {
      abort.abort()
      sse?.abort()
      if (timer) clearTimeout(timer)
      handlers.clear()
    })

    return {
      get client() {
        return sdk
      },
      directory: props.directory,
      event: emitter,
      fetch: props.fetch ?? fetch,
      url: props.url,
      auth,
      login,
      logout,
    }
  },
})
