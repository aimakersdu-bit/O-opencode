import { Button } from "@opencode-ai/ui/button"
import { Splash } from "@opencode-ai/ui/logo"
import { TextField } from "@opencode-ai/ui/text-field"
import { createEffect, createMemo, createSignal, type ParentProps, Show } from "solid-js"
import { useGlobalSDK } from "@/context/global-sdk"
import { usePlatform } from "@/context/platform"

export function AuthGate(props: ParentProps) {
  const globalSDK = useGlobalSDK()
  const platform = usePlatform()
  const [username, setUsername] = createSignal("")
  const [password, setPassword] = createSignal("")
  const [submitting, setSubmitting] = createSignal(false)
  const authKey = createMemo(() => {
    const auth = globalSDK.auth.status()
    if (auth.status !== "authenticated") return
    return `${auth.user?.type ?? "unknown"}:${auth.user?.username ?? "unknown"}:${auth.expiresAt ?? 0}`
  })
  const error = () => {
    const auth = globalSDK.auth.status()
    if (auth.status !== "required") return
    return auth.error
  }

  createEffect(() => {
    if (globalSDK.auth.status().status !== "required") return
    if (location.pathname === "/") return
    history.replaceState(history.state, "", "/")
  })

  const submit = async (event: SubmitEvent) => {
    event.preventDefault()
    if (!username().trim() || !password() || submitting()) return
    setSubmitting(true)
    await globalSDK.auth.login(username(), password()).finally(() => setSubmitting(false))
  }

  return (
    <Show
      when={globalSDK.auth.status().status !== "checking"}
      fallback={
        <div class="h-dvh w-screen flex flex-col items-center justify-center bg-background-base">
          <Splash class="w-16 h-20 opacity-50 animate-pulse" />
        </div>
      }
    >
      <Show
        when={authKey()}
        keyed
        fallback={
          <div class="relative h-dvh w-screen flex items-center justify-center bg-background-base px-6">
            <Show when={platform.platform === "desktop"}>
              <div class="absolute inset-x-0 top-0 h-10" data-tauri-drag-region />
            </Show>
            <form
              class="w-full max-w-sm border border-border-weak-base bg-surface-base rounded-lg p-6 shadow-sm flex flex-col gap-4"
              onSubmit={submit}
            >
              <div class="flex flex-col items-center gap-3 pb-2">
                <Splash class="w-12 h-15" />
                <h1 class="text-18-medium text-text-strong">OpenCode</h1>
              </div>
              <TextField
                label="OA区AD账号"
                hideLabel
                placeholder="OA区AD账号"
                value={username()}
                autocomplete="username"
                onInput={(event) => setUsername(event.currentTarget.value)}
                autofocus
              />
              <TextField
                label="OA区AD口令"
                hideLabel
                placeholder="OA区AD口令"
                type="password"
                value={password()}
                autocomplete="current-password"
                onInput={(event) => setPassword(event.currentTarget.value)}
              />
              <Show when={error()}>
                {(message) => (
                  <p
                    class="text-12-medium text-text-on-critical-base bg-surface-critical-weak px-3 py-2 rounded-sm"
                    classList={{ "border-l-2 border-border-critical-selected": platform.platform !== "desktop" }}
                  >
                    {message()}
                  </p>
                )}
              </Show>
              <Button
                type="submit"
                variant="primary"
                size="large"
                class="w-full"
                disabled={!username().trim() || !password() || submitting()}
              >
                {submitting() ? "登录中..." : "登录"}
              </Button>
            </form>
          </div>
        }
      >
        {props.children}
      </Show>
    </Show>
  )
}
