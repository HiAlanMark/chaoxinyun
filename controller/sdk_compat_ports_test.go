package controller

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"sync/atomic"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	relaychannel "github.com/QuantumNous/new-api/relay/channel"
	"github.com/QuantumNous/new-api/service/arkmedia"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSeedance20LiteUsesOSSUploadProvider(t *testing.T) {
	assert.False(t, arkmedia.IsSeedance("doubao-seedance-2.0-lite"))
	assert.False(t, arkmedia.IsSeedance("seedance-2.0-lite"))
	assert.Equal(t, "oss", arkmedia.ProviderForModel("doubao-seedance-2.0-lite"))
	assert.Equal(t, "tos", arkmedia.ProviderForModel("doubao-seedance-2.5"))

	provider, ok := uploadProvider("doubao-seedance-2.0-lite", "", false)
	require.True(t, ok)
	assert.Equal(t, "oss", provider)

	_, mismatchOK := uploadProvider("doubao-seedance-2.0-lite", "tos", false)
	assert.False(t, mismatchOK)
}

func TestCredentiallessHeadFallsBackToGetWhenPresignedURLRejectsHead(t *testing.T) {
	task := setupPrivateChannelMediaTest(t)
	system_setting.GetFetchSetting().AllowPrivateIp = true
	system_setting.GetFetchSetting().AllowedPorts = []string{"1-65535"}

	var headCalls, getCalls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodHead {
			headCalls.Add(1)
			w.WriteHeader(http.StatusForbidden)
			return
		}
		getCalls.Add(1)
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("Content-Length", "82")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(bytes.Repeat([]byte("A"), 82))
	}))
	defer upstream.Close()

	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodHead, "/v1/tasks/"+task.TaskID+"/artifacts/image-1/content", nil)

	descriptor := &relaychannel.TaskContentRequest{
		URL:            upstream.URL + "/result.png?X-Oss-Signature=abc",
		Method:         http.MethodHead,
		Credentialless: true,
	}
	err := proxyTaskMedia(c, task, descriptor)
	require.NoError(t, err)
	assert.Equal(t, http.StatusOK, recorder.Code)
	assert.Equal(t, "image/png", recorder.Header().Get("Content-Type"))
	assert.Equal(t, "82", recorder.Header().Get("Content-Length"))
	assert.Empty(t, recorder.Body.String())
	assert.Equal(t, int32(1), headCalls.Load())
	assert.Equal(t, int32(1), getCalls.Load())
}

