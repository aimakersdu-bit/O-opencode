package com.opencode.analytics.codeusage.config;

import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
@EnableConfigurationProperties(CodeUsageProperties.class)
public class SecurityConfig implements WebMvcConfigurer {
  private static final Logger log = LoggerFactory.getLogger(SecurityConfig.class);

  private final CodeUsageProperties properties;

  public SecurityConfig(CodeUsageProperties properties) {
    this.properties = properties;
  }

  @Override
  public void addInterceptors(InterceptorRegistry registry) {
    registry.addInterceptor(new HandlerInterceptor() {
      @Override
      public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler)
          throws Exception {
        if (!properties.tokenEnabled()
            || request.getRequestURI().equals("/health")
            || request.getRequestURI().equals("/api/opencode/auth/ldap-login")) return true;
        if (("Bearer " + properties.getToken()).equals(request.getHeader("Authorization"))) return true;
        log.warn("unauthorized code usage request method={} uri={} remoteAddr={}",
            request.getMethod(),
            request.getRequestURI(),
            request.getRemoteAddr());
        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        response.setContentType("application/json");
        response.getWriter().write("{\"message\":\"Unauthorized\"}");
        return false;
      }
    });
  }
}
