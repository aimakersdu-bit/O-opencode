import { describe, expect, test } from "bun:test"
import { ServerAuth } from "@/server/auth"

describe("LDAP login identifiers", () => {
  test("tries the service account UPN domain for an AD short account", () => {
    const config = {
      bindDN: "reader@example.test",
      userSearchFilter: "(userPrincipalName={username})",
      userIdAttribute: "objectGUID",
      usernameAttribute: "userPrincipalName",
      userStatusAttribute: "userAccountControl",
    }

    expect(ServerAuth.ldapIdentifierCandidates(config, "alice")).toEqual(["alice", "alice@example.test"])
  })

  test("keeps OpenLDAP uid logins unchanged", () => {
    const config = {
      bindDN: "cn=reader,dc=example,dc=test",
      userSearchFilter: "(uid={username})",
      userIdAttribute: "entryUUID",
      usernameAttribute: "uid",
      userStatusAttribute: "",
    }

    expect(ServerAuth.isActiveDirectoryConfig(config)).toBe(false)
    expect(ServerAuth.ldapIdentifierCandidates(config, "alice")).toEqual(["alice"])
  })
})

describe("authentication sessions", () => {
  test("does not extend a session for a passive authentication check", async () => {
    const login = await ServerAuth.login("opencode", "Opencode@2026")
    expect(login).toBeDefined()
    if (!login) return

    await Bun.sleep(5)
    const checked = ServerAuth.validateBearer(`Bearer ${login.token}`)

    expect(checked?.expiresAt).toBe(login.expiresAt)
    ServerAuth.logout(`Bearer ${login.token}`)
  })

  test("extends a session for an explicit user activity", async () => {
    const login = await ServerAuth.login("opencode", "Opencode@2026")
    expect(login).toBeDefined()
    if (!login) return

    await Bun.sleep(5)
    expect(
      await ServerAuth.validateRequest({ authorization: `Bearer ${login.token}`, renew: true }),
    ).toBe(true)
    const renewed = ServerAuth.validateBearer(`Bearer ${login.token}`)

    expect(renewed?.expiresAt).toBeGreaterThan(login.expiresAt)
    ServerAuth.logout(`Bearer ${login.token}`)
  })
})
