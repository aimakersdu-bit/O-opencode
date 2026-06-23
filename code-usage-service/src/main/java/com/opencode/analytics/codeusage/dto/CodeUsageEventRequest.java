package com.opencode.analytics.codeusage.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;
import javax.validation.Valid;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotNull;

public class CodeUsageEventRequest {
  @JsonProperty("event_id") @NotBlank private String eventId;
  @JsonProperty("event_type") private String eventType;
  @NotBlank private String username;
  @JsonProperty("auth_type") @NotBlank private String authType;
  private String source;
  private String client;
  @JsonProperty("session_id") @NotBlank private String sessionId;
  @JsonProperty("message_id") @NotBlank private String messageId;
  @JsonProperty("part_id") private String partId;
  @JsonProperty("patch_hash") private String patchHash;
  @JsonProperty("project_id") private String projectId;
  private String directory;
  private String provider;
  private String model;
  @Valid @NotNull private List<FileUsage> files;
  private Summary summary;
  @JsonProperty("created_at") @NotNull private Object createdAt;

  public String getEventId() { return eventId; }
  public void setEventId(String eventId) { this.eventId = eventId; }
  public String getEventType() { return eventType; }
  public void setEventType(String eventType) { this.eventType = eventType; }
  public String getUsername() { return username; }
  public void setUsername(String username) { this.username = username; }
  public String getAuthType() { return authType; }
  public void setAuthType(String authType) { this.authType = authType; }
  public String getSource() { return source; }
  public void setSource(String source) { this.source = source; }
  public String getClient() { return client; }
  public void setClient(String client) { this.client = client; }
  public String getSessionId() { return sessionId; }
  public void setSessionId(String sessionId) { this.sessionId = sessionId; }
  public String getMessageId() { return messageId; }
  public void setMessageId(String messageId) { this.messageId = messageId; }
  public String getPartId() { return partId; }
  public void setPartId(String partId) { this.partId = partId; }
  public String getPatchHash() { return patchHash; }
  public void setPatchHash(String patchHash) { this.patchHash = patchHash; }
  public String getProjectId() { return projectId; }
  public void setProjectId(String projectId) { this.projectId = projectId; }
  public String getDirectory() { return directory; }
  public void setDirectory(String directory) { this.directory = directory; }
  public String getProvider() { return provider; }
  public void setProvider(String provider) { this.provider = provider; }
  public String getModel() { return model; }
  public void setModel(String model) { this.model = model; }
  public List<FileUsage> getFiles() { return files; }
  public void setFiles(List<FileUsage> files) { this.files = files; }
  public Summary getSummary() { return summary; }
  public void setSummary(Summary summary) { this.summary = summary; }
  public Object getCreatedAt() { return createdAt; }
  public void setCreatedAt(Object createdAt) { this.createdAt = createdAt; }

  public static class FileUsage {
    @NotBlank private String path;
    private String status;
    private int additions;
    private int deletions;
    @JsonProperty("generated_lines") private Integer generatedLines;

    public String getPath() { return path; }
    public void setPath(String path) { this.path = path; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public int getAdditions() { return additions; }
    public void setAdditions(int additions) { this.additions = additions; }
    public int getDeletions() { return deletions; }
    public void setDeletions(int deletions) { this.deletions = deletions; }
    public Integer getGeneratedLines() { return generatedLines; }
    public void setGeneratedLines(Integer generatedLines) { this.generatedLines = generatedLines; }
  }

  public static class Summary {
    private Integer files;
    private Integer additions;
    private Integer deletions;
    @JsonProperty("generated_lines") private Integer generatedLines;

    public Integer getFiles() { return files; }
    public void setFiles(Integer files) { this.files = files; }
    public Integer getAdditions() { return additions; }
    public void setAdditions(Integer additions) { this.additions = additions; }
    public Integer getDeletions() { return deletions; }
    public void setDeletions(Integer deletions) { this.deletions = deletions; }
    public Integer getGeneratedLines() { return generatedLines; }
    public void setGeneratedLines(Integer generatedLines) { this.generatedLines = generatedLines; }
  }
}
