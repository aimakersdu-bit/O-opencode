package com.opencode.analytics.codeusage.dto;

public class LdapLoginResponse {
  private boolean authenticated;
  private String username;
  private String email;
  private String displayName;

  public LdapLoginResponse() {}

  public LdapLoginResponse(boolean authenticated, String username, String email, String displayName) {
    this.authenticated = authenticated;
    this.username = username;
    this.email = email;
    this.displayName = displayName;
  }

  public boolean isAuthenticated() { return authenticated; }
  public void setAuthenticated(boolean authenticated) { this.authenticated = authenticated; }
  public String getUsername() { return username; }
  public void setUsername(String username) { this.username = username; }
  public String getEmail() { return email; }
  public void setEmail(String email) { this.email = email; }
  public String getDisplayName() { return displayName; }
  public void setDisplayName(String displayName) { this.displayName = displayName; }
}
