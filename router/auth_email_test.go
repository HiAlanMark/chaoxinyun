package router

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

// The public site uses Cap and SMS only. Even enabling upstream email options
// must not expose an alternative registration or password recovery flow.
func TestPublicEmailRoutesRemainDisabled(t *testing.T) {
	previousRegister, previousPasswordRegister := common.RegisterEnabled, common.PasswordRegisterEnabled
	previousEmail, previousLogin := common.EmailVerificationEnabled, common.PasswordLoginEnabled
	t.Cleanup(func() {
		common.RegisterEnabled, common.PasswordRegisterEnabled = previousRegister, previousPasswordRegister
		common.EmailVerificationEnabled, common.PasswordLoginEnabled = previousEmail, previousLogin
	})
	common.RegisterEnabled, common.PasswordRegisterEnabled = true, true
	common.EmailVerificationEnabled, common.PasswordLoginEnabled = true, true
	engine := gin.New()
	SetApiRouter(engine)
	for _, j := range []struct{ method, path string }{
		{http.MethodGet, "/api/verification?email=test@example.org"},
		{http.MethodGet, "/api/reset_password?email=test@example.org"},
		{http.MethodPost, "/api/user/reset"},
	} {
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, httptest.NewRequest(j.method, j.path, nil))
		require.Equal(t, http.StatusForbidden, rec.Code)
		require.Contains(t, rec.Body.String(), "PHONE_LOGIN_ONLY")
		require.Contains(t, rec.Header().Get("Cache-Control"), "no-store")
	}
}
