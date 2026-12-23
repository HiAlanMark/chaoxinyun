package controller

import (
	"context"
	"encoding/json"
	"io"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/arkmedia"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestMediaRange(t *testing.T) {
	for _, v := range []struct {
		h        string
		start, n int64
	}{{"", 0, 10}, {"bytes=0-0", 0, 1}, {"bytes=7-", 7, 3}, {"bytes=-4", 6, 4}, {"bytes=-40", 0, 10}, {"bytes=7-15", 7, 3}} {
		start, n, ok := mediaRange(v.h, 10)
		require.True(t, ok, v.h)
		require.Equal(t, v.start, start)
		require.Equal(t, v.n, n)
	}
	for _, h := range []string{"bytes=10-", "bytes=-0", "bytes=6-4", "bytes=1-3,6-8", "bytes=+3-5", "bytes=-", "items=4-5", "bytes=--2"} {
		_, _, ok := mediaRange(h, 10)
		require.False(t, ok, h)
	}
}
func TestMediaGateway(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.MediaAsset{}, &model.MediaRead{}, &model.MediaDay{}, &model.MediaGrant{}, &model.MediaOrder{}, &model.MediaTariff{}, &model.MediaTransfer{}))
	u := model.User{Username: "gateway-fixture", Quota: 500000, Status: common.UserStatusEnabled}
	require.NoError(t, db.Create(&u).Error)
	a := model.MediaAsset{ID: "img_fixture.png", MIME: "image/png", Kind: "image", State: "ready", Size: 10, TokenID: 7, UserID: u.Id, Expires: time.Now().Unix() + 1200}
	require.NoError(t, db.Create(&a).Error)
	link, err := arkmedia.DeliveryURL(a, "preview")
	require.NoError(t, err)
	r := gin.New()
	opens := 0
	handle := func(c *gin.Context) {
		deliverMedia(c, func(_ context.Context, asset model.MediaAsset, off, n int64) (io.ReadCloser, error) {
			opens++
			require.Equal(t, a.ID, asset.ID)
			require.EqualValues(t, 3, off)
			require.EqualValues(t, 6, n)
			return &arkmedia.ObjectRead{ReadCloser: io.NopCloser(strings.NewReader("345")), RequestID: "cloud-abc"}, nil
		})
	}
	r.GET("/api/media/read/:id", handle)
	r.HEAD("/api/media/read/:id", handle)
	invoke := func(method, path, span string, code int) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(method, path, nil)
		req.Header.Set("Range", span)
		r.ServeHTTP(w, req)
		require.Equal(t, code, w.Code)
		return w
	}
	invoke("GET", strings.Replace(link, "preview", "download", 1), "", 403)
	invoke("GET", link, "bytes=10-", 416)
	w := invoke("HEAD", link, "bytes=3-8", 206)
	require.Equal(t, "6", w.Header().Get("Content-Length"))
	require.Empty(t, w.Body.String())
	require.Zero(t, opens)
	var count int64
	require.NoError(t, db.Model(&model.MediaDay{}).Count(&count).Error)
	require.Zero(t, count)
	w = invoke("GET", link, "bytes=3-8", 206)
	require.Equal(t, "345", w.Body.String())
	require.Equal(t, 1, opens)
	var d model.MediaDay
	require.NoError(t, db.First(&d).Error)
	require.EqualValues(t, 3, d.PreviewBytes)
	require.EqualValues(t, 3, d.Bytes())
	require.NoError(t, db.Model(&model.MediaRead{}).Count(&count).Error)
	require.Zero(t, count)
	r.GET("/v1/assets/:id", func(c *gin.Context) { c.Set("id", u.Id); c.Set("token_id", 0); MediaDetail(c) })
	invoke("GET", "/v1/assets/"+a.ID, "", 404)
	r.GET("/v1/assets", func(c *gin.Context) { c.Set("id", u.Id); c.Set("token_id", 7); MediaList(c) })
	r.GET("/api/operations/media", AdminMediaList)
	w = invoke("GET", "/v1/assets?storage=temporary&type=image", "", 200)
	require.Contains(t, w.Body.String(), a.ID)
	require.NotContains(t, w.Body.String(), "orders")
	w = invoke("GET", "/api/operations/media?storage=paid", "", 200)
	require.NotContains(t, w.Body.String(), a.ID)
	require.Contains(t, w.Body.String(), "totals")
	w = invoke("GET", "/api/operations/media?user_id="+strconv.Itoa(u.Id), "", 200)
	require.Contains(t, w.Body.String(), a.ID)
	require.Contains(t, w.Body.String(), "days")
	require.NotContains(t, w.Body.String(), "sig=")
	r.GET("/api/user/media-traffic", func(c *gin.Context) { c.Set("id", u.Id); UserMediaTraffic(c) })
	r.GET("/api/operations/media-traffic", AdminMediaTraffic)
	// Multiple reads of the same file must remain attributable after deletion.
	var first model.MediaTransfer
	require.NoError(t, db.Where("asset_id = ?", a.ID).First(&first).Error)
	require.NoError(t, model.BeginMediaRead(u.Id, "another-range", 9, time.Unix(first.Started, 0)))
	require.NoError(t, model.CompleteMediaRead("another-range", "download", 7, a, "cloud-def"))
	require.NoError(t, model.RetireMedia(a, time.Now().Unix(), true))
	w = invoke("GET", "/api/user/media-traffic?day="+d.Day+"&asset_id="+a.ID, "", 200)
	var summary struct {
		Items  []model.MediaTransfer
		Bytes  int64
		Amount string `json:"amount_cny"`
	}
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &summary))
	require.Len(t, summary.Items, 2)
	require.EqualValues(t, 10, summary.Bytes)
	require.Equal(t, summary.Items[0].Amount().Add(summary.Items[1].Amount()).String(), summary.Amount)
	w = invoke("GET", "/api/user/media-traffic?day="+d.Day+"&asset_id=absent", "", 200)
	require.JSONEq(t, `{"items":[],"more":false,"bytes":0,"amount_cny":"0"}`, w.Body.String())
	w = invoke("GET", "/api/user/media-traffic?day="+d.Day+"&user_id=123", "", 200)
	require.Contains(t, w.Body.String(), a.ID)
	require.Contains(t, w.Body.String(), "\"bytes\":3")
	require.NotContains(t, w.Body.String(), "cloud-abc")
	w = invoke("GET", "/api/operations/media-traffic?day="+d.Day+"&user_id="+strconv.Itoa(u.Id), "", 200)
	require.Contains(t, w.Body.String(), "cloud-abc")
	w = invoke("GET", "/api/operations/media-traffic?day="+d.Day+"&user_id="+strconv.Itoa(u.Id+1), "", 200)
	require.NotContains(t, w.Body.String(), a.ID)
	invoke("GET", "/api/operations/media-traffic?day="+d.Day, "", 400)
	invoke("GET", link, "", 404)
	require.Equal(t, 1, opens)
}

