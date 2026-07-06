package com.opencode.analytics.codeusage.service;

import com.opencode.analytics.codeusage.dao.CodeUsageMapper;
import com.opencode.analytics.codeusage.dao.model.CodeUsageEventRecord;
import com.opencode.analytics.codeusage.dao.model.CodeUsageFileRecord;
import com.opencode.analytics.codeusage.dto.CodeUsageEventRequest;
import com.opencode.analytics.codeusage.dto.UserUsageSummary;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import org.springframework.dao.DuplicateKeyException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CodeUsageService {
  private static final Logger log = LoggerFactory.getLogger(CodeUsageService.class);

  private final CodeUsageMapper mapper;

  public CodeUsageService(CodeUsageMapper mapper) {
    this.mapper = mapper;
  }

  @Transactional
  public boolean record(CodeUsageEventRequest request) {
    Totals totals = totals(request);
    Timestamp createdAt = Timestamp.from(parseCreatedAt(request.getCreatedAt()));
    try {
      mapper.insertEvent(new CodeUsageEventRecord(
          request.getEventId(),
          blankDefault(request.getEventType(), "applied_code"),
          request.getUsername(),
          request.getAuthType(),
          blankDefault(request.getSource(), "opencode"),
          blankDefault(request.getClient(), "unknown"),
          request.getSessionId(),
          request.getMessageId(),
          request.getPartId(),
          request.getPatchHash(),
          request.getProjectId(),
          request.getDirectory(),
          request.getProvider(),
          request.getModel(),
          request.getSummary() != null && request.getSummary().getFiles() != null ? request.getSummary().getFiles() : totals.files,
          request.getSummary() != null && request.getSummary().getAdditions() != null ? request.getSummary().getAdditions() : totals.additions,
          request.getSummary() != null && request.getSummary().getDeletions() != null ? request.getSummary().getDeletions() : totals.deletions,
          request.getSummary() != null && request.getSummary().getGeneratedLines() != null
              ? request.getSummary().getGeneratedLines()
              : totals.generatedLines,
          createdAt
      ));
    } catch (DuplicateKeyException ignored) {
      log.info("skip duplicate code usage event eventId={} username={} eventType={}",
          request.getEventId(),
          request.getUsername(),
          request.getEventType());
      return false;
    }

    for (CodeUsageEventRequest.FileUsage file : request.getFiles()) {
      mapper.insertFile(new CodeUsageFileRecord(
          request.getEventId(),
          request.getUsername(),
          request.getSessionId(),
          request.getMessageId(),
          file.getPath(),
          extension(file.getPath()),
          blankDefault(file.getStatus(), "modified"),
          file.getAdditions(),
          file.getDeletions(),
          file.getGeneratedLines() == null ? file.getAdditions() : file.getGeneratedLines(),
          createdAt
      ));
    }
    log.info("recorded code usage event eventId={} username={} eventType={} files={} additions={} deletions={} generatedLines={}",
        request.getEventId(),
        request.getUsername(),
        blankDefault(request.getEventType(), "applied_code"),
        totals.files,
        totals.additions,
        totals.deletions,
        totals.generatedLines);
    return true;
  }

  public List<UserUsageSummary> summary(String from, String to) {
    List<UserUsageSummary> rows = mapper.selectSummary(
        Timestamp.from(parseTime(from, Instant.EPOCH)),
        Timestamp.from(parseTime(to, Instant.now()))
    );
    log.info("loaded code usage summary rows={} from={} to={}", rows.size(), from, to);
    return rows;
  }

  public String exportCsv(String from, String to) {
    StringBuilder builder = new StringBuilder("username,event_type,events,files,additions,deletions,generated_lines\n");
    List<UserUsageSummary> rows = summary(from, to);
    for (UserUsageSummary row : rows) {
      builder
          .append(cell(row.getUsername())).append(',')
          .append(cell(row.getEventType())).append(',')
          .append(row.getEvents()).append(',')
          .append(row.getFiles()).append(',')
          .append(row.getAdditions()).append(',')
          .append(row.getDeletions()).append(',')
          .append(row.getGeneratedLines()).append('\n');
    }
    log.info("built code usage csv rows={} from={} to={}", rows.size(), from, to);
    return builder.toString();
  }

  private static Instant parseTime(String value, Instant fallback) {
    if (value == null || value.trim().isEmpty()) return fallback;
    try {
      return Instant.ofEpochMilli(Long.parseLong(value));
    } catch (NumberFormatException ignored) {
      return Instant.parse(value);
    }
  }

  private static Totals totals(CodeUsageEventRequest request) {
    return request.getFiles().stream().reduce(
        new Totals(0, 0, 0, 0),
        (acc, file) -> new Totals(
            acc.files + 1,
            acc.additions + file.getAdditions(),
            acc.deletions + file.getDeletions(),
            acc.generatedLines + (file.getGeneratedLines() == null ? file.getAdditions() : file.getGeneratedLines())
        ),
        (left, right) -> new Totals(
            left.files + right.files,
            left.additions + right.additions,
            left.deletions + right.deletions,
            left.generatedLines + right.generatedLines
        )
    );
  }

  private static Instant parseCreatedAt(Object value) {
    if (value instanceof Number) return Instant.ofEpochMilli(((Number) value).longValue());
    if (value instanceof String) {
      String text = (String) value;
      try {
        return Instant.ofEpochMilli(Long.parseLong(text));
      } catch (NumberFormatException ignored) {
        return Instant.parse(text);
      }
    }
    return Instant.now();
  }

  private static String extension(String path) {
    String name = path.replace("\\", "/");
    int slash = name.lastIndexOf('/');
    if (slash >= 0) name = name.substring(slash + 1);
    int dot = name.lastIndexOf('.');
    if (dot <= 0 || dot == name.length() - 1) return "";
    return name.substring(dot + 1).toLowerCase();
  }

  private static String blankDefault(String value, String fallback) {
    return value == null || value.trim().isEmpty() ? fallback : value;
  }

  private static String cell(String value) {
    if (value == null) return "";
    if (!value.contains(",") && !value.contains("\"") && !value.contains("\n")) return value;
    return "\"" + value.replace("\"", "\"\"") + "\"";
  }

  private static class Totals {
    private final int files;
    private final int additions;
    private final int deletions;
    private final int generatedLines;

    private Totals(int files, int additions, int deletions, int generatedLines) {
      this.files = files;
      this.additions = additions;
      this.deletions = deletions;
      this.generatedLines = generatedLines;
    }
  }
}
