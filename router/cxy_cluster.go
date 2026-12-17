package router

import (
	"context"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

// Health responses intentionally omit node names, connection errors and secrets.
// Keep them out of API rate limits and the SPA fallback.
func mountClusterHealth(r *gin.Engine) {
	if !common.ClusterMode() {
		return
	}
	r.GET("/health/live", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.String(http.StatusOK, "ok\n")
	})
	r.GET("/health/ready", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
		defer cancel()
		if !clusterReady(ctx) {
			c.String(http.StatusServiceUnavailable, "not ready\n")
			return
		}
		c.String(http.StatusOK, "ready\n")
	})
}
func clusterReady(ctx context.Context) bool {
	if model.DB == nil || model.LOG_DB == nil || common.RDB == nil || !common.RedisEnabled || !common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		return false
	}
	db, err := model.DB.DB()
	if err != nil || db.PingContext(ctx) != nil {
		return false
	}
	if model.LOG_DB != model.DB {
		logs, err := model.LOG_DB.DB()
		if err != nil || logs.PingContext(ctx) != nil {
			return false
		}
	}
	return common.RDB.Ping(ctx).Err() == nil
}
