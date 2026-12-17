package common

import (
	"strings"
	"testing"
)

func TestClusterConfiguration(t *testing.T) {
	valid := map[string]string{
		"CXY_CLUSTER": "1", "NODE_TYPE": "slave", "SESSION_SECRET": strings.Repeat("a", 64), "CRYPTO_SECRET": strings.Repeat("b", 64),
		"SQL_DSN":            "postgres://gateway:private@db.internal:5432/chaoxinyun?sslmode=verify-full",
		"REDIS_CONN_STRING":  "rediss://:private@cache.internal:6379/0",
		"SQL_MAX_IDLE_CONNS": "4",
		"LOG_SQL_DSN":        "", "SYNC_FREQUENCY": "15", "SQL_MAX_OPEN_CONNS": "10", "SQL_MAX_LIFETIME": "300", "REDIS_POOL_SIZE": "16",
	}
	for key, value := range valid {
		t.Setenv(key, value)
	}
	if err := ValidateClusterConfig(); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ key, value string }{
		{"CXY_CLUSTER", "true"}, {"NODE_TYPE", "leader"}, {"NODE_TYPE", ""}, {"SESSION_SECRET", ""}, {"CRYPTO_SECRET", valid["SESSION_SECRET"]},
		{"SQL_DSN", ""}, {"SQL_DSN", "sqlite:gateway.db"}, {"SQL_DSN", "mysql://db/gateway"}, {"SQL_DSN", "postgres://db:5432/"},
		{"LOG_SQL_DSN", "mysql://user:private@db/logs"}, {"REDIS_CONN_STRING", "localhost:6379"}, {"REDIS_CONN_STRING", "redis:///0"},
		{"REDIS_POOL_SIZE", "-1"}, {"SQL_MAX_OPEN_CONNS", "0"}, {"SYNC_FREQUENCY", "no"},
		{"SQL_MAX_IDLE_CONNS", "-1"}, {"REDIS_CONN_STRING", "rediss://:private@cache:6379/not-a-number"},
		{"REDIS_CONN_STRING", "redis://cache/-1"}, {"SQL_DSN", "postgres://db:65536/gateway"},
	} {
		t.Run(tc.key, func(t *testing.T) {
			t.Setenv(tc.key, tc.value)
			if err := ValidateClusterConfig(); err == nil || strings.Contains(err.Error(), "private") {
				t.Fatal("invalid configuration not rejected safely")
			}
		})
	}
	t.Setenv("NODE_TYPE", "master")
	t.Setenv("SQL_DSN", "postgresql://db/chaoxinyun")
	t.Setenv("REDIS_CONN_STRING", "redis://cache:6379/0")
	if err := ValidateClusterConfig(); err != nil {
		t.Fatal(err)
	}
	t.Setenv("CXY_CLUSTER", "")
	t.Setenv("SQL_DSN", "")
	t.Setenv("REDIS_CONN_STRING", "")
	if err := ValidateClusterConfig(); err != nil {
		t.Fatal(err)
	}
}

func TestPostgreSQLRequiredInAllEnvironments(t *testing.T) {
	t.Setenv("CXY_CLUSTER", "0")
	t.Setenv("LOG_SQL_DSN", "")
	for _, invalid := range []string{"", "local", "sqlite://gateway", "mysql://u:p@host/app", "postgresql://localhost/", "postgres://localhost:99999/gateway"} {
		t.Setenv("SQL_DSN", invalid)
		if ValidatePostgreSQLConfig() == nil {
			t.Errorf("unsupported DSN accepted")
		}
	}
	t.Setenv("SQL_DSN", "postgresql://127.0.0.1/qa")
	if err := ValidatePostgreSQLConfig(); err != nil {
		t.Fatal(err)
	}
	t.Setenv("LOG_SQL_DSN", "local")
	if ValidatePostgreSQLConfig() == nil {
		t.Error("accepted non PostgreSQL log database")
	}
	t.Setenv("LOG_SQL_DSN", "postgres://127.0.0.1/logs")
	if err := ValidatePostgreSQLConfig(); err != nil {
		t.Fatal(err)
	}
}
