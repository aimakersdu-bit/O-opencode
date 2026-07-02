package com.opencode.analytics.codeusage.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "opencode.code-usage")
public class CodeUsageProperties {
  private String token;

  public String getToken() { return token; }
  public void setToken(String token) { this.token = token; }
  public boolean tokenEnabled() { return token != null && !token.trim().isEmpty(); }
}
