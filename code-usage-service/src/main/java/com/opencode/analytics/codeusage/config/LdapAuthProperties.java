package com.opencode.analytics.codeusage.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "opencode.auth.ldap")
public class LdapAuthProperties {
  private boolean enabled = true;
  private String serverUri = "ldap://172.19.130.3:389";
  private boolean useSsl = false;
  private String bindDn = "baixin_coder@oa.bx";
  private String bindPassword;
  private String userSearchBase = "OU=中信百信银行,DC=oa,DC=bx";
  private String userSearchFilter = "(&(objectCategory=person)(objectClass=user)(|(userPrincipalName={username})(mail={email})))";
  private String usernameAttribute = "cn";
  private String emailAttribute = "mail";
  private String displayNameAttribute = "displayName";
  private String userStatusAttribute = "userAccountControl";
  private String searchScope = "sub";
  private int timeout = 5000;

  public boolean isEnabled() { return enabled; }
  public void setEnabled(boolean enabled) { this.enabled = enabled; }
  public String getServerUri() { return serverUri; }
  public void setServerUri(String serverUri) { this.serverUri = serverUri; }
  public boolean isUseSsl() { return useSsl; }
  public void setUseSsl(boolean useSsl) { this.useSsl = useSsl; }
  public String getBindDn() { return bindDn; }
  public void setBindDn(String bindDn) { this.bindDn = bindDn; }
  public String getBindPassword() { return bindPassword; }
  public void setBindPassword(String bindPassword) { this.bindPassword = bindPassword; }
  public String getUserSearchBase() { return userSearchBase; }
  public void setUserSearchBase(String userSearchBase) { this.userSearchBase = userSearchBase; }
  public String getUserSearchFilter() { return userSearchFilter; }
  public void setUserSearchFilter(String userSearchFilter) { this.userSearchFilter = userSearchFilter; }
  public String getUsernameAttribute() { return usernameAttribute; }
  public void setUsernameAttribute(String usernameAttribute) { this.usernameAttribute = usernameAttribute; }
  public String getEmailAttribute() { return emailAttribute; }
  public void setEmailAttribute(String emailAttribute) { this.emailAttribute = emailAttribute; }
  public String getDisplayNameAttribute() { return displayNameAttribute; }
  public void setDisplayNameAttribute(String displayNameAttribute) { this.displayNameAttribute = displayNameAttribute; }
  public String getUserStatusAttribute() { return userStatusAttribute; }
  public void setUserStatusAttribute(String userStatusAttribute) { this.userStatusAttribute = userStatusAttribute; }
  public String getSearchScope() { return searchScope; }
  public void setSearchScope(String searchScope) { this.searchScope = searchScope; }
  public int getTimeout() { return timeout; }
  public void setTimeout(int timeout) { this.timeout = timeout; }
}
