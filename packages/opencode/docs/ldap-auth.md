# LDAP / Active Directory authentication

OpenCode authenticates LDAP passwords in real time and never stores them. The local `opencode` emergency administrator remains available when LDAP is unavailable.

LDAP settings belong in `~/.config/opencode/server-auth.json`, not `opencode.json`. Desktop authentication resolves configuration in this order: `server-auth.json`, built-in defaults, then environment values.

```env
LDAP_ENABLED=true
LDAP_SERVER_URI=ldap://localhost:1389
LDAP_USE_SSL=false
LDAP_BIND_DN=cn=admin,dc=example,dc=com
LDAP_BIND_PASSWORD_FILE=/run/secrets/ldap-bind-password
LDAP_USER_SEARCH_BASE=dc=example,dc=com
LDAP_USER_SEARCH_FILTER=(&(objectClass=inetOrgPerson)(uid={username}))
LDAP_USER_ID_ATTRIBUTE=entryUUID
LDAP_USERNAME_ATTRIBUTE=uid
LDAP_EMAIL_ATTRIBUTE=mail
LDAP_DISPLAY_NAME_ATTRIBUTE=cn
LDAP_USER_STATUS_ATTRIBUTE=
LDAP_TIMEOUT=5000
```

For Microsoft Active Directory, use settings such as:

```env
LDAP_USER_SEARCH_FILTER=(&(objectCategory=person)(objectClass=user)(|(sAMAccountName={username})(userPrincipalName={username})(mail={email})))
LDAP_USER_ID_ATTRIBUTE=objectGUID
LDAP_USERNAME_ATTRIBUTE=sAMAccountName
LDAP_USER_STATUS_ATTRIBUTE=userAccountControl
```

Short AD accounts are retried with the domain from a UPN-form bind account and with an `sAMAccountName` fallback. Disabled AD accounts are rejected. Login logs mask identifiers and never include passwords or tokens.
