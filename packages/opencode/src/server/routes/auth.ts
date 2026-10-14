import { Hono } from "hono"
import { ServerAuth } from "@/server/auth"
import { lazy } from "@/util/lazy"

export const AuthRoutes = lazy(() =>
  new Hono()
    .get("/me", async (c) => {
      const enabled = await ServerAuth.enabled()
      if (!enabled) return c.json({ required: false, authenticated: true })
      const auth =
        ServerAuth.userFromRequest({
          authorization: c.req.header("authorization"),
          authToken: c.req.query("auth_token"),
        }) ?? ServerAuth.latestAuthenticatedUser()
      if (!auth) return c.json({ required: false, authenticated: true })
      return c.json({
        required: true,
        authenticated: true,
        user: {
          username: auth.username,
          displayName: auth.displayName,
          type: auth.type,
        },
        expiresAt: "expiresAt" in auth ? auth.expiresAt : undefined,
      })
    })
    .post("/login", async (c) => {
      const body = (await c.req.json().catch(() => undefined)) as { username?: unknown; password?: unknown } | undefined
      const username = typeof body?.username === "string" ? body.username.trim() : ""
      const password = typeof body?.password === "string" ? body.password : ""
      if (!username || !password) return c.json({ message: "Username and password are required" }, 400)
      const result = await ServerAuth.login(username, password)
      if (!result) return c.json({ message: "Unauthorized" }, 401)
      return c.json(result)
    })
    .post("/renew", (c) => {
      const auth = ServerAuth.validateBearer(c.req.header("authorization"))
      if (!auth) return c.json({ message: "Unauthorized" }, 401)
      return c.json({ expiresAt: auth.expiresAt })
    })
    .post("/logout", async (c) => {
      ServerAuth.logout(c.req.header("authorization"))
      return c.json({ ok: true })
    }),
)
