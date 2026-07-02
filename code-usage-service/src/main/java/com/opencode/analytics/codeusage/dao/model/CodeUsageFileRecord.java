package com.opencode.analytics.codeusage.dao.model;

import java.sql.Timestamp;

public class CodeUsageFileRecord {
  private final String eventId, username, sessionId, messageId, filePath, fileExt, status;
  private final int additions, deletions, generatedLines;
  private final Timestamp createdAt;

  public CodeUsageFileRecord(String eventId, String username, String sessionId, String messageId, String filePath,
      String fileExt, String status, int additions, int deletions, int generatedLines, Timestamp createdAt) {
    this.eventId = eventId; this.username = username; this.sessionId = sessionId; this.messageId = messageId;
    this.filePath = filePath; this.fileExt = fileExt; this.status = status; this.additions = additions;
    this.deletions = deletions; this.generatedLines = generatedLines; this.createdAt = createdAt;
  }

  public String getEventId() { return eventId; }
  public String getUsername() { return username; }
  public String getSessionId() { return sessionId; }
  public String getMessageId() { return messageId; }
  public String getFilePath() { return filePath; }
  public String getFileExt() { return fileExt; }
  public String getStatus() { return status; }
  public int getAdditions() { return additions; }
  public int getDeletions() { return deletions; }
  public int getGeneratedLines() { return generatedLines; }
  public Timestamp getCreatedAt() { return createdAt; }
}
