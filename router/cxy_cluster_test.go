package router

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestClusterProbes(t *testing.T) {
	old := model.DB
	t.Cleanup(func() { model.DB = old })
	model.DB = nil
	for _, mode := range []string{"0", "1"} {
		t.Setenv("CXY_CLUSTER", mode)
		r := gin.New()
		mountClusterHealth(r)
		for _, probe := range []struct {
			path   string
			status int
			body   string
		}{
			{"/health/live", http.StatusOK, "ok\n"},
			{"/health/ready", http.StatusServiceUnavailable, "not ready\n"},
		} {
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, probe.path, nil))
			if mode == "0" {
				require.Equal(t, http.StatusNotFound, w.Code)
				continue
			}
			require.Equal(t, probe.status, w.Code)
			require.Equal(t, "no-store", w.Header().Get("Cache-Control"))
			require.Equal(t, probe.body, w.Body.String())
		}
	}
}
