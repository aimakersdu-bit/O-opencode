import { Button } from "@opencode-ai/ui/button"
import { Checkbox } from "@opencode-ai/ui/checkbox"
import { Splash } from "@opencode-ai/ui/logo"
import { TextField } from "@opencode-ai/ui/text-field"
import { createEffect, createMemo, createSignal, type ParentProps, Show } from "solid-js"
import { useServerSDK } from "@/context/server-sdk"
import { usePlatform } from "@/context/platform"

export function AuthGate(props: ParentProps) {
  const globalSDK = useServerSDK()
  const platform = usePlatform()
  const [username, setUsername] = createSignal("")
  const [password, setPassword] = createSignal("")
  const [submitting, setSubmitting] = createSignal(false)
  const [rememberPassword, setRememberPassword] = createSignal(false)
  let credentialRequest = 0
  const authKey = createMemo(() => {
    const auth = globalSDK().auth.status()
    if (auth.status !== "authenticated") return
    return `${auth.user?.type ?? "unknown"}:${auth.user?.username ?? "unknown"}`
  })
  const error = () => {
    const auth = globalSDK().auth.status()
    if (auth.status !== "required") return
    return auth.error
  }

  createEffect(() => {
    if (globalSDK().auth.status().status !== "required") return
    if (location.pathname === "/") return
    history.replaceState(history.state, "", "/")
  })

  const submit = async (event: SubmitEvent) => {
    event.preventDefault()
    if (!username().trim() || !password() || submitting()) return
    setSubmitting(true)
    await globalSDK().auth
      .login(username(), password())
      .then(async (success: boolean) => {
        if (!success || !platform.setLoginPassword) return
        await platform
          .setLoginPassword(globalSDK().credentialKey, username().trim(), rememberPassword() ? password() : null)
          .catch(() => undefined)
      })
      .finally(() => setSubmitting(false))
  }

  createEffect(() => {
    const value = username().trim()
    if (!platform.getLoginPassword) return
    const request = ++credentialRequest
    if (!value) {
      setPassword("")
      setRememberPassword(false)
      return
    }
    void platform
      .getLoginPassword(globalSDK().credentialKey, value)
      .then((saved) => {
        if (request !== credentialRequest) return
        setPassword(saved ?? "")
        setRememberPassword(Boolean(saved))
      })
      .catch(() => {
        if (request !== credentialRequest) return
        setPassword("")
        setRememberPassword(false)
      })
  })

  return (
    <Show
      when={globalSDK().auth.status().status !== "checking"}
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
                label="AD账号"
                hideLabel
                placeholder="AD账号"
                value={username()}
                autocomplete="username"
                onInput={(event) => setUsername(event.currentTarget.value)}
                autofocus
              />
              <TextField
                label="AD密码"
                hideLabel
                placeholder="AD密码"
                type="password"
                revealable
                value={password()}
                autocomplete="current-password"
                onInput={(event) => setPassword(event.currentTarget.value)}
              />
              <Show when={platform.platform === "desktop" && platform.setLoginPassword}>
                <Checkbox checked={rememberPassword()} onChange={setRememberPassword}>
                  记住密码
                </Checkbox>
              </Show>
              <Show when={error()}>
                {(message) => (
                  <p class="text-12-medium text-text-on-critical-base bg-surface-critical-weak px-3 py-2 rounded-sm">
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
