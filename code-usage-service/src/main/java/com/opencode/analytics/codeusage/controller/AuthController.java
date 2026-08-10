package com.opencode.analytics.codeusage.controller;

import com.opencode.analytics.codeusage.dto.LdapLoginRequest;
import com.opencode.analytics.codeusage.dto.LdapLoginResponse;
import com.opencode.analytics.codeusage.service.LdapAuthService;
import javax.validation.Valid;
import java.util.Collections;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class AuthController {
  private final LdapAuthService service;

  public AuthController(LdapAuthService service) {
    this.service = service;
  }

  @PostMapping("/api/opencode/auth/ldap-login")
  public ResponseEntity<?> ldapLogin(@Valid @RequestBody LdapLoginRequest request) {
    LdapLoginResponse response = service.login(request.getUsername(), request.getPassword());
    if (response == null) {
      Map<String, String> body = Collections.singletonMap("message", "Authentication failed");
      return ResponseEntity.status(401).body(body);
    }
    return ResponseEntity.ok(response);
  }
}
