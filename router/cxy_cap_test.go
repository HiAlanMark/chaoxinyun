package router

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestPhoneCapRoutes(t *testing.T) {
	setup, redisEnabled, register, passwordRegistration, passwordLogin, private := constant.Setup, common.RedisEnabled, common.RegisterEnabled, common.PasswordRegisterEnabled, common.PasswordLoginEnabled, operation_setting.SelfUseModeEnabled
	t.Cleanup(func() {
		constant.Setup, common.RedisEnabled, common.RegisterEnabled, common.PasswordRegisterEnabled, common.PasswordLoginEnabled, operation_setting.SelfUseModeEnabled = setup, redisEnabled, register, passwordRegistration, passwordLogin, private
	})
	constant.Setup, common.RedisEnabled, common.RegisterEnabled, common.PasswordRegisterEnabled, common.PasswordLoginEnabled, operation_setting.SelfUseModeEnabled = true, false, true, true, true, false
	engine := gin.New()
	SetApiRouter(engine)
	const origin = "https://example.test"
	request := func(path, body, from string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, origin+"/api/user/"+path, strings.NewReader(body))
		req.Header.Set("Origin", from)
		req.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		engine.ServeHTTP(res, req)
		return res
	}
	for _, op := range []string{"challenge", "redeem"} {
		r := request("phone/cap/login/"+op, "{}", "https://elsewhere.test")
		require.Equal(t, http.StatusForbidden, r.Code)
	}
	for _, purpose := range []string{"login", "password", "register"} {
		r := request("phone/cap/"+purpose+"/challenge", "{}", origin)
		require.Equal(t, http.StatusOK, r.Code)
		require.Equal(t, "no-store", r.Header().Get("Cache-Control"))
		require.Contains(t, r.Body.String(), "hashwx")
	}
	require.Equal(t, http.StatusBadRequest, request("phone/cap/bind/challenge", "{}", origin).Code)
	require.Equal(t, http.StatusBadRequest, request("phone/cap/login/redeem", `{"token":"invalid","solutions":[]}`, origin).Code)
	for _, tc := range []struct{ path, intent, reason string }{
		{"phone/password", "password", "PHONE_CAP"},
		{"phone/send", "register", "PHONE_CAP"},
		{"phone/send", "login", "PHONE_CAP"},
		{"phone/login", "login", "PHONE_CAP_FLOW"},
		{"phone/register", "register", "PHONE_CAP_FLOW"},
		{"register", "register", "PHONE_CAP_FLOW"},
	} {
		for _, token := range []string{"", strings.Repeat("a", 43)} {
			body := `{"phone":"13900000123","agreed":true,"intent":"` + tc.intent + `","flow_token":"` + strings.Repeat("b", 43) + `","cap_token":"` + token + `"}`
			r := request(tc.path, body, origin)
			require.Equal(t, http.StatusOK, r.Code, tc.path)
			require.Contains(t, r.Body.String(), `"code":"`+tc.reason+`"`, tc.path)
			require.NotContains(t, r.Body.String(), "13900000123")
			require.Empty(t, r.Header().Get("Set-Cookie"))
			require.Equal(t, "no-store", r.Header().Get("Cache-Control"))
		}
	}
}
