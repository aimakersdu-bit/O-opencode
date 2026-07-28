package model

import "time"

type CodeUsageEventRequest struct {
	EventID   string      `json:"event_id"`
	EventType string      `json:"event_type"`
	Username  string      `json:"username"`
	AuthType  string      `json:"auth_type"`
	Source    string      `json:"source"`
	Client    string      `json:"client"`
	SessionID string      `json:"session_id"`
	MessageID string      `json:"message_id"`
	PartID    string      `json:"part_id"`
	PatchHash string      `json:"patch_hash"`
	ProjectID string      `json:"project_id"`
	Directory string      `json:"directory"`
	Provider  string      `json:"provider"`
	Model     string      `json:"model"`
	Files     []FileUsage `json:"files"`
	Summary   *Summary    `json:"summary"`
	CreatedAt any         `json:"created_at"`
}

type FileUsage struct {
	Path           string `json:"path"`
	Status         string `json:"status"`
	Additions      int    `json:"additions"`
	Deletions      int    `json:"deletions"`
	GeneratedLines *int   `json:"generated_lines"`
}

type Summary struct {
	Files          *int `json:"files"`
	Additions      *int `json:"additions"`
	Deletions      *int `json:"deletions"`
	GeneratedLines *int `json:"generated_lines"`
}

type UserUsageSummary struct {
	Username       string `json:"username"`
	EventType      string `json:"eventType"`
	Events         int64  `json:"events"`
	Files          int64  `json:"files"`
	Additions      int64  `json:"additions"`
	Deletions      int64  `json:"deletions"`
	GeneratedLines int64  `json:"generatedLines"`
}

type LdapLoginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type LdapLoginResponse struct {
	Authenticated bool   `json:"authenticated"`
	Username      string `json:"username"`
	Email         string `json:"email,omitempty"`
	DisplayName   string `json:"displayName,omitempty"`
}

type Totals struct {
	Files          int
	Additions      int
	Deletions      int
	GeneratedLines int
}

type NormalizedEvent struct {
	Event     CodeUsageEventRequest
	Totals    Totals
	CreatedAt time.Time
}
