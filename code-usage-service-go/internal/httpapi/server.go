package httpapi

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"opencode-code-usage-service-go/internal/ldapauth"
	"opencode-code-usage-service-go/internal/model"
	"opencode-code-usage-service-go/internal/store"
)

type Server struct {
	store store.Store
	ldap  ldapauth.Service
	token string
	mux   *http.ServeMux
}

func New(store store.Store, ldap ldapauth.Service, token string) *Server {
	server := &Server{
		store: store,
		ldap:  ldap,
		token: token,
		mux:   http.NewServeMux(),
	}
	server.routes()
	return server
}

func (s *Server) Handler() http.Handler {
	return s.logRequests(s.authorize(s.mux))
}

func (s *Server) routes() {
	s.mux.HandleFunc("/", s.home)
	s.mux.HandleFunc("/health", s.health)
	s.mux.HandleFunc("/api/opencode/auth/ldap-login", s.ldapLogin)
	s.mux.HandleFunc("/api/opencode/code-usage/events", s.events)
	s.mux.HandleFunc("/api/opencode/code-usage/summary", s.summary)
	s.mux.HandleFunc("/api/opencode/code-usage/export.csv", s.exportCSV)
}

func (s *Server) authorize(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s.token == "" || r.URL.Path == "/" || r.URL.Path == "/health" || r.URL.Path == "/api/opencode/auth/ldap-login" {
			next.ServeHTTP(w, r)
			return
		}
		if r.Header.Get("Authorization") == "Bearer "+s.token {
			next.ServeHTTP(w, r)
			return
		}
		log.Printf("unauthorized code usage request method=%s uri=%s remoteAddr=%s", r.Method, r.URL.Path, r.RemoteAddr)
		writeJSON(w, http.StatusUnauthorized, map[string]string{"message": "Unauthorized"})
	})
}

func (s *Server) logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		startedAt := time.Now()
		recorder := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(recorder, r)
		log.Printf("http request method=%s path=%s status=%d remoteAddr=%s elapsedMs=%d",
			r.Method,
			r.URL.Path,
			recorder.status,
			r.RemoteAddr,
			time.Since(startedAt).Milliseconds(),
		)
	})
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(status int) {
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

func (s *Server) home(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	if r.Method != http.MethodGet {
		methodNotAllowed(w)
		return
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = w.Write([]byte("欢迎访问统计服务~"))
}

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) ldapLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w)
		return
	}
	var request model.LdapLoginRequest
	if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
		log.Printf("ldap login request invalid remoteAddr=%s error=%v", r.RemoteAddr, err)
		writeJSON(w, http.StatusBadRequest, map[string]string{"message": "Invalid request"})
		return
	}
	startedAt := time.Now()
	log.Printf("ldap login request username=%s remoteAddr=%s", mask(request.Username), r.RemoteAddr)
	response, err := s.ldap.Login(request.Username, request.Password)
	if err != nil || response == nil {
		log.Printf("ldap login response username=%s status=401 elapsedMs=%d", mask(request.Username), time.Since(startedAt).Milliseconds())
		writeJSON(w, http.StatusUnauthorized, map[string]string{"message": "Authentication failed"})
		return
	}
	log.Printf("ldap login response username=%s resolvedUsername=%s status=200 elapsedMs=%d",
		mask(request.Username),
		mask(response.Username),
		time.Since(startedAt).Milliseconds(),
	)
	writeJSON(w, http.StatusOK, response)
}

func (s *Server) events(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		methodNotAllowed(w)
		return
	}
	var request model.CodeUsageEventRequest
	if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
		log.Printf("code usage event invalid remoteAddr=%s error=%v", r.RemoteAddr, err)
		writeJSON(w, http.StatusBadRequest, map[string]string{"message": "Invalid request"})
		return
	}
	event, err := normalize(request)
	if err != nil {
		log.Printf("code usage event rejected eventId=%s username=%s reason=%v", request.EventID, request.Username, err)
		writeJSON(w, http.StatusBadRequest, map[string]string{"message": err.Error()})
		return
	}
	log.Printf("received code usage event eventId=%s eventType=%s username=%s authType=%s client=%s sessionId=%s files=%d",
		request.EventID, request.EventType, request.Username, request.AuthType, request.Client, request.SessionID, len(request.Files))
	inserted, err := s.store.Record(r.Context(), event)
	if err != nil {
		log.Printf("record code usage failed eventId=%s username=%s error=%v", request.EventID, request.Username, err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"message": "Internal server error"})
		return
	}
	log.Printf("record code usage succeeded eventId=%s username=%s inserted=%t files=%d generatedLines=%d additions=%d deletions=%d",
		request.EventID,
		request.Username,
		inserted,
		event.Totals.Files,
		event.Totals.GeneratedLines,
		event.Totals.Additions,
		event.Totals.Deletions,
	)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "inserted": inserted})
}