func TestMediaPriceUpdateConflict(t *testing.T) {
	db := setupModelListControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.MediaTariff{}))
	r := gin.New()
	r.PUT("/prices", func(c *gin.Context) { c.Set("id", 101); UpdateMediaPrices(c) })
	r.GET("/prices", MediaPrices)
	update := func(body string, code int) {
		w := httptest.NewRecorder()
		req := httptest.NewRequest("PUT", "/prices", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(w, req)
		require.Equal(t, code, w.Code)
		if code == 409 {
			require.Contains(t, w.Body.String(), "media_price_changed")
		}
	}
	update(`{"revision":0,"storage_fen":15,"off_peak_fen":25,"peak_fen":0}`, 400)
	update(`{"revision":0,"storage_fen":16,"off_peak_fen":25,"peak_fen":50}`, 200)
	update(`{"revision":0,"storage_fen":18,"off_peak_fen":23,"peak_fen":45}`, 409)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest("GET", "/prices", nil))
	require.JSONEq(t, `{"revision":1,"storage_fen":16,"off_peak_fen":25,"peak_fen":50}`, w.Body.String())
}

func TestMediaUploadProvider(t *testing.T) {
	for _, tc := range []struct {
		name, store string
		legacy      bool
		want        string
	}{
		{"", "oss", false, "oss"}, {"", "tos", false, "tos"}, {"", "", false, ""}, {"", "", true, "tos"}, {"", "oss", true, "oss"},
		{"happywan", "", false, "oss"}, {"Wonder", "oss", false, "oss"}, {"doubao-seedance-2-0-260128", "", true, "tos"},
		{"tcs-seedance-2.0", "oss", false, ""}, {"happywan", "tos", true, ""}, {"", "other", false, ""}, {" ", "tos", false, ""},
	} {
		p, ok := uploadProvider(tc.name, tc.store, tc.legacy)
		require.Equal(t, tc.want, p)
		require.Equal(t, tc.want != "", ok)
	}
	permitted := []string{"happywan", "wan3.0"}
	require.True(t, permitsMediaUpload(permitted, "", "oss"))
	require.False(t, permitsMediaUpload(permitted, "", "tos"))
	require.False(t, permitsMediaUpload(permitted, "happywan-prime", "oss"))
	require.True(t, permitsMediaUpload([]string{"seedance-2-5"}, "", "tos"))
	require.False(t, permitsMediaUpload(nil, "", "oss"))
}
