package com.opencode.analytics.codeusage.controller;

import com.opencode.analytics.codeusage.dto.CodeUsageEventRequest;
import com.opencode.analytics.codeusage.dto.UserUsageSummary;
import com.opencode.analytics.codeusage.service.CodeUsageService;
import javax.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class CodeUsageController {
  private static final Logger log = LoggerFactory.getLogger(CodeUsageController.class);

  private final CodeUsageService service;

  public CodeUsageController(CodeUsageService service) {
    this.service = service;
  }

  @GetMapping("/health")
  public Map<String, Boolean> health() {
    return Collections.singletonMap("ok", true);
  }

  @PostMapping("/api/opencode/code-usage/events")
  public Map<String, Object> events(@Valid @RequestBody CodeUsageEventRequest request) {
    log.info("received code usage event eventId={} eventType={} username={} authType={} client={} sessionId={} files={}",
        request.getEventId(),
        request.getEventType(),
        request.getUsername(),
        request.getAuthType(),
        request.getClient(),
        request.getSessionId(),
        request.getFiles() == null ? 0 : request.getFiles().size());
    Map<String, Object> result = new HashMap<String, Object>();
    result.put("ok", true);
    result.put("inserted", service.record(request));
    return result;
  }

  @GetMapping("/api/opencode/code-usage/summary")
  public Map<String, List<UserUsageSummary>> summary(
      @RequestParam(required = false) String from,
      @RequestParam(required = false) String to
  ) {
    log.info("query code usage summary from={} to={}", from, to);
    return Collections.singletonMap("data", service.summary(from, to));
  }

  @GetMapping("/api/opencode/code-usage/export.csv")
  public ResponseEntity<byte[]> exportCsv(
      @RequestParam(required = false) String from,
      @RequestParam(required = false) String to
  ) {
    log.info("export code usage csv from={} to={}", from, to);
    return ResponseEntity.ok()
        .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
            .filename("opencode-code-usage.csv")
            .build()
            .toString())
        .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
        .body(service.exportCsv(from, to).getBytes(StandardCharsets.UTF_8));
  }
}
