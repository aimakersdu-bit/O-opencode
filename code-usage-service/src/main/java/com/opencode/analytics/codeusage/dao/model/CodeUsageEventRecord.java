package com.opencode.analytics.codeusage.dao.model;

import java.sql.Timestamp;

public class CodeUsageEventRecord {
  private final String eventId, eventType, username, authType, source, client, sessionId, messageId, partId;
  private final String patchHash, projectId, directory, provider, model;
  private final int filesCount, additions, deletions, generatedLines;
  private final Timestamp createdAt;

  public CodeUsageEventRecord(String eventId, String eventType, String username, String authType, String source,
      String client, String sessionId, String messageId, String partId, String patchHash, String projectId,
      String directory, String provider, String model, int filesCount, int additions, int deletions,
      int generatedLines, Timestamp createdAt) {
    this.eventId = eventId; this.eventType = eventType; this.username = username; this.authType = authType;
    this.source = source; this.client = client; this.sessionId = sessionId; this.messageId = messageId;
    this.partId = partId; this.patchHash = patchHash; this.projectId = projectId; this.directory = directory;
    this.provider = provider; this.model = model; this.filesCount = filesCount; this.additions = additions;
    this.deletions = deletions; this.generatedLines = generatedLines; this.createdAt = createdAt;
  }

  public String getEventId() { return eventId; }
  public String getEventType() { return eventType; }
  public String getUsername() { return username; }
  public String getAuthType() { return authType; }
  public String getSource() { return source; }
  public String getClient() { return client; }
  public String getSessionId() { return sessionId; }
  public String getMessageId() { return messageId; }
  public String getPartId() { return partId; }
  public String getPatchHash() { return patchHash; }
  public String getProjectId() { return projectId; }
  public String getDirectory() { return directory; }
  public String getProvider() { return provider; }
  public String getModel() { return model; }
  public int getFilesCount() { return filesCount; }
  public int getAdditions() { return additions; }
  public int getDeletions() { return deletions; }
  public int getGeneratedLines() { return generatedLines; }
  public Timestamp getCreatedAt() { return createdAt; }
}
