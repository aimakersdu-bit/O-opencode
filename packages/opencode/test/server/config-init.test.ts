import { afterEach, describe, expect, test } from "bun:test"
import fs from "fs/promises"
import path from "path"
import os from "os"
import { ServerConfigInit } from "../../src/server/config-init"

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

    expect(result.created).toEqual({ auth: true, analytics: true })
    expect(auth.remoteLdap).toEqual({
      enabled: true,
      endpoint: "http://codegen-up.qa.bx:8091/api/opencode/auth/ldap-login",
      timeout: 5000,
    })
    expect(auth.ldap).toBeUndefined()
    expect(auth.localAdmin).toEqual({ enabled: true, username: "opencode" })
    expect(auth.tokenTtl).toBe(0)
    expect(analytics.codeUsage.endpoint).toBe("http://codegen-up.qa.bx:8091/api/opencode/code-usage/events")
  })

  test("migrates existing files without replacing user configuration", async () => {
    const dir = await temp()
    await Bun.write(
      path.join(dir, "server-auth.json"),
      JSON.stringify({
        custom: "auth",
        ldap: { serverUri: "ldap://ldap.example.com:389", bindDN: "cn=admin,dc=example,dc=com" },
        localAdmin: { username: "admin", passwordEncrypted: "encrypted-password", passwordKey: "encryption-key" },
      }),
    )
    await Bun.write(
      path.join(dir, "server-analytics.json"),
      JSON.stringify({
        custom: "analytics",
        codeUsage: { endpoint: "http://analytics.example.com:8091/events", token: "user-token" },
      }),
    )

    const result = await ServerConfigInit.initialize(dir)
    const auth = await Bun.file(result.files.auth).json()
    const analytics = await Bun.file(result.files.analytics).json()

    expect(result.created).toEqual({ auth: false, analytics: false })
    expect(result.migratedAuth).toBe(true)
    expect(result.migratedAnalytics).toBe(true)
    expect(auth).toMatchObject({
      configVersion: 2,
      custom: "auth",
      ldap: { serverUri: "ldap://ldap.example.com:389", bindDN: "cn=admin,dc=example,dc=com" },
      remoteLdap: {
        enabled: true,
        endpoint: "http://codegen-up.qa.bx:8091/api/opencode/auth/ldap-login",
        timeout: 5000,
      },
      localAdmin: { username: "admin", passwordEncrypted: "encrypted-password", passwordKey: "encryption-key" },
    })
    expect(analytics).toMatchObject({
      configVersion: 2,
      custom: "analytics",
      codeUsage: { endpoint: "http://analytics.example.com:8091/events", token: "user-token" },
      modelPlatform: {
        enabled: false,
        baseUrl: "http://127.0.0.1:8092",
        groupName: "opencode",
        platform: "opencode",
      },
    })
  })

  test("restricts configuration permissions on posix", async () => {
    if (process.platform === "win32") return
    const result = await ServerConfigInit.initialize(await temp())

    expect((await fs.stat(result.configDir)).mode & 0o777).toBe(0o700)
    expect((await fs.stat(result.files.auth)).mode & 0o777).toBe(0o600)
    expect((await fs.stat(result.files.analytics)).mode & 0o777).toBe(0o600)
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
    expect(auth.tokenTtl).toBe(0)
    expect(auth.remoteLdap).toEqual({
      enabled: true,
      endpoint: "http://codegen-up.qa.bx:8091/api/opencode/auth/ldap-login",
      timeout: 5000,
    })
  })
})
