package middleware

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	appI18n "github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestChannelBackedPluginsTakePrecedenceOverUnboundSiblings(t *testing.T) {
	require.NoError(t, appI18n.Init())
	setupTaskPluginRouteDB(t)
	require.NoError(t, model.DB.AutoMigrate(&model.Channel{}, &model.Ability{}))

	boundSetting := `{"task_plugin_key":"active-video"}`
	require.NoError(t, model.DB.Create(&model.Channel{
		Name:    "Active Video Channel",
		Type:    constant.ChannelTypeTaskPlugin,
		Status:  common.ChannelStatusEnabled,
		Key:     "sk-active",
		Group:   "default",
		Models:  "shared-video",
		Setting: &boundSetting,
	}).Error)
	model.InitChannelCache()
	t.Cleanup(model.InitChannelCache)

	activeSource := `
export const meta = {
  apiVersion: 1, key: "active-video", name: "Active", version: "1.0.0",
  author: {name: "Test"},
  models: ["shared-video"], fetchMode: "per_task",
  routes: [{method: "POST", path: "/probe/v3/tasks", type: "submit", models: ["shared-video"], decode: "createTask", render: "status"}],
  protocols: ["openai_video"],
};
export const protocols = {
  openai_video: {
    decodeRequest(ctx) {
      const v = ctx.body && ctx.body.value;
      if (v && v.duration > 30) throw new Error("invalid duration");
      return {kind: "submit", model: ctx.model, action: "generate", requestBody: v};
    },
    render(ctx, task) { return {id: task.task_id}; },
  },
};
export const native = {
  createTask(ctx) {
    const v = ctx.body && ctx.body.value;
    if (v && v.duration > 30) throw new Error("invalid duration");
    return {kind: "submit", model: v.model, action: "generate", requestBody: v};
  },
  status(ctx, task) { return {id: task.task_id}; },
};
export function buildSubmitRequest() { return {url: "https://vendor.example/v1/videos", method: "POST"}; }
export function parseSubmitResponse() { return {taskId: "t1"}; }
export function buildQueryRequest() { return {url: "https://vendor.example/v1/videos/t1", method: "GET"}; }
export function parseTaskResult() { return {status: "QUEUED"}; }
export function listArtifacts() { return []; }
export function buildContentRequest() { return {url: "https://vendor.example/v1/videos/t1.mp4", method: "GET"}; }
`
	activePlugin := compileTaskRoutePlugin(t, activeSource)

	unboundLazySource := `
export const meta = {
  apiVersion: 1, key: "unbound-lazy", name: "Unbound", version: "1.0.0",
  author: {name: "Test"},
  models: ["shared-video"], fetchMode: "per_task",
  routes: [{method: "POST", path: "/probe/v3/tasks", type: "submit", decode: "createTask", render: "status"}],
  protocols: ["openai_video"],
};
export const protocols = {
  openai_video: {
    decodeRequest(ctx) {
      return {kind: "submit", model: ctx.model, action: "generate", requestBody: ctx.body.value};
    },
    render(ctx, task) { return {id: task.task_id}; },
  },
};
export const native = {
  createTask(ctx) {
    return {kind: "submit", model: ctx.body.value.model, action: "generate", requestBody: ctx.body.value};
  },
  status(ctx, task) { return {id: task.task_id}; },
};
export function buildSubmitRequest() { return {url: "https://vendor.example/v1/videos", method: "POST"}; }
export function parseSubmitResponse() { return {taskId: "t1"}; }
export function buildQueryRequest() { return {url: "https://vendor.example/v1/videos/t1", method: "GET"}; }
export function parseTaskResult() { return {status: "QUEUED"}; }
export function listArtifacts() { return []; }
export function buildContentRequest() { return {url: "https://vendor.example/v1/videos/t1.mp4", method: "GET"}; }
`
	unboundLazyPlugin := compileTaskRoutePlugin(t, unboundLazySource)

	t.Run("native vendor route returns 400 invalid duration without leaking unbound sibling", func(t *testing.T) {
		router := sharedTaskPluginRouteRouter(t, unboundLazyPlugin, activePlugin)
		rec := performSharedRouteRequest(router, http.MethodPost, "/probe/v3/tasks", `{"model":"shared-video","duration":999}`)
		assert.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
		assert.Contains(t, rec.Body.String(), "invalid duration")
		assert.NotContains(t, rec.Body.String(), "unbound-lazy")
		assert.NotContains(t, rec.Body.String(), "active-video:")
	})

	t.Run("host protocol endpoint filters out unbound sibling so 400 invalid duration is returned immediately", func(t *testing.T) {
		reg := jsplugin.NewRegistry()
		_, err := reg.Register(activeSource, jsplugin.Options{})
		require.NoError(t, err)
		_, err = reg.Register(unboundLazySource, jsplugin.Options{})
		require.NoError(t, err)
		gen := reg.Generation()
		require.NotNil(t, gen)

		candidates := gen.LookupEndpointCandidates(http.MethodPost, "/v1/videos", "shared-video")
		require.Len(t, candidates, 2)

		router := gin.New()
		router.POST("/v1/videos", func(c *gin.Context) {
			c.Set(jsplugin.ContextKeyPinnedEndpoint, jsplugin.PinnedEndpoint{
				Generation: gen,
				Plugin:     candidates[0].Plugin,
				Protocol:   candidates[0].Protocol,
				Operation:  candidates[0].Operation,
				Model:      "shared-video",
				Candidates: candidates,
			})
			c.Next()
		}, PrepareTaskPluginEndpoint(), func(c *gin.Context) {
			c.Status(http.StatusAccepted)
		})

		req := httptest.NewRequest(http.MethodPost, "/v1/videos", strings.NewReader(`{"model":"shared-video","duration":999}`))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
		assert.Contains(t, rec.Body.String(), "invalid duration")
		assert.NotContains(t, rec.Body.String(), "unbound-lazy")
	})
}
