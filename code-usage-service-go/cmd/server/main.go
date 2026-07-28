package main

import (
	"context"
	"database/sql"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"

	_ "github.com/go-sql-driver/mysql"

	"opencode-code-usage-service-go/internal/config"
	"opencode-code-usage-service-go/internal/httpapi"
	"opencode-code-usage-service-go/internal/ldapauth"
	"opencode-code-usage-service-go/internal/store"
)

func main() {
	cfg := config.Load()
	configureLog(cfg.LogFile)
	log.Printf("loaded config addr=%s mysqlConfigured=%t tokenEnabled=%t logFile=%s ldapEnabled=%t ldapServer=%s ldapSearchBase=%s",
		cfg.Addr,
		cfg.MySQLDSN != "",
		cfg.Token != "",
		cfg.LogFile,
		cfg.LDAP.Enabled,
		cfg.LDAP.ServerURI,
		cfg.LDAP.UserSearchBase,
	)

	db, err := sql.Open("mysql", cfg.MySQLDSN)
	if err != nil {
		log.Fatalf("open mysql failed: %v", err)
	}
	defer db.Close()
	db.SetMaxOpenConns(20)
	db.SetMaxIdleConns(5)

	usageStore := store.New(db)
	if err := usageStore.Migrate(context.Background()); err != nil {
		log.Fatalf("migrate schema failed: %v", err)
	}

	server := httpapi.New(usageStore, ldapauth.New(cfg.LDAP), cfg.Token)
	log.Printf("opencode code usage service go started addr=%s", cfg.Addr)
	if err := http.ListenAndServe(cfg.Addr, server.Handler()); err != nil {
		log.Fatalf("http server failed: %v", err)
	}
}

func configureLog(file string) {
	if file == "" {
		return
	}
	if err := os.MkdirAll(filepath.Dir(file), 0755); err != nil {
		log.Printf("create log dir failed path=%s error=%v", filepath.Dir(file), err)
		return
	}
	writer, err := os.OpenFile(file, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0644)
	if err != nil {
		log.Printf("open log file failed path=%s error=%v", file, err)
		return
	}
	log.SetOutput(io.MultiWriter(os.Stdout, writer))
}
