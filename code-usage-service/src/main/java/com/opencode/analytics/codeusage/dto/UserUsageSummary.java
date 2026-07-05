package com.opencode.analytics.codeusage.dto;

public class UserUsageSummary {
  private final String username;
  private final String eventType;
  private final long events;
  private final long files;
  private final long additions;
  private final long deletions;
  private final long generatedLines;

  public UserUsageSummary(String username, String eventType, long events, long files, long additions,
      long deletions, long generatedLines) {
    this.username = username;
    this.eventType = eventType;
    this.events = events;
    this.files = files;
    this.additions = additions;
    this.deletions = deletions;
    this.generatedLines = generatedLines;
  }

  public UserUsageSummary(String username, String eventType, Long events, Long files, Long additions,
      Long deletions, Long generatedLines) {
    this(username, eventType, valueOrZero(events), valueOrZero(files), valueOrZero(additions),
        valueOrZero(deletions), valueOrZero(generatedLines));
  }

  private static long valueOrZero(Long value) {
    return value == null ? 0L : value.longValue();
  }

  public String getUsername() { return username; }
  public String getEventType() { return eventType; }
  public long getEvents() { return events; }
  public long getFiles() { return files; }
  public long getAdditions() { return additions; }
  public long getDeletions() { return deletions; }
  public long getGeneratedLines() { return generatedLines; }
}
