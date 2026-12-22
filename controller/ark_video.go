package controller

import (
	"errors"
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/arkmedia"
	"github.com/gin-gonic/gin"
)

func arkAssetError(c *gin.Context, err error) {
	status, code, detail := http.StatusBadRequest, "invalid_video_asset", "Check the video track, format, duration and expiration of this reference."
	switch {
	case errors.Is(err, arkmedia.ErrMissing):
		status, code, detail = 404, "video_asset_not_found", "Upload not found for this API key."
	case errors.Is(err, arkmedia.ErrUnavailable):
		status, code, detail = 503, "video_library_unavailable", "Video library temporarily unavailable."
	}
	c.JSON(status, gin.H{"error": gin.H{"code": code, "message": detail}})
}

// Both operations are API-key only. A signed PUT grants access to a single
// new object, so check model visibility before issuing one.
func CreateArkUpload(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	var input struct {
		Model       string `json:"model"`
		ContentType string `json:"content_type"`
		Size        int64  `json:"size"`
	}
	if c.ContentType() != "application/json" || common.DecodeJsonBody(http.MaxBytesReader(c.Writer, c.Request.Body, 2048), &input) != nil || input.Size < 1 || input.Size > arkmedia.MaxBytes {
		c.JSON(400, gin.H{"error": gin.H{"code": "invalid_upload", "message": "Send content_type and size in bytes (1–52428800) as JSON."}})
		return
	}
	input.Model = strings.TrimSpace(input.Model)
	allowed := allowedMediaModel(c, input.Model)
	if !allowed || common.GetContextKeyInt(c, constant.ContextKeyUserQuota) <= 0 {
		c.JSON(http.StatusForbidden, gin.H{"error": gin.H{"code": "video_upload_forbidden", "message": "Specify an available reference video model and use a project key with access and a positive balance."}})
		return
	}
	upload, err := arkmedia.NewAsset(&model.MediaAsset{Kind: "video", MIME: input.ContentType, Size: input.Size, UserID: c.GetInt("id"), TokenID: c.GetInt("token_id")}, input.Model)
	if errors.Is(err, model.ErrMediaCapacity) {
		mediaFail(c, err)
		return
	}
	if errors.Is(err, arkmedia.ErrInvalid) {
		c.JSON(400, gin.H{"error": gin.H{"code": "invalid_upload", "message": "Supported content_type values are video/mp4, video/quicktime and video/webm."}})
		return
	}
	if err != nil {
		arkAssetError(c, err)
		return
	}
	c.JSON(http.StatusOK, upload)
}

func GetArkVideoInfo(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	a, err := model.FindMedia(c.GetInt("id"), c.GetInt("token_id"), c.Param("id"))
	if err != nil || a.Kind != "video" {
		arkAssetError(c, arkmedia.ErrMissing)
		return
	}
	if err = arkmedia.InspectAsset(c.Request.Context(), &a); err != nil {
		arkAssetError(c, err)
		return
	}
	c.JSON(200, arkmedia.Video{ID: a.ID, Seconds: a.Seconds, Width: a.Width, Height: a.Height, Expires: a.Expires})
}
func mediaModelNames(c *gin.Context) []string {
	names := []string{}
	groups, err := getModelListGroups(c)
	if err != nil {
		return names
	}
	policy := requestModelListPolicy(c, groups.ownerGroups)
	generation := jsplugin.DefaultRegistry.Generation()
	for _, name := range service.GetGroupsEnabledModels(groups.ownerGroups) {
		if !policy.allows(name) {
			continue
		}
		canonical, ok := generation.CanonicalModel(name)
		if !ok || canonical == "WonderVSR-Pro" {
			continue
		}
		for _, binding := range generation.LookupEndpointCandidates(http.MethodPost, "/v1/videos", canonical) {
			if binding.Plugin.Meta.Key == "cxy-video" || binding.Plugin.Meta.Key == "yike" {
				names = append(names, name)
				break
			}
		}
	}
	return names
}
func allowedMediaModel(c *gin.Context, name string) bool {
	for _, m := range mediaModelNames(c) {
		if strings.EqualFold(m, name) || (name == "" && arkmedia.IsSeedance(m)) {
			return true
		}
	}
	return false
}
