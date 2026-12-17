// Cluster-only deployment requirements for the 超信云 distribution.
package common

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"

	"github.com/go-redis/redis/v8"
)

func ClusterMode() bool { return os.Getenv("CXY_CLUSTER") == "1" }

func ValidPostgreSQLDSN(value string) bool {
	return clusterURL(value, "postgres", "postgresql", true)
}

func ValidatePostgreSQLConfig() error {
	if !ValidPostgreSQLDSN(os.Getenv("SQL_DSN")) {
		return errors.New("SQL_DSN must point to PostgreSQL, including in development")
	}
	if dsn := os.Getenv("LOG_SQL_DSN"); dsn != "" && !ValidPostgreSQLDSN(dsn) {
		return errors.New("LOG_SQL_DSN must use PostgreSQL or be omitted")
	}
	return nil
}

// Validate before InitDB so a misconfigured replica never creates a local DB.
// Messages must not include the DSN or a connection password.
func ValidateClusterConfig() error {
	switch os.Getenv("CXY_CLUSTER") {
	case "", "0":
		return nil
	case "1":
	default:
		return errors.New("CXY_CLUSTER must be 0 or 1")
	}
	if role := os.Getenv("NODE_TYPE"); role != "master" && role != "slave" {
		return errors.New("cluster NODE_TYPE must be master or slave")
	}
	session, crypto := strings.TrimSpace(os.Getenv("SESSION_SECRET")), strings.TrimSpace(os.Getenv("CRYPTO_SECRET"))
	if len(session) < 32 || len(crypto) < 32 || session == crypto {
		return errors.New("cluster requires distinct SESSION_SECRET and CRYPTO_SECRET of at least 32 bytes")
	}
	if !clusterURL(os.Getenv("SQL_DSN"), "postgres", "postgresql", true) {
		return errors.New("cluster requires an explicit PostgreSQL SQL_DSN with database name")
	}
	if logDsn := os.Getenv("LOG_SQL_DSN"); logDsn != "" && !clusterURL(logDsn, "postgres", "postgresql", true) {
		return errors.New("cluster LOG_SQL_DSN must be omitted or point to a shared PostgreSQL database")
	}
	if !clusterURL(os.Getenv("REDIS_CONN_STRING"), "redis", "rediss", false) {
		return errors.New("cluster requires a shared Redis REDIS_CONN_STRING")
	}
	opt, err := redis.ParseURL(os.Getenv("REDIS_CONN_STRING"))
	if err != nil || opt.DB < 0 {
		return errors.New("invalid Redis URL or database number")
	}
	if idle := os.Getenv("SQL_MAX_IDLE_CONNS"); idle != "" {
		if n, err := strconv.Atoi(idle); err != nil || n < 0 {
			return errors.New("SQL_MAX_IDLE_CONNS must be a non-negative integer")
		}
	}
	for _, key := range []string{"SYNC_FREQUENCY", "SQL_MAX_OPEN_CONNS", "SQL_MAX_LIFETIME", "REDIS_POOL_SIZE"} {
		if raw := os.Getenv(key); raw != "" {
			if n, err := strconv.Atoi(raw); err != nil || n < 1 {
				return fmt.Errorf("%s must be a positive integer", key)
			}
		}
	}
	return nil
}

func clusterURL(raw, a, b string, database bool) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || u.Fragment != "" || !(strings.HasPrefix(raw, a+"://") || strings.HasPrefix(raw, b+"://")) {
		return false
	}
	if u.Port() != "" {
		if port, err := strconv.ParseUint(u.Port(), 10, 16); err != nil || port == 0 {
			return false
		}
	}
	if database {
		return strings.Trim(u.Path, "/ ") != ""
	}
	return true
}
