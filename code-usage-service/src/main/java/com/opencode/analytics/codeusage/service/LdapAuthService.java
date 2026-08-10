package com.opencode.analytics.codeusage.service;

import com.opencode.analytics.codeusage.config.LdapAuthProperties;
import com.opencode.analytics.codeusage.dto.LdapLoginResponse;
import java.util.Hashtable;
import javax.naming.Context;
import javax.naming.NamingEnumeration;
import javax.naming.directory.Attribute;
import javax.naming.directory.Attributes;
import javax.naming.directory.DirContext;
import javax.naming.directory.InitialDirContext;
import javax.naming.directory.SearchControls;
import javax.naming.directory.SearchResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.stereotype.Service;

@Service
@EnableConfigurationProperties(LdapAuthProperties.class)
public class LdapAuthService {
  private static final Logger log = LoggerFactory.getLogger(LdapAuthService.class);

  private final LdapAuthProperties properties;

  public LdapAuthService(LdapAuthProperties properties) {
    this.properties = properties;
  }

  public LdapLoginResponse login(String username, String password) {
    if (!properties.isEnabled()) return null;
    if (blank(username) || blank(password)) return null;

    long startedAt = System.currentTimeMillis();
    DirContext serviceContext = null;
    try {
      serviceContext = context(properties.getBindDn(), properties.getBindPassword());
      SearchResult user = searchUser(serviceContext, username.trim());
      if (user == null) {
        log.warn("ldap auth user not found username={} elapsedMs={}", masked(username), elapsed(startedAt));
        return null;
      }

      if (!userEnabled(user)) {
        log.warn("ldap auth user disabled username={} elapsedMs={}", masked(username), elapsed(startedAt));
        return null;
      }

      String userDn = user.getNameInNamespace();
      close(context(userDn, password));
      Attributes attributes = user.getAttributes();
      String resolvedUsername = first(attributes, properties.getUsernameAttribute(), username.trim());
      String email = first(attributes, properties.getEmailAttribute(), null);
      String displayName = first(attributes, properties.getDisplayNameAttribute(), null);
      log.info("ldap auth succeeded username={} elapsedMs={}", masked(resolvedUsername), elapsed(startedAt));
      return new LdapLoginResponse(true, resolvedUsername, email, displayName);
    } catch (Exception error) {
      log.warn("ldap auth failed username={} server={} elapsedMs={} errorType={} errorMessage={}",
          masked(username),
          ldapUrl(),
          elapsed(startedAt),
          error.getClass().getSimpleName(),
          error.getMessage());
      return null;
    } finally {
      close(serviceContext);
    }
  }

  private SearchResult searchUser(DirContext context, String username) throws Exception {
    SearchControls controls = new SearchControls();
    controls.setSearchScope(scope());
    controls.setCountLimit(2);
    controls.setReturningAttributes(new String[] {
        properties.getUsernameAttribute(),
        properties.getEmailAttribute(),
        properties.getDisplayNameAttribute(),
        properties.getUserStatusAttribute()
    });
    for (String candidate : candidates(username)) {
      NamingEnumeration<SearchResult> results = context.search(
          properties.getUserSearchBase(),
          filter(candidate),
          controls);
      SearchResult result = results.hasMore() ? results.next() : null;
      if (results.hasMore()) return null;
      if (result != null) return result;
    }
    return null;
  }

  private DirContext context(String principal, String credentials) throws Exception {
    Hashtable<String, String> environment = new Hashtable<String, String>();
    environment.put(Context.INITIAL_CONTEXT_FACTORY, "com.sun.jndi.ldap.LdapCtxFactory");
    environment.put(Context.PROVIDER_URL, ldapUrl());
    environment.put("com.sun.jndi.ldap.connect.timeout", String.valueOf(properties.getTimeout()));
    environment.put("com.sun.jndi.ldap.read.timeout", String.valueOf(properties.getTimeout()));
    if (!blank(principal)) {
      environment.put(Context.SECURITY_AUTHENTICATION, "simple");
      environment.put(Context.SECURITY_PRINCIPAL, principal);
      environment.put(Context.SECURITY_CREDENTIALS, credentials == null ? "" : credentials);
    }
    return new InitialDirContext(environment);
  }

  private String ldapUrl() {
    if (!properties.isUseSsl() || properties.getServerUri() == null || !properties.getServerUri().startsWith("ldap://")) {
      return properties.getServerUri();
    }
    return "ldaps://" + properties.getServerUri().substring("ldap://".length());
  }

  private String filter(String username) {
    String escaped = escape(username);
    return properties.getUserSearchFilter()
        .replace("{username}", escaped)
        .replace("{{username}}", escaped)
        .replace("{email}", escaped)
        .replace("{{email}}", escaped);
  }

  private String[] candidates(String username) {
    if (username.contains("@") || blank(properties.getBindDn()) || !properties.getBindDn().contains("@")) {
      return new String[] { username };
    }
    String domain = properties.getBindDn().substring(properties.getBindDn().lastIndexOf("@") + 1).trim();
    if (blank(domain)) return new String[] { username };
    return new String[] { username, username + "@" + domain };
  }

  private int scope() {
    if ("base".equalsIgnoreCase(properties.getSearchScope())) return SearchControls.OBJECT_SCOPE;
    if ("one".equalsIgnoreCase(properties.getSearchScope())) return SearchControls.ONELEVEL_SCOPE;
    return SearchControls.SUBTREE_SCOPE;
  }

  private boolean userEnabled(SearchResult user) throws Exception {
    if (blank(properties.getUserStatusAttribute())) return true;
    Attribute attribute = user.getAttributes().get(properties.getUserStatusAttribute());
    if (attribute == null || attribute.get() == null) return true;
    int value = Integer.parseInt(String.valueOf(attribute.get()));
    return (value & 2) == 0;
  }

  private String first(Attributes attributes, String name, String fallback) throws Exception {
    if (blank(name)) return fallback;
    Attribute attribute = attributes.get(name);
    if (attribute == null || attribute.get() == null) return fallback;
    return String.valueOf(attribute.get());
  }

  private String escape(String input) {
    StringBuilder result = new StringBuilder();
    for (int i = 0; i < input.length(); i++) {
      char value = input.charAt(i);
      if (value == '\0') result.append("\\00");
      else if (value == '(' || value == ')' || value == '*' || value == '\\') {
        result.append('\\');
        result.append(String.format("%02x", (int) value));
      } else {
        result.append(value);
      }
    }
    return result.toString();
  }

  private String masked(String input) {
    if (input == null || input.trim().isEmpty()) return "(empty)";
    String value = input.trim();
    if (value.length() <= 2) return value.substring(0, 1) + "***";
    return value.substring(0, 2) + "***";
  }

  private long elapsed(long startedAt) {
    return System.currentTimeMillis() - startedAt;
  }

  private boolean blank(String input) {
    return input == null || input.trim().isEmpty();
  }

  private void close(DirContext context) {
    if (context == null) return;
    try {
      context.close();
    } catch (Exception ignored) {
    }
  }
}
