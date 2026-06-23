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
