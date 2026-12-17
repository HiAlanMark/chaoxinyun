package middleware

import (
	"net/http"
	"net/url"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
)

// Challenge and redemption each cost one request. Keep their budget separate
// from SMS and password attempts so completing a puzzle does not use a login.
func PhoneCapRateLimit() gin.HandlerFunc {
	return rateLimitFactory(60, 60, "CXCAP")
}

// Require a browser origin for both public and authenticated phone actions.
// Accept TLS offload only via a configured canonical origin / trusted origin.
func PhoneRequestGuard() gin.HandlerFunc {
	return browserJSONGuard("PHONE_ORIGIN")
}

// BrowserJSONGuard accepts only same-origin JSON requests from the site or
// an explicitly trusted origin. Plain HTTP is limited to loopback development.
func BrowserJSONGuard() gin.HandlerFunc { return browserJSONGuard("SITE_ORIGIN") }
func browserJSONGuard(code string) gin.HandlerFunc {
	return func(c *gin.Context) {
		origin, ok := requestBrowserOrigin(c.Request)
		parsed, err := url.Parse(origin)
		common.OptionMapRWMutex.RLock()
		configured, configErr := common.NormalizeOrigin(strings.TrimSuffix(system_setting.ServerAddress, "/"))
		common.OptionMapRWMutex.RUnlock()
		secure := err == nil && (parsed.Scheme == "https" || parsed.Hostname() == "localhost" || parsed.Hostname() == "127.0.0.1" || parsed.Hostname() == "::1")
		if !ok || !secure || c.ContentType() != "application/json" || c.GetHeader("Sec-Fetch-Site") == "cross-site" ||
			!(isAllowedSessionOrigin(c.Request, origin) || (configErr == nil && configured == origin)) {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"success": false, "code": code, "message": "请使用本站的安全连接操作。"})
			return
		}
		c.Next()
	}
}

// Keep retired endpoints explicit so older clients never mistake the SPA
// fallback for a successful login. Phone second-factor routes stay enabled.
func PhonePrimaryOnly(c *gin.Context) {
	c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"success": false, "code": "PHONE_LOGIN_ONLY", "message": "请使用手机号和密码或短信验证码登录。"})
}