func (s *Server) summary(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w)
		return
	}
	rows, err := s.summaryRows(r.Context(), r)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"message": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": rows})
}

func (s *Server) exportCSV(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		methodNotAllowed(w)
		return
	}
	rows, err := s.summaryRows(r.Context(), r)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"message": err.Error()})
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="opencode-code-usage.csv"`)
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	writer := csv.NewWriter(w)
	_ = writer.Write([]string{"username", "event_type", "events", "files", "additions", "deletions", "generated_lines"})
	for _, row := range rows {
		_ = writer.Write([]string{
			row.Username,
			row.EventType,
			strconv.FormatInt(row.Events, 10),
			strconv.FormatInt(row.Files, 10),
			strconv.FormatInt(row.Additions, 10),
			strconv.FormatInt(row.Deletions, 10),
			strconv.FormatInt(row.GeneratedLines, 10),
		})
	}
	writer.Flush()
}

func (s *Server) summaryRows(ctx context.Context, r *http.Request) ([]model.UserUsageSummary, error) {
	from, err := parseTime(r.URL.Query().Get("from"), time.Unix(0, 0))
	if err != nil {
		return nil, err
	}
	to, err := parseTime(r.URL.Query().Get("to"), time.Now())
	if err != nil {
		return nil, err
	}
	log.Printf("query code usage summary from=%s to=%s", from.Format(time.RFC3339), to.Format(time.RFC3339))
	return s.store.Summary(ctx, from, to)
}

func normalize(request model.CodeUsageEventRequest) (model.NormalizedEvent, error) {
	if strings.TrimSpace(request.EventID) == "" ||
		strings.TrimSpace(request.Username) == "" ||
		strings.TrimSpace(request.AuthType) == "" ||
		strings.TrimSpace(request.SessionID) == "" ||
		strings.TrimSpace(request.MessageID) == "" ||
		request.Files == nil ||
		request.CreatedAt == nil {
		return model.NormalizedEvent{}, errInvalidRequiredFields
	}
	for _, file := range request.Files {
		if strings.TrimSpace(file.Path) == "" {
			return model.NormalizedEvent{}, errInvalidRequiredFields
		}
	}
	createdAt, err := parseCreatedAt(request.CreatedAt)
	if err != nil {
		return model.NormalizedEvent{}, err
	}
	totals := model.Totals{}
	for _, file := range request.Files {
		totals.Files++
		totals.Additions += file.Additions
		totals.Deletions += file.Deletions
		if file.GeneratedLines == nil {
			totals.GeneratedLines += file.Additions
			continue
		}
		totals.GeneratedLines += *file.GeneratedLines
	}
	return model.NormalizedEvent{Event: request, Totals: totals, CreatedAt: createdAt}, nil
}

var errInvalidRequiredFields = validationError("missing required fields")

type validationError string

func (e validationError) Error() string {
	return string(e)
}

func mask(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return "(empty)"
	}
	runes := []rune(value)
	if len(runes) <= 2 {
		return string(runes[:1]) + "***"
	}
	return string(runes[:2]) + "***"
}

func parseCreatedAt(value any) (time.Time, error) {
	if number, ok := value.(float64); ok {
		return time.UnixMilli(int64(number)), nil
	}
	if text, ok := value.(string); ok {
		return parseTime(text, time.Now())
	}
	return time.Now(), nil
}

func parseTime(value string, fallback time.Time) (time.Time, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return fallback, nil
	}
	if number, err := strconv.ParseInt(value, 10, 64); err == nil {
		return time.UnixMilli(number), nil
	}
	return time.Parse(time.RFC3339, value)
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func methodNotAllowed(w http.ResponseWriter) {
	writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"message": "Method not allowed"})
}
