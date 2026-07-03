import { InputRenderable } from "@opentui/core"
import { useKeyboard } from "@opentui/solid"
import { Show, createEffect, createSignal, onMount, type ParentProps } from "solid-js"
import { useSDK } from "@tui/context/sdk"
import { useTheme } from "@tui/context/theme"
import { useRoute } from "@tui/context/route"
import { Logo } from "./logo"
import { Spinner } from "./spinner"

const borderLine = "+----------------------------------------------------------+"

export function LoginGate(props: ParentProps) {
  const sdk = useSDK()
  const route = useRoute()
  const theme = useTheme().theme

  createEffect(() => {
    if (sdk.auth().status === "checking" || sdk.auth().status === "authenticated") return
    route.navigate({ type: "home" })
  })

  return (
    <Show
      when={sdk.auth().status === "authenticated"}
      fallback={
        <box flexGrow={1} alignItems="center" justifyContent="center" paddingLeft={2} paddingRight={2}>
          <Show
            when={sdk.auth().status !== "checking"}
            fallback={
              <box gap={1} alignItems="center">
                <Logo />
                <Spinner color={theme.textMuted}>Checking authentication...</Spinner>
              </box>
            }
          >
            <LoginView />
          </Show>
        </box>
      }
    >
      {props.children}
    </Show>
  )
}

function LoginView() {
  const sdk = useSDK()
  const theme = useTheme().theme
  const [username, setUsername] = createSignal("")
  const [password, setPassword] = createSignal("")
  const [focus, setFocus] = createSignal<"username" | "password">("username")
  const [busy, setBusy] = createSignal(false)
  const currentAuth = sdk.auth()
  const [message, setMessage] = createSignal(currentAuth.status === "required" ? currentAuth.message : undefined)
  let usernameInput: InputRenderable
  let passwordInput: InputRenderable
  let updatingUsername = false
  let updatingPassword = false

  const passwordMask = () => "*".repeat(password().length)

  function syncInputs() {
    if (usernameInput && usernameInput.value !== username()) {
      updatingUsername = true
      usernameInput.value = username()
      updatingUsername = false
    }
    if (passwordInput && passwordInput.value !== passwordMask()) {
      updatingPassword = true
      passwordInput.value = passwordMask()
      updatingPassword = false
    }
  }

  async function submit() {
    if (busy()) return
    if (!username().trim() || !password()) {
      setMessage("请输入AD账号和AD密码")
      return
    }
    setBusy(true)
    setMessage(undefined)
    await sdk
      .login(username().trim(), password())
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }

  function focusField(next: "username" | "password") {
    setFocus(next)
    setTimeout(() => {
      syncInputs()
      if (next === "username") usernameInput?.focus()
      if (next === "password") passwordInput?.focus()
    }, 1)
  }

  useKeyboard((evt) => {
    if (busy()) {
      evt.preventDefault()
      evt.stopPropagation()
      return
    }
    if (evt.name === "tab" || evt.name === "down" || evt.name === "up") {
      evt.preventDefault()
      evt.stopPropagation()
      focusField(focus() === "username" ? "password" : "username")
      return
    }
    if (focus() === "password" && (evt.name === "backspace" || evt.name === "delete")) {
      evt.preventDefault()
      evt.stopPropagation()
      setPassword(password().slice(0, -1))
      setMessage(undefined)
      syncInputs()
      return
    }
    if (evt.name === "return") {
      evt.preventDefault()
      evt.stopPropagation()
      if (focus() === "username") {
        focusField("password")
        return
      }
      void submit()
    }
  })

  onMount(() => {
    setTimeout(() => {
      syncInputs()
      usernameInput?.focus()
    }, 1)
  })

  createEffect(() => {
    username()
    password()
    syncInputs()
  })

  return (
    <box width="100%" maxWidth={62} gap={1}>
      <box alignItems="center" paddingBottom={1}>
        <Logo />
      </box>
      <box gap={0} backgroundColor={theme.backgroundPanel}>
        <text fg={theme.border}>{borderLine}</text>
        <box flexDirection="row">
          <text fg={theme.border}>|</text>
          <box width={58} paddingLeft={2} paddingRight={2} paddingTop={1} gap={0}>
            <input
              ref={(r) => {
                usernameInput = r
                syncInputs()
              }}
              value={username()}
              onInput={(value) => {
                if (updatingUsername) return
                setFocus("username")
                setUsername(value)
                setMessage(undefined)
              }}
              placeholder="AD账号"
              placeholderColor={theme.textMuted}
              cursorColor={theme.primary}
              backgroundColor={theme.backgroundPanel}
              textColor={theme.text}
              focusedBackgroundColor={theme.backgroundPanel}
              focusedTextColor={theme.text}
            />
          </box>
          <text fg={theme.border}>|</text>
        </box>
        <box flexDirection="row">
          <text fg={theme.border}>|</text>
          <box width={58} paddingLeft={2} paddingRight={2} gap={0}>
            <input
              ref={(r) => {
                passwordInput = r
                syncInputs()
              }}
              value={passwordMask()}
              onInput={(value) => {
                if (updatingPassword) return
                setFocus("password")
                const next =
                  value.length < passwordMask().length
                    ? password().slice(0, value.length)
                    : password() + value.slice(passwordMask().length)
                setPassword(next)
                syncInputs()
                setMessage(undefined)
              }}
              placeholder="AD密码"
              placeholderColor={theme.textMuted}
              cursorColor={theme.primary}
              backgroundColor={theme.backgroundPanel}
              textColor={theme.text}
              focusedBackgroundColor={theme.backgroundPanel}
              focusedTextColor={theme.text}
            />
          </box>
          <text fg={theme.border}>|</text>
        </box>
        <box flexDirection="row">
          <text fg={theme.border}>|</text>
          <box width={58} paddingLeft={2} paddingRight={2} paddingTop={1} paddingBottom={1}>
            <Show when={message()}>
              <text fg={theme.error}>{message()}</text>
            </Show>
            <Show when={busy()} fallback={<text fg={theme.textMuted}>回车登录 - Tab 切换输入框</text>}>
              <Spinner color={theme.textMuted}>登录中...</Spinner>
            </Show>
          </box>
          <text fg={theme.border}>|</text>
        </box>
        <text fg={theme.border}>{borderLine}</text>
      </box>
    </box>
  )
}
