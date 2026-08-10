package ldapauth

import (
	"fmt"
	"log"
	"net"
	"strconv"
	"strings"
	"time"

	"github.com/go-ldap/ldap/v3"

	"opencode-code-usage-service-go/internal/config"
	"opencode-code-usage-service-go/internal/model"
)

type Service struct {
	config config.LDAPConfig
}

func New(config config.LDAPConfig) Service {
	return Service{config: config}
}

func (s Service) Login(username string, password string) (*model.LdapLoginResponse, error) {
	if !s.config.Enabled || strings.TrimSpace(username) == "" || strings.TrimSpace(password) == "" {
		return nil, nil
	}
	startedAt := time.Now()
	conn, err := s.dial()
	if err != nil {
		log.Printf("ldap auth failed username=%s server=%s elapsedMs=%d error=%v", mask(username), s.serverURI(), time.Since(startedAt).Milliseconds(), err)
		return nil, nil
	}
	defer conn.Close()
	if err := conn.Bind(s.config.BindDN, s.config.BindPassword); err != nil {
		log.Printf("ldap service bind failed username=%s server=%s elapsedMs=%d error=%v", mask(username), s.serverURI(), time.Since(startedAt).Milliseconds(), err)
		return nil, nil
	}
	entry, err := s.searchUser(conn, strings.TrimSpace(username))
	if err != nil {
		log.Printf("ldap auth failed username=%s server=%s elapsedMs=%d error=%v", mask(username), s.serverURI(), time.Since(startedAt).Milliseconds(), err)
		return nil, nil
	}
	if entry == nil {
		log.Printf("ldap auth user not found username=%s elapsedMs=%d", mask(username), time.Since(startedAt).Milliseconds())
		return nil, nil
	}
	if !s.userEnabled(entry) {
		log.Printf("ldap auth user disabled username=%s elapsedMs=%d", mask(username), time.Since(startedAt).Milliseconds())
		return nil, nil
	}
	if err := conn.Bind(entry.DN, password); err != nil {
		log.Printf("ldap user bind failed username=%s elapsedMs=%d error=%v", mask(username), time.Since(startedAt).Milliseconds(), err)
		return nil, nil
	}
	resolvedUsername := first(entry, s.config.UsernameAttribute, username)
	log.Printf("ldap auth succeeded username=%s elapsedMs=%d", mask(resolvedUsername), time.Since(startedAt).Milliseconds())
	return &model.LdapLoginResponse{
		Authenticated: true,
		Username:      resolvedUsername,
		Email:         first(entry, s.config.EmailAttribute, ""),
		DisplayName:   first(entry, s.config.DisplayNameAttribute, ""),
	}, nil
}

func (s Service) searchUser(conn *ldap.Conn, username string) (*ldap.Entry, error) {
	for _, candidate := range s.candidates(username) {
		request := ldap.NewSearchRequest(
			s.config.UserSearchBase,
			s.scope(),
			ldap.NeverDerefAliases,
			2,
			s.config.TimeoutMS/1000,
			false,
			s.filter(candidate),
			[]string{s.config.UsernameAttribute, s.config.EmailAttribute, s.config.DisplayNameAttribute, s.config.UserStatusAttribute},
			nil,
		)
		result, err := conn.Search(request)
		if err != nil {
			return nil, err
		}
		if len(result.Entries) > 1 {
			return nil, fmt.Errorf("ldap search returned multiple users")
		}
		if len(result.Entries) == 1 {
			return result.Entries[0], nil
		}
	}
	return nil, nil
}

func (s Service) dial() (*ldap.Conn, error) {
	timeout := time.Duration(s.config.TimeoutMS) * time.Millisecond
	return ldap.DialURL(s.serverURI(), ldap.DialWithDialer(&net.Dialer{Timeout: timeout}))
}

func (s Service) serverURI() string {
	if !s.config.UseSSL || !strings.HasPrefix(s.config.ServerURI, "ldap://") {
		return s.config.ServerURI
	}
	return "ldaps://" + strings.TrimPrefix(s.config.ServerURI, "ldap://")
}

func (s Service) filter(username string) string {
	escaped := ldap.EscapeFilter(username)
	filter := strings.ReplaceAll(s.config.UserSearchFilter, "{username}", escaped)
	filter = strings.ReplaceAll(filter, "{{username}}", escaped)
	filter = strings.ReplaceAll(filter, "{email}", escaped)
	return strings.ReplaceAll(filter, "{{email}}", escaped)
}

func (s Service) candidates(username string) []string {
	if strings.Contains(username, "@") || !strings.Contains(s.config.BindDN, "@") {
		return []string{username}
	}
	domain := strings.TrimSpace(s.config.BindDN[strings.LastIndex(s.config.BindDN, "@")+1:])
	if domain == "" {
		return []string{username}
	}
	return []string{username, username + "@" + domain}
}

func (s Service) scope() int {
	if strings.EqualFold(s.config.SearchScope, "base") {
		return ldap.ScopeBaseObject
	}
	if strings.EqualFold(s.config.SearchScope, "one") {
		return ldap.ScopeSingleLevel
	}
	return ldap.ScopeWholeSubtree
}

func (s Service) userEnabled(entry *ldap.Entry) bool {
	if strings.TrimSpace(s.config.UserStatusAttribute) == "" {
		return true
	}
	value := entry.GetAttributeValue(s.config.UserStatusAttribute)
	if value == "" {
		return true
	}
	number, err := strconv.Atoi(value)
	return err != nil || number&2 == 0
}

func first(entry *ldap.Entry, name string, fallback string) string {
	if strings.TrimSpace(name) == "" {
		return fallback
	}
	if value := entry.GetAttributeValue(name); value != "" {
		return value
	}
	return fallback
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
