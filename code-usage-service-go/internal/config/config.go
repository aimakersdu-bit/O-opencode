package config

import (
	"encoding/json"
	"flag"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Addr     string
	MySQLDSN string
	Token    string
	LogFile  string
	LDAP     LDAPConfig
}

type LDAPConfig struct {
	Enabled              bool
	ServerURI            string
	UseSSL               bool
	BindDN               string
	BindPassword         string
	UserSearchBase       string
	UserSearchFilter     string
	UsernameAttribute    string
	EmailAttribute       string
	DisplayNameAttribute string
	UserStatusAttribute  string
	SearchScope          string
	TimeoutMS            int
}

func Load() Config {
	file := loadFile()
	return Config{
		Addr:     ":" + env("CODE_USAGE_PORT", file.Server.Port, "8091"),
		MySQLDSN: mysqlDSN(file.MySQL),
		Token:    env("CODE_USAGE_SERVICE_TOKEN", file.Security.Token, ""),
		LogFile:  env("CODE_USAGE_LOG_FILE", file.Log.File, "/var/log/iba/code-usage-service/info.log"),
		LDAP: LDAPConfig{
			Enabled:              envBool("CODE_USAGE_LDAP_ENABLED", file.LDAP.Enabled, true),
			ServerURI:            env("CODE_USAGE_LDAP_SERVER_URI", file.LDAP.ServerURI, "ldap://172.19.130.3:389"),
			UseSSL:               envBool("CODE_USAGE_LDAP_USE_SSL", file.LDAP.UseSSL, false),
			BindDN:               env("CODE_USAGE_LDAP_BIND_DN", file.LDAP.BindDN, "baixin_coder@oa.bx"),
			BindPassword:         env("CODE_USAGE_LDAP_BIND_PASSWORD", file.LDAP.BindPassword, "8dErNZ8@"),
			UserSearchBase:       env("CODE_USAGE_LDAP_USER_SEARCH_BASE", file.LDAP.UserSearchBase, "OU=中信百信银行,DC=oa,DC=bx"),
			UserSearchFilter:     env("CODE_USAGE_LDAP_USER_SEARCH_FILTER", file.LDAP.UserSearchFilter, "(&(objectCategory=person)(objectClass=user)(|(userPrincipalName={username})(mail={email})))"),
			UsernameAttribute:    env("CODE_USAGE_LDAP_USERNAME_ATTRIBUTE", file.LDAP.UsernameAttribute, "cn"),
			EmailAttribute:       env("CODE_USAGE_LDAP_EMAIL_ATTRIBUTE", file.LDAP.EmailAttribute, "mail"),
			DisplayNameAttribute: env("CODE_USAGE_LDAP_DISPLAY_NAME_ATTRIBUTE", file.LDAP.DisplayNameAttribute, "displayName"),
			UserStatusAttribute:  env("CODE_USAGE_LDAP_USER_STATUS_ATTRIBUTE", file.LDAP.UserStatusAttribute, "userAccountControl"),
			SearchScope:          env("CODE_USAGE_LDAP_SEARCH_SCOPE", file.LDAP.SearchScope, "sub"),
			TimeoutMS:            envInt("CODE_USAGE_LDAP_TIMEOUT", file.LDAP.TimeoutMS, 5000),
		},
	}
}

type fileConfig struct {
	Server struct {
		Port string `json:"port"`
	} `json:"server"`
	MySQL struct {
		DSN      string `json:"dsn"`
		Username string `json:"username"`
		Password string `json:"password"`
		Addr     string `json:"addr"`
		Database string `json:"database"`
	} `json:"mysql"`
	Security struct {
		Token string `json:"token"`
	} `json:"security"`
	Log struct {
		File string `json:"file"`
	} `json:"log"`
	LDAP struct {
		Enabled              *bool  `json:"enabled"`
		ServerURI            string `json:"serverUri"`
		UseSSL               *bool  `json:"useSsl"`
		BindDN               string `json:"bindDn"`
		BindPassword         string `json:"bindPassword"`
		UserSearchBase       string `json:"userSearchBase"`
		UserSearchFilter     string `json:"userSearchFilter"`
		UsernameAttribute    string `json:"usernameAttribute"`
		EmailAttribute       string `json:"emailAttribute"`
		DisplayNameAttribute string `json:"displayNameAttribute"`
		UserStatusAttribute  string `json:"userStatusAttribute"`
		SearchScope          string `json:"searchScope"`
		TimeoutMS            *int   `json:"timeoutMs"`
	} `json:"ldap"`
}

func loadFile() fileConfig {
	path := configPath()
	if strings.TrimSpace(path) == "" {
		return fileConfig{}
	}
	content, err := os.ReadFile(path)
	if err != nil {
		return fileConfig{}
	}
	var result fileConfig
	if err := json.Unmarshal(content, &result); err != nil {
		return fileConfig{}
	}
	return result
}

func configPath() string {
	value := flag.String("config", env("CODE_USAGE_CONFIG_FILE", "", "config.json"), "config file path")
	flag.Parse()
	return *value
}

func mysqlDSN(file struct {
	DSN      string `json:"dsn"`
	Username string `json:"username"`
	Password string `json:"password"`
	Addr     string `json:"addr"`
	Database string `json:"database"`
}) string {
	if value := os.Getenv("CODE_USAGE_MYSQL_DSN"); strings.TrimSpace(value) != "" {
		return value
	}
	if strings.TrimSpace(file.DSN) != "" {
		return file.DSN
	}
	return env("CODE_USAGE_MYSQL_USERNAME", file.Username, "root") + ":" +
		env("CODE_USAGE_MYSQL_PASSWORD", file.Password, "zzzccc129") + "@tcp(" +
		env("CODE_USAGE_MYSQL_ADDR", file.Addr, "127.0.0.1:3306") + ")/" +
		env("CODE_USAGE_MYSQL_DATABASE", file.Database, "opencode_analytics") +
		"?parseTime=true&charset=utf8mb4&loc=Local"
}

func env(name string, fileValue string, fallback string) string {
	if value := os.Getenv(name); strings.TrimSpace(value) != "" {
		return value
	}
	if strings.TrimSpace(fileValue) != "" {
		return fileValue
	}
	return fallback
}

func envBool(name string, fileValue *bool, fallback bool) bool {
	value := strings.TrimSpace(os.Getenv(name))
	if value == "" {
		if fileValue != nil {
			return *fileValue
		}
		return fallback
	}
	return value == "1" || strings.EqualFold(value, "true") || strings.EqualFold(value, "yes")
}

func envInt(name string, fileValue *int, fallback int) int {
	value := strings.TrimSpace(os.Getenv(name))
	if value == "" {
		if fileValue != nil {
			return *fileValue
		}
		return fallback
	}
	result, err := strconv.Atoi(value)
	if err != nil {
		return fallback
	}
	return result
}
