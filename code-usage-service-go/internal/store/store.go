package store

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"

	"opencode-code-usage-service-go/internal/model"
)

type Store struct {
	db *sql.DB
}

func New(db *sql.DB) Store {
	return Store{db: db}
}

func (s Store) Migrate(ctx context.Context) error {
	statements := []string{
		`CREATE TABLE IF NOT EXISTS opencode_code_usage_event (
			id BIGINT PRIMARY KEY AUTO_INCREMENT,
			event_id VARCHAR(255) NOT NULL,
			event_type VARCHAR(50) NOT NULL DEFAULT 'applied_code',
			username VARCHAR(255) NOT NULL,
			auth_type VARCHAR(50) NOT NULL,
			source VARCHAR(50),
			client VARCHAR(50),
			session_id VARCHAR(255) NOT NULL,
			message_id VARCHAR(255) NOT NULL,
			part_id VARCHAR(255),
			patch_hash VARCHAR(255),
			project_id VARCHAR(255),
			directory TEXT,
			provider VARCHAR(255),
			model VARCHAR(255),
			files_count INT NOT NULL DEFAULT 0,
			additions INT NOT NULL DEFAULT 0,
			deletions INT NOT NULL DEFAULT 0,
			generated_lines INT NOT NULL DEFAULT 0,
			created_at DATETIME(3) NOT NULL,
			received_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
			UNIQUE KEY uk_code_usage_event_id (event_id),
			KEY idx_code_usage_event_username_created (username, created_at),
			KEY idx_code_usage_event_created (created_at)
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
		`CREATE TABLE IF NOT EXISTS opencode_code_usage_file (
			id BIGINT PRIMARY KEY AUTO_INCREMENT,
			event_id VARCHAR(255) NOT NULL,
			username VARCHAR(255) NOT NULL,
			session_id VARCHAR(255) NOT NULL,
			message_id VARCHAR(255) NOT NULL,
			file_path TEXT NOT NULL,
			file_ext VARCHAR(50),
			status VARCHAR(50),
			additions INT NOT NULL DEFAULT 0,
			deletions INT NOT NULL DEFAULT 0,
			generated_lines INT NOT NULL DEFAULT 0,
			created_at DATETIME(3) NOT NULL,
			KEY idx_code_usage_file_event_id (event_id),
			KEY idx_code_usage_file_username_created (username, created_at)
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
	}
	for _, statement := range statements {
		if _, err := s.db.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}

func (s Store) Record(ctx context.Context, event model.NormalizedEvent) (bool, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	inserted, err := insertEvent(ctx, tx, event)
	if err != nil {
		_ = tx.Rollback()
		return false, err
	}
	if !inserted {
		_ = tx.Rollback()
		return false, nil
	}
	for _, file := range event.Event.Files {
		if err := insertFile(ctx, tx, event.Event, file, event.CreatedAt); err != nil {
			_ = tx.Rollback()
			return false, err
		}
	}
	return true, tx.Commit()
}

func (s Store) Summary(ctx context.Context, from time.Time, to time.Time) ([]model.UserUsageSummary, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT
		username,
		event_type,
		COUNT(*) AS events,
		COALESCE(SUM(files_count), 0) AS files,
		COALESCE(SUM(additions), 0) AS additions,
		COALESCE(SUM(deletions), 0) AS deletions,
		COALESCE(SUM(generated_lines), 0) AS generated_lines
		FROM opencode_code_usage_event
		WHERE created_at >= ? AND created_at < ?
		GROUP BY username, event_type
		ORDER BY generated_lines DESC`, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []model.UserUsageSummary
	for rows.Next() {
		var row model.UserUsageSummary
		if err := rows.Scan(&row.Username, &row.EventType, &row.Events, &row.Files, &row.Additions, &row.Deletions, &row.GeneratedLines); err != nil {
			return nil, err
		}
		result = append(result, row)
	}
	return result, rows.Err()
}

func insertEvent(ctx context.Context, tx *sql.Tx, event model.NormalizedEvent) (bool, error) {
	_, err := tx.ExecContext(ctx, `INSERT INTO opencode_code_usage_event (
		event_id, event_type, username, auth_type, source, client, session_id, message_id, part_id, patch_hash,
		project_id, directory, provider, model, files_count, additions, deletions, generated_lines, created_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		event.Event.EventID,
		blankDefault(event.Event.EventType, "applied_code"),
		event.Event.Username,
		event.Event.AuthType,
		blankDefault(event.Event.Source, "opencode"),
		blankDefault(event.Event.Client, "unknown"),
		event.Event.SessionID,
		event.Event.MessageID,
		nullString(event.Event.PartID),
		nullString(event.Event.PatchHash),
		nullString(event.Event.ProjectID),
		nullString(event.Event.Directory),
		nullString(event.Event.Provider),
		nullString(event.Event.Model),
		summaryValue(event.Event.Summary, event.Totals, "files"),
		summaryValue(event.Event.Summary, event.Totals, "additions"),
		summaryValue(event.Event.Summary, event.Totals, "deletions"),
		summaryValue(event.Event.Summary, event.Totals, "generated_lines"),
		event.CreatedAt)
	if err == nil {
		return true, nil
	}
	var mysqlErr *mysql.MySQLError
	if errors.As(err, &mysqlErr) && mysqlErr.Number == 1062 {
		return false, nil
	}
	return false, err
}

func insertFile(ctx context.Context, tx *sql.Tx, event model.CodeUsageEventRequest, file model.FileUsage, createdAt time.Time) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO opencode_code_usage_file (
		event_id, username, session_id, message_id, file_path, file_ext, status,
		additions, deletions, generated_lines, created_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		event.EventID,
		event.Username,
		event.SessionID,
		event.MessageID,
		file.Path,
		extension(file.Path),
		blankDefault(file.Status, "modified"),
		file.Additions,
		file.Deletions,
		generatedLines(file),
		createdAt)
	return err
}

func summaryValue(summary *model.Summary, totals model.Totals, key string) int {
	if summary == nil {
		return totalValue(totals, key)
	}
	if key == "files" && summary.Files != nil {
		return *summary.Files
	}
	if key == "additions" && summary.Additions != nil {
		return *summary.Additions
	}
	if key == "deletions" && summary.Deletions != nil {
		return *summary.Deletions
	}
	if key == "generated_lines" && summary.GeneratedLines != nil {
		return *summary.GeneratedLines
	}
	return totalValue(totals, key)
}

func totalValue(totals model.Totals, key string) int {
	if key == "files" {
		return totals.Files
	}
	if key == "additions" {
		return totals.Additions
	}
	if key == "deletions" {
		return totals.Deletions
	}
	return totals.GeneratedLines
}

func generatedLines(file model.FileUsage) int {
	if file.GeneratedLines != nil {
		return *file.GeneratedLines
	}
	return file.Additions
}

func extension(value string) string {
	name := filepath.Base(strings.ReplaceAll(value, "\\", "/"))
	ext := strings.TrimPrefix(filepath.Ext(name), ".")
	return strings.ToLower(ext)
}

func blankDefault(value string, fallback string) string {
	if strings.TrimSpace(value) == "" {
		return fallback
	}
	return value
}

func nullString(value string) sql.NullString {
	return sql.NullString{String: value, Valid: strings.TrimSpace(value) != ""}
}
