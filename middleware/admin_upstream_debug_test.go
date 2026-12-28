package middleware

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

func setupAdminUpstreamTestToken(t *testing.T, username string, role int, key string) (*model.User, *model.Token) {
	t.Helper()
	user := &model.User{
		Username:    username,
		Password:    "password-placeholder",
		Role:        role,
		Status:      common.UserStatusEnabled,
		Group:       "default",
		Quota:       100000,
		AuthVersion: 1,
		AffCode:     username + "-aff",
	}
	require.NoError(t, model.DB.Create(user).Error)
	if user.Role != role {
		require.NoError(t, model.DB.Model(user).Update("role", role).Error)
		user.Role = role
	}

	tok := &model.Token{
		UserId:         user.Id,
		Key:            key,
		Name:           username + "-key",
		Status:         common.TokenStatusEnabled,
		UnlimitedQuota: true,
		ExpiredTime:    -1,
	}
	require.NoError(t, model.DB.Create(tok).Error)
	return user, tok
}

func TestAdminUpstreamDebug_IsolationAndInjection(t *testing.T) {
	gin.SetMode(gin.TestMode)
	setupDashboardAuthMiddlewareTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.Token{}))
	t.Setenv("LOG_SQL_DSN", "")
	require.NoError(t, model.InitLogDB())

	_, adminTok := setupAdminUpstreamTestToken(t, "cxy-admin-debug", common.RoleAdminUser, "admindebugkey00000000000000000000000000000000001")
	_, rootTok := setupAdminUpstreamTestToken(t, "cxy-root-debug", common.RoleRootUser, "rootdebugkey000000000000000000000000000000000002")
	_, normalTok := setupAdminUpstreamTestToken(t, "cxy-user-debug", common.RoleCommonUser, "userdebugkey000000000000000000000000000000000003")

	upstreamSecret := "sk-upstream-super-secret-credential-998877"

	router := gin.New()
	relayGroup := router.Group("/v1")
	relayGroup.Use(RouteTag("relay"), TokenAuth())
	{
		// Verify TokenAuth never pollutes dashboard session "role" context key
		// and always strips X-CXY-Debug-Upstream / X-CXY-Debug-Group before upstream forwarding.
		relayGroup.POST("/chat/completions", func(c *gin.Context) {
			assert.Equal(t, 0, c.GetInt("role"), "TokenAuth must never grant dashboard session role")
			assert.Empty(t, c.Request.Header.Get(HeaderAdminDebugUpstream), "X-CXY-Debug-Upstream must be stripped before reaching handlers/upstreams")
			assert.Empty(t, c.Request.Header.Get(HeaderAdminDebugGroup), "X-CXY-Debug-Group must be stripped before reaching handlers/upstreams")
			common.RecordAdminUpstreamSecret(c, upstreamSecret)
			common.RecordAdminUpstreamChannel(c, common.AdminUpstreamDebugInfo{
				ChannelID:   8,
				ChannelName: "阿里百炼",
				ChannelType: 61,
				PassageID:   8,
				PassageName: "阿里百炼",
				Plugin:      "cxy-video",
				OriginModel: "wan2.7-t2v",
				UpstreamHost: "dashscope.aliyuncs.com",
			})
			common.RecordAdminUpstreamChannel(c, common.AdminUpstreamDebugInfo{
				ChannelID:    12,
				ChannelName:  "浙引元朝",
				ChannelType:  61,
				PassageID:    12,
				PassageName:  "浙引元朝",
				Plugin:       "cxy-video",
				OriginModel:  "wan2.7-t2v",
				UpstreamHost: "apicheapton.com",
			})
			common.RecordAdminUpstreamModel(c, "wan2.7-t2v", "happywan-2.7")
			common.RecordAdminUpstreamTaskID(c, "up_task_991122")
			c.JSON(http.StatusOK, gin.H{
				"id":     "task_public_123",
				"object": "video",
				"status": "queued",
			})
		})

		relayGroup.POST("/videos/fail", func(c *gin.Context) {
			common.RecordAdminUpstreamSecret(c, upstreamSecret)
			common.RecordAdminUpstreamChannel(c, common.AdminUpstreamDebugInfo{
				ChannelID:    12,
				ChannelName:  "浙引元朝",
				ChannelType:  61,
				PassageID:    12,
				Plugin:       "cxy-video",
				OriginModel:  "wan2.7-t2v",
				UpstreamModel: "happywan-2.7",
				UpstreamHost: "apicheapton.com",
			})
			common.RecordAdminUpstreamError(
				c,
				http.StatusUnauthorized,
				fmt.Sprintf("upstream https://apicheapton.com/v1/videos rejected key %s and Bearer %s: invalid_api_key", upstreamSecret, upstreamSecret),
			)
			c.JSON(http.StatusUnauthorized, gin.H{
				"error": gin.H{
					"code":    "fail_to_fetch_task",
					"message": "Invalid request",
				},
			})
		})

		relayGroup.GET("/stream", func(c *gin.Context) {
			common.RecordAdminUpstreamChannel(c, common.AdminUpstreamDebugInfo{
				ChannelID:     11,
				ChannelName:   "杭州电信",
				PassageID:     11,
				Plugin:        "cxy-video",
				OriginModel:   "doubao-seedance-2-0",
				UpstreamModel: "doubao-seedance-2-0-260128",
				UpstreamHost:  "ark.cn-beijing.volces.com",
			})
			c.Header("Content-Type", "text/event-stream")
			c.Status(http.StatusOK)
			_, _ = c.Writer.Write([]byte("data: {\"id\":\"chunk_1\"}\n\ndata: [DONE]\n\n"))
			c.Writer.Flush()
		})

		// Non-upstream catalog endpoint must remain clean on 200 OK.
		relayGroup.GET("/models", func(c *gin.Context) {
			c.JSON(http.StatusOK, gin.H{
				"object": "list",
				"data":   []any{},
			})
		})
	}

	// Non-relay dashboard route (RouteTag("api")) must never receive cxy_upstream even with TokenAuth.
	apiGroup := router.Group("/api")
	apiGroup.Use(RouteTag("api"), TokenAuth())
	{
		apiGroup.GET("/usage/token", func(c *gin.Context) {
			common.MarkAdminUpstreamInvolved(c, "gpt-4o", "")
			c.JSON(http.StatusOK, gin.H{"code": true, "data": gin.H{"quota": 100}})
		})
	}

	t.Run("admin and root API keys WITHOUT header do NOT receive cxy_upstream", func(t *testing.T) {
		for _, tok := range []*model.Token{adminTok, rootTok} {
			for _, hdrVal := range []string{"", "0", "false"} {
				req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
				req.Header.Set("Authorization", "Bearer sk-"+tok.Key)
				if hdrVal != "" {
					req.Header.Set(HeaderAdminDebugUpstream, hdrVal)
				}
				rec := httptest.NewRecorder()
				router.ServeHTTP(rec, req)

				require.Equal(t, http.StatusOK, rec.Code)
				body := rec.Body.String()
				assert.False(t, gjson.Get(body, "cxy_upstream").Exists(), "admin without truthy header (%q) must not receive cxy_upstream", hdrVal)
				assert.Empty(t, rec.Header().Get(HeaderAdminUpstreamCode))
				assert.Empty(t, rec.Header().Get(HeaderAdminUpstreamChannelID))
			}
		}
	})

	t.Run("admin and root API keys WITH X-CXY-Debug-Upstream receive full cxy_upstream and retry trace", func(t *testing.T) {
		for _, tok := range []*model.Token{adminTok, rootTok} {
			for _, hdrVal := range []string{"1", "true", "TRUE"} {
				req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
				req.Header.Set("Authorization", "Bearer sk-"+tok.Key)
				req.Header.Set(HeaderAdminDebugUpstream, hdrVal)
				rec := httptest.NewRecorder()
				router.ServeHTTP(rec, req)

				require.Equal(t, http.StatusOK, rec.Code)
				body := rec.Body.String()
				assert.Equal(t, "ch_12", rec.Header().Get(HeaderAdminUpstreamCode))
				assert.Equal(t, "12", rec.Header().Get(HeaderAdminUpstreamChannelID))
				assert.Equal(t, "12", rec.Header().Get(HeaderAdminUpstreamPassageID))
				assert.Equal(t, "cxy-video", rec.Header().Get(HeaderAdminUpstreamPlugin))
				assert.Equal(t, "happywan-2.7", rec.Header().Get(HeaderAdminUpstreamModel))
				assert.Equal(t, "apicheapton.com", rec.Header().Get(HeaderAdminUpstreamHost))

				assert.Equal(t, "task_public_123", gjson.Get(body, "id").String())
				assert.Equal(t, "ch_12", gjson.Get(body, "cxy_upstream.code").String())
				assert.Equal(t, int64(12), gjson.Get(body, "cxy_upstream.channel_id").Int())
				assert.Equal(t, "浙引元朝", gjson.Get(body, "cxy_upstream.channel_name").String())
				assert.Equal(t, "cxy-video", gjson.Get(body, "cxy_upstream.plugin").String())
				assert.Equal(t, "wan2.7-t2v", gjson.Get(body, "cxy_upstream.origin_model").String())
				assert.Equal(t, "happywan-2.7", gjson.Get(body, "cxy_upstream.upstream_model").String())
				assert.Equal(t, "apicheapton.com", gjson.Get(body, "cxy_upstream.upstream_host").String())
				assert.Equal(t, "up_task_991122", gjson.Get(body, "cxy_upstream.upstream_task_id").String())
				tried := gjson.Get(body, "cxy_upstream.tried_channels").Array()
				require.Len(t, tried, 2)
				assert.Equal(t, int64(8), tried[0].Int())
				assert.Equal(t, int64(12), tried[1].Int())
			}
		}
	})

	t.Run("admin API key error response WITH header includes upstream error while scrubbing secrets", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/v1/videos/fail", nil)
		req.Header.Set("Authorization", "Bearer sk-"+adminTok.Key)
		req.Header.Set(HeaderAdminDebugUpstream, "1")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)

		require.Equal(t, http.StatusUnauthorized, rec.Code)
		body := rec.Body.String()
		assert.Equal(t, "ch_12", gjson.Get(body, "cxy_upstream.code").String())
		assert.Equal(t, int64(401), gjson.Get(body, "cxy_upstream.upstream_status").Int())
		upErr := gjson.Get(body, "cxy_upstream.upstream_error").String()
		assert.Contains(t, upErr, "apicheapton.com")
		assert.Contains(t, upErr, "invalid_api_key")
		assert.NotContains(t, upErr, upstreamSecret, "upstream secret key must never leak even to admins")
	})

	t.Run("regular user API key receives zero upstream data EVEN WHEN sending X-CXY-Debug-Upstream", func(t *testing.T) {
		for _, hdrVal := range []string{"", "1", "true"} {
			for _, path := range []string{"/v1/chat/completions", "/v1/videos/fail"} {
				req := httptest.NewRequest(http.MethodPost, path, nil)
				req.Header.Set("Authorization", "Bearer sk-"+normalTok.Key)
				if hdrVal != "" {
					req.Header.Set(HeaderAdminDebugUpstream, hdrVal)
				}
				rec := httptest.NewRecorder()
				router.ServeHTTP(rec, req)

				body := rec.Body.String()
				assert.False(t, gjson.Get(body, "cxy_upstream").Exists(), "regular user must never receive cxy_upstream on %s (hdr=%q)", path, hdrVal)
				assert.Empty(t, rec.Header().Get(HeaderAdminUpstreamCode))
				assert.Empty(t, rec.Header().Get(HeaderAdminUpstreamChannelID))
				assert.Empty(t, rec.Header().Get(HeaderAdminUpstreamPassageID))
				assert.Empty(t, rec.Header().Get(HeaderAdminUpstreamPlugin))
				assert.Empty(t, rec.Header().Get(HeaderAdminUpstreamModel))
				assert.Empty(t, rec.Header().Get(HeaderAdminUpstreamHost))
				assert.NotContains(t, body, "浙引元朝")
				assert.NotContains(t, body, "apicheapton.com")
				assert.NotContains(t, body, "up_task_991122")
			}
		}
	})

	t.Run("SSE stream WITH header carries upstream headers without corrupting SSE payload", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/v1/stream", nil)
		req.Header.Set("Authorization", "Bearer sk-"+adminTok.Key)
		req.Header.Set(HeaderAdminDebugUpstream, "1")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "ch_11", rec.Header().Get(HeaderAdminUpstreamCode))
		assert.Equal(t, "11", rec.Header().Get(HeaderAdminUpstreamChannelID))
		assert.Equal(t, "doubao-seedance-2-0-260128", rec.Header().Get(HeaderAdminUpstreamModel))
		assert.Equal(t, "data: {\"id\":\"chunk_1\"}\n\ndata: [DONE]\n\n", rec.Body.String())

		// Regular user stream EVEN WITH header has zero upstream headers.
		userReq := httptest.NewRequest(http.MethodGet, "/v1/stream", nil)
		userReq.Header.Set("Authorization", "Bearer sk-"+normalTok.Key)
		userReq.Header.Set(HeaderAdminDebugUpstream, "1")
		userRec := httptest.NewRecorder()
		router.ServeHTTP(userRec, userReq)
		assert.Empty(t, userRec.Header().Get(HeaderAdminUpstreamCode))
	})

	t.Run("non-upstream catalog and non-relay dashboard endpoints stay untouched even with header", func(t *testing.T) {
		modelsReq := httptest.NewRequest(http.MethodGet, "/v1/models", nil)
		modelsReq.Header.Set("Authorization", "Bearer sk-"+adminTok.Key)
		modelsReq.Header.Set(HeaderAdminDebugUpstream, "1")
		modelsRec := httptest.NewRecorder()
		router.ServeHTTP(modelsRec, modelsReq)
		require.Equal(t, http.StatusOK, modelsRec.Code)
		assert.False(t, gjson.Get(modelsRec.Body.String(), "cxy_upstream").Exists())
		assert.Empty(t, modelsRec.Header().Get(HeaderAdminUpstreamCode))

		apiReq := httptest.NewRequest(http.MethodGet, "/api/usage/token", nil)
		apiReq.Header.Set("Authorization", "Bearer sk-"+adminTok.Key)
		apiReq.Header.Set(HeaderAdminDebugUpstream, "1")
		apiReq.Header.Set(HeaderAdminDebugGroup, "1")
		apiRec := httptest.NewRecorder()
		router.ServeHTTP(apiRec, apiReq)
		require.Equal(t, http.StatusOK, apiRec.Code)
		assert.False(t, gjson.Get(apiRec.Body.String(), "cxy_upstream").Exists())
		assert.False(t, gjson.Get(apiRec.Body.String(), "cxy_user_group").Exists())
		assert.Empty(t, apiRec.Header().Get(HeaderAdminUpstreamCode))
		assert.Empty(t, apiRec.Header().Get(HeaderAdminUserGroup))
	})

	t.Run("X-CXY-Debug-Group works orthogonally with X-CXY-Debug-Upstream for admin and never leaks to regular users", func(t *testing.T) {
		require.NoError(t, model.DB.Model(&model.User{}).Where("id = ?", adminTok.UserId).Update("group", "vip").Error)
		t.Cleanup(func() {
			_ = model.DB.Model(&model.User{}).Where("id = ?", adminTok.UserId).Update("group", "default").Error
		})

		// 1. Admin with ONLY X-CXY-Debug-Group: 1 -> cxy_user_group ONLY (no cxy_upstream), works even on /v1/models
		for _, path := range []string{"/v1/chat/completions", "/v1/models"} {
			method := http.MethodPost
			if path == "/v1/models" {
				method = http.MethodGet
			}
			req := httptest.NewRequest(method, path, nil)
			req.Header.Set("Authorization", "Bearer sk-"+adminTok.Key)
			req.Header.Set(HeaderAdminDebugGroup, "1")
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)

			require.Equal(t, http.StatusOK, rec.Code)
			body := rec.Body.String()
			assert.False(t, gjson.Get(body, "cxy_upstream").Exists(), "upstream must stay omitted when only X-CXY-Debug-Group is set")
			assert.Empty(t, rec.Header().Get(HeaderAdminUpstreamCode))
			assert.Equal(t, "vip", gjson.Get(body, "cxy_user_group.user_group").String())
			assert.Equal(t, "vip", gjson.Get(body, "cxy_user_group.using_group").String())
			assert.Equal(t, "vip", rec.Header().Get(HeaderAdminUserGroup))
			assert.Equal(t, "vip", rec.Header().Get(HeaderAdminUsingGroup))
		}

		// 2. Admin with BOTH X-CXY-Debug-Upstream: 1 AND X-CXY-Debug-Group: 1 -> returns BOTH
		bothReq := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
		bothReq.Header.Set("Authorization", "Bearer sk-"+adminTok.Key)
		bothReq.Header.Set(HeaderAdminDebugUpstream, "1")
		bothReq.Header.Set(HeaderAdminDebugGroup, "true")
		bothRec := httptest.NewRecorder()
		router.ServeHTTP(bothRec, bothReq)
		require.Equal(t, http.StatusOK, bothRec.Code)
		bothBody := bothRec.Body.String()
		assert.Equal(t, "ch_12", gjson.Get(bothBody, "cxy_upstream.code").String())
		assert.Equal(t, "vip", gjson.Get(bothBody, "cxy_user_group.user_group").String())
		assert.Equal(t, "ch_12", bothRec.Header().Get(HeaderAdminUpstreamCode))
		assert.Equal(t, "vip", bothRec.Header().Get(HeaderAdminUserGroup))

		// 3. Regular user with X-CXY-Debug-Group: 1 (and X-CXY-Debug-Upstream: 1) -> ZERO fields, ZERO headers
		uReq := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", nil)
		uReq.Header.Set("Authorization", "Bearer sk-"+normalTok.Key)
		uReq.Header.Set(HeaderAdminDebugGroup, "1")
		uReq.Header.Set(HeaderAdminDebugUpstream, "1")
		uRec := httptest.NewRecorder()
		router.ServeHTTP(uRec, uReq)
		require.Equal(t, http.StatusOK, uRec.Code)
		assert.False(t, gjson.Get(uRec.Body.String(), "cxy_user_group").Exists())
		assert.False(t, gjson.Get(uRec.Body.String(), "cxy_upstream").Exists())
		assert.Empty(t, uRec.Header().Get(HeaderAdminUserGroup))
		assert.Empty(t, uRec.Header().Get(HeaderAdminUsingGroup))
	})
}
