//go:build windows

// A local, loopback-only PostgreSQL cluster follows the lifetime of the
// desktop application. Only its owner role is supplied to the API process.
package main

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var databasePort = "39072"

const (
	dbName   = "pgdata/PG_VERSION"
	pgSecret = "postgres.dpapi"
)

type localPostgres struct {
	bootstrap, password string
	started             bool
}

func postgresCommand(timeout time.Duration, tool string, args []string, password, input string) error {
	path := filepath.Join(root, "engine", "pgsql", "bin", tool+".exe")
	if !exists(path) {
		return errors.New("本机 PostgreSQL 组件不完整，请重新解压整个安装包。")
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, path, args...)
	cmd.Env = append(desktopEnv(), "PGCLIENTENCODING=UTF8", "PGCONNECT_TIMEOUT=5", "LC_MESSAGES=C")
	if password != "" {
		cmd.Env = append(cmd.Env, "PGPASSWORD="+password)
	}
	if input != "" {
		cmd.Stdin = strings.NewReader(input)
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	if tool != "psql" {
		log, err := os.OpenFile("postgres-launcher.log", os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
		if err != nil {
			return err
		}
		defer log.Close()
		cmd.Stdout, cmd.Stderr = log, log
	}
	if err := cmd.Run(); err != nil {
		// The statement and errors from psql can include database credentials.
		return fmt.Errorf("PostgreSQL %s 未完成。请检查端口 %s、data/postgres-launcher.log 和 data/postgres.log。", tool, databasePort)
	}
	return nil
}

func loadDatabase(create bool) (*localPostgres, error) {
	if !exists(pgSecret) && create && !exists("pgdata") && !exists("provisioned") {
		if err := writeProtected(pgSecret, []byte(randomValue()+"\n"+randomValue())); err != nil {
			return nil, err
		}
	}
	data, err := readProtected(pgSecret)
	if err != nil {
		return nil, errors.New("无法读取 PostgreSQL 凭据。请使用原 Windows 账户并恢复 data/postgres.dpapi。")
	}
	a, b, ok := strings.Cut(string(data), "\n")
	valid := regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
	if !ok || !valid.MatchString(a) || !valid.MatchString(b) || a == b {
		return nil, errors.New("PostgreSQL 凭据损坏。请恢复 data 目录。")
	}
	return &localPostgres{bootstrap: a, password: b}, nil
}

func (pg *localPostgres) dsn() string {
	return (&url.URL{Scheme: "postgresql", Host: "127.0.0.1:" + databasePort, User: url.UserPassword("cxy_user", pg.password), Path: "/chaoxinyun", RawQuery: "sslmode=disable&connect_timeout=5"}).String()
}

func (pg *localPostgres) sql(admin bool, statement string) error {
	user, pass, db := "cxy_user", pg.password, "chaoxinyun"
	if admin {
		user, pass, db = "cxy_boot", pg.bootstrap, "postgres"
	}
	return postgresCommand(30*time.Second, "psql", []string{"-X", "-w", "-h", "127.0.0.1", "-p", databasePort, "-d", db, "-U", user, "-v", "ON_ERROR_STOP=1", "-f", "-"}, pass, statement+"\n")
}

func (pg *localPostgres) initialize() error {
	if exists("pgdata") || exists("provisioned") || exists("chaoxinyun.db") {
		return errors.New("检测到已有数据，未创建空库。请先迁移旧站点或恢复完整的 PostgreSQL 备份。")
	}
	// initdb requires a password file. Use an owner-only directory, never
	// a password on the command line, then discard the file after initdb.
	folder := "init-" + randomValue()[:14]
	sd, err := windows.SecurityDescriptorFromString("D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;OW)")
	if err != nil {
		return err
	}
	name, err := windows.UTF16PtrFromString(folder)
	if err != nil {
		return err
	}
	sa := windows.SecurityAttributes{SecurityDescriptor: sd}
	sa.Length = uint32(unsafe.Sizeof(sa))
	if err = windows.CreateDirectory(name, &sa); err != nil {
		return err
	}
	defer os.Remove(folder)
	pwfile := filepath.Join(folder, "password")
	defer os.Remove(pwfile)
	if err = os.WriteFile(pwfile, []byte(pg.bootstrap+"\n"), 0600); err != nil {
		return err
	}
	// On non-UTF-8 Windows code pages, initdb splices the absolute path
	// to its share directory into UTF-8 bootstrap SQL. Give that step an
	// ASCII copy, without moving the data directory or changing the OS locale.
	share := filepath.Join(root, "engine", "pgsql", "share")
	if len(share) != len([]rune(share)) {
		temp, createErr := os.MkdirTemp("", "cxy-init-")
		if createErr != nil {
			return createErr
		}
		defer os.RemoveAll(temp)
		if len(temp) != len([]rune(temp)) {
			return errors.New("PostgreSQL 初始化需可用的英文临时路径，请将整个安装包解压到纯英文目录再启动。")
		}
		copyPath := filepath.Join(temp, "share")
		if err = os.CopyFS(copyPath, os.DirFS(share)); err != nil {
			return err
		}
		share = copyPath
	}
	if err = postgresCommand(180*time.Second, "initdb", []string{"-L", share, "-D", "pgdata", "-U", "cxy_boot", "--encoding=UTF8", "--locale=C", "--auth=scram-sha-256", "--pwfile=" + pwfile, "--data-checksums", "--no-instructions"}, "", ""); err != nil {
		return err
	}
	cfg, err := os.OpenFile("pgdata/postgresql.conf", os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	_, err = fmt.Fprintf(cfg, `
# Chaoxinyun desktop, loopback only
listen_addresses='127.0.0.1'
port=%s
max_connections=48
shared_buffers='64MB'
timezone='Asia/Shanghai'
password_encryption='scram-sha-256'
log_statement='none'
log_min_error_statement='panic'
`, databasePort)
	closeErr := cfg.Close()
	if err != nil {
		return err
	}
	return closeErr
}

func (pg *localPostgres) stop() error {
	if !pg.started {
		return nil
	}
	if err := postgresCommand(42*time.Second, "pg_ctl", []string{"-D", "pgdata", "-w", "-t", "35", "stop", "-m", "fast"}, "", ""); err != nil {
		return err
	}
	pg.started = false
	return nil
}

func startDatabase() (pg *localPostgres, err error) {
	if exists("chaoxinyun.db") {
		return nil, errors.New("检测到旧站点。请先完成 PostgreSQL 迁移，未改动已有数据。")
	}
	if exists("provisioned") && !exists(dbName) {
		return nil, errors.New("未找到站点 PostgreSQL 数据，请恢复 data 目录备份。")
	}
	first := !exists(dbName)
	pg, err = loadDatabase(first)
	if err != nil {
		return nil, err
	}
	host := "127.0.0.1:" + databasePort
	listener, listenErr := net.Listen("tcp4", host)
	if listenErr != nil {
		// Only reattach if both this data directory and its unique app
		// credential identify the cluster left by an interrupted launch.
		if !first && postgresCommand(8*time.Second, "pg_ctl", []string{"-D", "pgdata", "status"}, "", "") == nil && pg.sql(false, "SELECT 1;") == nil {
			pg.started = true
			return pg, nil
		}
		return nil, fmt.Errorf("端口 %s 已被占用，未更改其他进程。", databasePort)
	}
	listener.Close()
	if first {
		if err = pg.initialize(); err != nil {
			return nil, err
		}
	}
	if err = postgresCommand(48*time.Second, "pg_ctl", []string{"-D", "pgdata", "-w", "-t", "40", "-l", "postgres.log", "start"}, "", ""); err != nil {
		return nil, err
	}
	pg.started = true
	defer func(db *localPostgres) {
		if err != nil {
			_ = db.stop()
		}
	}(pg)
	if !exists("provisioned") && !exists("pgdata/chaoxinyun.ready") {
		// Database names are fixed. The only substitution is a DPAPI-protected
		// random base64url password validated before use, not a user input.
		sql := `SELECT 'CREATE ROLE cxy_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD ''` + pg.password + `''' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='cxy_user') \gexec
SELECT 'CREATE DATABASE chaoxinyun OWNER cxy_user' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname='chaoxinyun') \gexec
REVOKE CONNECT ON DATABASE chaoxinyun FROM PUBLIC;
GRANT CONNECT ON DATABASE chaoxinyun TO cxy_user;`
		if err = pg.sql(true, sql); err != nil {
			return nil, err
		}
	}
	if err = pg.sql(false, "SELECT 1;"); err != nil {
		return nil, err
	}
	if !exists("pgdata/chaoxinyun.ready") {
		if err = os.WriteFile("pgdata/chaoxinyun.ready", []byte("16"), 0600); err != nil {
			return nil, err
		}
	}
	return pg, nil
}
