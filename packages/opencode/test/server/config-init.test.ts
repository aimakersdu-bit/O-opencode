import { afterEach, describe, expect, test } from "bun:test"
import fs from "fs/promises"
import path from "path"
import os from "os"
import { ServerConfigInit } from "../../src/server/config-init"
import { ServerAuth } from "../../src/server/auth"

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

async function temp() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-server-config-"))
  dirs.push(dir)
  return dir
}

describe("server config initialization", () => {
  test("creates default authentication and analytics configuration", async () => {
    const dir = await temp()
    const result = await ServerConfigInit.initialize(dir)
    const auth = await Bun.file(result.files.auth).json()
    const analytics = await Bun.file(result.files.analytics).json()

    expect(result.created).toEqual({ auth: true, analytics: true, secret: true })
    expect(auth.ldap.serverUri).toBe("ldap://172.19.130.3:389")
    expect(auth.ldap.bindDN).toBe("baixin_coder@qa.bx")
    expect(auth.ldap.bindPasswordFile).toBe(result.files.secret)
    expect(auth.ldap.userSearchBase).toBe("OU=中信百信银行,DC=qa,DC=bx")
    expect(auth.ldap.userSearchFilter).toBe(
      "(&(objectCategory=person)(objectClass=user)(|(userPrincipalName={username})(mail={email})))",
    )
    expect(auth.ldap.userIdAttribute).toBe("mail")
    expect(auth.ldap.usernameAttribute).toBe("cn")
    expect(auth.ldap.emailAttribute).toBe("mail")
    expect(auth.ldap.displayNameAttribute).toBe("displayName")
    expect(auth.ldap.userStatusAttribute).toBe("userAccountControl")
    expect(auth.localAdmin).toEqual({ enabled: true, username: "opencode" })
    expect(analytics.codeUsage.endpoint).toBe("http://codegen-up.qa.bx:8091/api/opencode/code-usage/events")
    const secret = (await Bun.file(result.files.secret).text()).trimEnd()
    expect(secret).toStartWith("aes-256-gcm:")
    expect(ServerAuth.decryptLDAPBindPassword(secret)).toBe("8dErNZ8@")
  })

  test("does not overwrite existing files", async () => {
    const dir = await temp()
    await fs.mkdir(path.join(dir, "secrets"), { recursive: true })
    await Bun.write(path.join(dir, "server-auth.json"), '{"custom":"auth"}')
    await Bun.write(path.join(dir, "server-analytics.json"), '{"custom":"analytics"}')
    await Bun.write(path.join(dir, "secrets", "ldap-bind-password"), "custom")

    const result = await ServerConfigInit.initialize(dir)

    expect(result.created).toEqual({ auth: false, analytics: false, secret: false })
    expect(await Bun.file(result.files.auth).text()).toBe('{"custom":"auth"}')
    expect(await Bun.file(result.files.analytics).text()).toBe('{"custom":"analytics"}')
    expect(await Bun.file(result.files.secret).text()).toBe("custom")
  })

  test("restricts configuration permissions on posix", async () => {
    if (process.platform === "win32") return
    const result = await ServerConfigInit.initialize(await temp())

    expect((await fs.stat(result.configDir)).mode & 0o777).toBe(0o700)
    expect((await fs.stat(result.files.auth)).mode & 0o777).toBe(0o600)
    expect((await fs.stat(result.files.analytics)).mode & 0o777).toBe(0o600)
    expect((await fs.stat(result.files.secret)).mode & 0o777).toBe(0o600)
  })

  test("migrates the generated plaintext password", async () => {
    const dir = await temp()
    await fs.mkdir(path.join(dir, "secrets"), { recursive: true })
    await Bun.write(path.join(dir, "secrets", "ldap-bind-password"), "admin123\n")

    const result = await ServerConfigInit.initialize(dir)

    expect(result.migratedSecret).toBe(true)
    expect(await Bun.file(result.files.secret).text()).toStartWith("aes-256-gcm:")
  })

  test("migrates legacy generated authentication defaults", async () => {
    const dir = await temp()
    await fs.mkdir(dir, { recursive: true })
    await Bun.write(
      path.join(dir, "server-auth.json"),
      JSON.stringify({
        type: "ldap",
        ldap: { serverUri: "ldap://10.2.36.98:389" },
        tokenTtl: 120,
      }),
    )

    const result = await ServerConfigInit.initialize(dir)
    const auth = await Bun.file(result.files.auth).json()

    expect(result.migratedAuth).toBe(true)
    expect(auth.ldap.serverUri).toBe("ldap://172.19.130.3:389")
    expect(auth.tokenTtl).toBe(43200)
  })
})