func TestListOpenAIVideosAndArkTasksAndMiniMaxFileContent(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.Task{}, &model.Channel{}))

	prevCrypto := common.CryptoSecret
	prevAddr := system_setting.ServerAddress
	common.CryptoSecret = "0123456789abcdef0123456789abcdef"
	system_setting.ServerAddress = "https://chaoxinyun.com"
	t.Cleanup(func() {
		common.CryptoSecret = prevCrypto
		system_setting.ServerAddress = prevAddr
	})

	videoTask := model.Task{
		TaskID:     "task_video_ok",
		Platform:   constant.TaskPlatform("cxy-video"),
		UserId:     42,
		ChannelId:  2,
		Action:     "text_to_video",
		Status:     model.TaskStatusSuccess,
		Progress:   "100%",
		CreatedAt:  1798000100,
		UpdatedAt:  1798000160,
		FinishTime: 1798000160,
		Properties: model.Properties{OriginModelName: "doubao-seedance-2.5"},
	}
	require.NoError(t, db.Create(&videoTask).Error)

	imageTask := model.Task{
		TaskID:     "task_image_skip",
		Platform:   constant.TaskPlatform("yike"),
		UserId:     42,
		ChannelId:  3,
		Action:     "text_to_image",
		Status:     model.TaskStatusSuccess,
		CreatedAt:  1798000200,
		Properties: model.Properties{OriginModelName: "qwen-image-3.0"},
	}
	require.NoError(t, db.Create(&imageTask).Error)

	otherUserTask := model.Task{
		TaskID:     "task_other_user",
		Platform:   constant.TaskPlatform("cxy-video"),
		UserId:     99,
		ChannelId:  2,
		Action:     "text_to_video",
		Status:     model.TaskStatusSuccess,
		CreatedAt:  1798000300,
		Properties: model.Properties{OriginModelName: "happywan"},
	}
	require.NoError(t, db.Create(&otherUserTask).Error)

	engine := gin.New()
	engine.Use(func(c *gin.Context) {
		c.Set("id", 42)
		c.Set("token_id", 7)
		c.Next()
	})
	engine.GET("/v1/videos", ListOpenAIVideos)
	engine.GET("/api/v3/contents/generations/tasks", ListArkContentGenerationTasks)
	engine.GET("/v1/files/retrieve_content", MiniMaxRetrieveFileContent)

	// 1. OpenAI GET /v1/videos
	w1 := httptest.NewRecorder()
	engine.ServeHTTP(w1, httptest.NewRequest(http.MethodGet, "/v1/videos?limit=10", nil))
	require.Equal(t, http.StatusOK, w1.Code, w1.Body.String())
	var openAIList struct {
		Object  string           `json:"object"`
		Data    []map[string]any `json:"data"`
		HasMore bool             `json:"has_more"`
		FirstID string           `json:"first_id"`
		LastID  string           `json:"last_id"`
	}
	require.NoError(t, json.Unmarshal(w1.Body.Bytes(), &openAIList))
	assert.Equal(t, "list", openAIList.Object)
	require.Len(t, openAIList.Data, 1)
	assert.Equal(t, "task_video_ok", openAIList.Data[0]["id"])
	assert.Equal(t, "video", openAIList.Data[0]["object"])
	assert.Equal(t, "completed", openAIList.Data[0]["status"])
	assert.Contains(t, openAIList.Data[0]["video_url"], "/v1/tasks/task_video_ok/artifacts/video/content?access=")

	// 2. Volcengine Ark GET /api/v3/contents/generations/tasks
	w2 := httptest.NewRecorder()
	engine.ServeHTTP(w2, httptest.NewRequest(http.MethodGet, "/api/v3/contents/generations/tasks?filter.status=succeeded&filter.model=doubao-seedance-2.5", nil))
	require.Equal(t, http.StatusOK, w2.Code, w2.Body.String())
	var arkList struct {
		Total int              `json:"total"`
		Items []map[string]any `json:"items"`
	}
	require.NoError(t, json.Unmarshal(w2.Body.Bytes(), &arkList))
	assert.Equal(t, 1, arkList.Total)
	require.Len(t, arkList.Items, 1)
	assert.Equal(t, "task_video_ok", arkList.Items[0]["id"])
	assert.Equal(t, "succeeded", arkList.Items[0]["status"])

	// 3. MiniMax GET /v1/files/retrieve_content without file_id returns native 2013
	w3 := httptest.NewRecorder()
	engine.ServeHTTP(w3, httptest.NewRequest(http.MethodGet, "/v1/files/retrieve_content", nil))
	require.Equal(t, http.StatusOK, w3.Code)
	assert.Contains(t, w3.Body.String(), `"status_code":2013`)

	// Ensure unused imports helper compiles cleanly for multipart helper check
	img := image.NewRGBA(image.Rect(0, 0, 4, 4))
	img.Set(0, 0, color.RGBA{R: 1, G: 2, B: 3, A: 255})
	var pngBuf bytes.Buffer
	require.NoError(t, png.Encode(&pngBuf, img))
	var mpBuf bytes.Buffer
	mw := multipart.NewWriter(&mpBuf)
	hdr := make(textproto.MIMEHeader)
	hdr.Set("Content-Disposition", `form-data; name="image"; filename="test.png"`)
	hdr.Set("Content-Type", "image/png")
	part, err := mw.CreatePart(hdr)
	require.NoError(t, err)
	_, err = part.Write(pngBuf.Bytes())
	require.NoError(t, err)
	require.NoError(t, mw.Close())
	assert.Positive(t, mpBuf.Len())
}
