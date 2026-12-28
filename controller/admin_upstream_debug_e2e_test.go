package controller

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
	"gorm.io/gorm"
)

func TestAdminUpstreamDebug_TaskQueryAndListEndpoints(t *testing.T) {
	gin.SetMode(gin.TestMode)

	prevDB := model.DB
	prevLogDB := model.LOG_DB
	prevMainType := common.MainDatabaseType()
	prevLogType := common.LogDatabaseType()
	prevRedis := common.RedisEnabled
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Token{}, &model.Channel{}, &model.Task{}, &model.Option{}))
	model.DB = db
	model.LOG_DB = db
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	t.Setenv("LOG_SQL_DSN", "")
	require.NoError(t, model.InitLogDB())
	common.RedisEnabled = false
	t.Cleanup(func() {
		model.DB = prevDB
		model.LOG_DB = prevLogDB
		common.SetDatabaseTypes(prevMainType, prevLogType)
		common.RedisEnabled = prevRedis
	})

	upstreamSecret := "sk-zheyin-private-upstream-secret-778899"
	baseURL := "https://apicheapton.com/v1"
	settingJSON := `{"task_plugin_key":"cxy-video"}`
	ch := &model.Channel{
		Id:      12,
		Name:    "浙引元朝",
		Type:    constant.ChannelTypeTaskPlugin,
		Key:     upstreamSecret,
		BaseURL: &baseURL,
		Status:  common.ChannelStatusEnabled,
		Setting: &settingJSON,
		Models:  "wan2.7-t2v",
	}
	require.NoError(t, db.Create(ch).Error)
	model.InitChannelCache()

	createActor := func(name string, role int, key string) (*model.User, *model.Token) {
		u := &model.User{
			Username:    name,
			Password:    "placeholder",
			Role:        role,
			Status:      common.UserStatusEnabled,
			Group:       "default",
			Quota:       500000,
			AuthVersion: 1,
			AffCode:     name + "-aff",
		}
		require.NoError(t, db.Create(u).Error)
		if u.Role != role {
			require.NoError(t, db.Model(u).Update("role", role).Error)
			u.Role = role
		}
		tok := &model.Token{
			UserId:         u.Id,
			Key:            key,
			Name:           name + "-tok",
			Status:         common.TokenStatusEnabled,
			UnlimitedQuota: true,
			ExpiredTime:    -1,
		}
		require.NoError(t, db.Create(tok).Error)
		return u, tok
	}

	adminUser, adminTok := createActor("admin-actor", common.RoleAdminUser, "adminactor00000000000000000000000000000000000001")
	normalUser, normalTok := createActor("normal-actor", common.RoleCommonUser, "normalactor0000000000000000000000000000000000002")

	createFailedTask := func(userID int, taskID, upstreamTaskID string) *model.Task {
		task := &model.Task{
			TaskID:     taskID,
			Platform:   "cxy-video",
			UserId:     userID,
			Group:      "default",
			ChannelId:  ch.Id,
			Status:     model.TaskStatusFailure,
			Action:     "text_to_video",
			FailReason: "upstream https://apicheapton.com/v1/videos failed with HTTP 400 InvalidParameter (auth " + upstreamSecret + ")",
			SubmitTime: 1735000000,
			CreatedAt:  1735000000,
			FinishTime: 1735000010,
			Properties: model.Properties{
				OriginModelName:   "wan2.7-t2v",
				UpstreamModelName: "happywan",
			},
			PrivateData: model.TaskPrivateData{
				Key:            upstreamSecret,
				UpstreamTaskID: upstreamTaskID,
			},
		}
		require.NoError(t, db.Create(task).Error)
		return task
	}

	adminTask := createFailedTask(adminUser.Id, "task_admin_vid_001", "zy_up_9001")
	normalTask := createFailedTask(normalUser.Id, "task_normal_vid_001", "zy_up_9002")

	router := gin.New()
	v1 := router.Group("/v1")
	v1.Use(middleware.RouteTag("relay"), middleware.TokenAuth())
	{
		v1.GET("/tasks/:key", GetTask)
		v1.GET("/videos", ListOpenAIVideos)
	}
	ark := router.Group("/api/v3")
	ark.Use(middleware.RouteTag("relay"), middleware.TokenAuth())
	{
		ark.GET("/contents/generations/tasks", ListArkContentGenerationTasks)
	}

	t.Run("GET /v1/tasks/:id requires X-CXY-Debug-Upstream for admin and hides it for regular user even with header", func(t *testing.T) {
		// 1. Admin WITHOUT header -> clean response, no cxy_upstream
		noHdrReq := httptest.NewRequest(http.MethodGet, "/v1/tasks/"+adminTask.TaskID, nil)
		noHdrReq.Header.Set("Authorization", "Bearer sk-"+adminTok.Key)
		noHdrRec := httptest.NewRecorder()
		router.ServeHTTP(noHdrRec, noHdrReq)
		require.Equal(t, http.StatusOK, noHdrRec.Code)
		assert.False(t, gjson.Get(noHdrRec.Body.String(), "cxy_upstream").Exists())
		assert.Empty(t, noHdrRec.Header().Get(middleware.HeaderAdminUpstreamCode))

		// 2. Admin WITH X-CXY-Debug-Upstream: 1 -> includes cxy_upstream
		req := httptest.NewRequest(http.MethodGet, "/v1/tasks/"+adminTask.TaskID, nil)
		req.Header.Set("Authorization", "Bearer sk-"+adminTok.Key)
		req.Header.Set(common.HeaderAdminDebugUpstream, "1")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)

		require.Equal(t, http.StatusOK, rec.Code)
		body := rec.Body.String()
		assert.Equal(t, "ch_12", rec.Header().Get(middleware.HeaderAdminUpstreamCode))
		assert.Equal(t, "12", rec.Header().Get(middleware.HeaderAdminUpstreamChannelID))
		assert.Equal(t, "ch_12", gjson.Get(body, "cxy_upstream.code").String())
		assert.Equal(t, int64(12), gjson.Get(body, "cxy_upstream.channel_id").Int())
		assert.Equal(t, "浙引元朝", gjson.Get(body, "cxy_upstream.channel_name").String())
		assert.Equal(t, "cxy-video", gjson.Get(body, "cxy_upstream.plugin").String())
		assert.Equal(t, "wan2.7-t2v", gjson.Get(body, "cxy_upstream.origin_model").String())
		assert.Equal(t, "happywan", gjson.Get(body, "cxy_upstream.upstream_model").String())
		assert.Equal(t, "apicheapton.com", gjson.Get(body, "cxy_upstream.upstream_host").String())
		assert.Equal(t, "zy_up_9001", gjson.Get(body, "cxy_upstream.upstream_task_id").String())
		upErr := gjson.Get(body, "cxy_upstream.upstream_error").String()
		assert.Contains(t, upErr, "apicheapton.com")
		assert.Contains(t, upErr, "InvalidParameter")
		assert.NotContains(t, upErr, upstreamSecret)

		// 3. Regular user EVEN WITH X-CXY-Debug-Upstream: 1 gets zero upstream diagnostics.
		uReq := httptest.NewRequest(http.MethodGet, "/v1/tasks/"+normalTask.TaskID, nil)
		uReq.Header.Set("Authorization", "Bearer sk-"+normalTok.Key)
		uReq.Header.Set(common.HeaderAdminDebugUpstream, "1")
		uRec := httptest.NewRecorder()
		router.ServeHTTP(uRec, uReq)

		require.Equal(t, http.StatusOK, uRec.Code)
		uBody := uRec.Body.String()
		assert.False(t, gjson.Get(uBody, "cxy_upstream").Exists())
		assert.Empty(t, uRec.Header().Get(middleware.HeaderAdminUpstreamCode))
		assert.NotContains(t, uBody, "浙引元朝")
		assert.NotContains(t, uBody, "zy_up_9002")
		assert.NotContains(t, uBody, "ch_12")
	})

	t.Run("GET /v1/videos and GET /api/v3/contents/generations/tasks attach per-item cxy_upstream only for admin WITH header", func(t *testing.T) {
		for _, tc := range []struct {
			path     string
			itemPath string
		}{
			{path: "/v1/videos", itemPath: "data.0"},
			{path: "/api/v3/contents/generations/tasks", itemPath: "items.0"},
		} {
			// Admin without header -> clean
			noHdrReq := httptest.NewRequest(http.MethodGet, tc.path, nil)
			noHdrReq.Header.Set("Authorization", "Bearer sk-"+adminTok.Key)
			noHdrRec := httptest.NewRecorder()
			router.ServeHTTP(noHdrRec, noHdrReq)
			require.Equal(t, http.StatusOK, noHdrRec.Code)
			assert.False(t, gjson.Get(noHdrRec.Body.String(), tc.itemPath+".cxy_upstream").Exists())

			// Admin with header -> has per-item cxy_upstream
			req := httptest.NewRequest(http.MethodGet, tc.path, nil)
			req.Header.Set("Authorization", "Bearer sk-"+adminTok.Key)
			req.Header.Set(common.HeaderAdminDebugUpstream, "1")
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)

			require.Equal(t, http.StatusOK, rec.Code)
			body := rec.Body.String()
			assert.False(t, gjson.Get(body, "cxy_upstream").Exists(), "list envelope itself should not have top-level unrouted cxy_upstream")
			assert.Equal(t, "ch_12", gjson.Get(body, tc.itemPath+".cxy_upstream.code").String())
			assert.Equal(t, "浙引元朝", gjson.Get(body, tc.itemPath+".cxy_upstream.channel_name").String())
			assert.Equal(t, "zy_up_9001", gjson.Get(body, tc.itemPath+".cxy_upstream.upstream_task_id").String())

			// Regular user WITH header -> zero upstream info
			uReq := httptest.NewRequest(http.MethodGet, tc.path, nil)
			uReq.Header.Set("Authorization", "Bearer sk-"+normalTok.Key)
			uReq.Header.Set(common.HeaderAdminDebugUpstream, "1")
			uRec := httptest.NewRecorder()
			router.ServeHTTP(uRec, uReq)

			require.Equal(t, http.StatusOK, uRec.Code)
			uBody := uRec.Body.String()
			assert.False(t, gjson.Get(uBody, "cxy_upstream").Exists())
			assert.False(t, gjson.Get(uBody, tc.itemPath+".cxy_upstream").Exists())
			assert.NotContains(t, uBody, "浙引元朝")
			assert.NotContains(t, uBody, "zy_up_9002")
		}
	})
}
