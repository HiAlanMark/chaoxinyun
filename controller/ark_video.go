package controller

import (
	"errors"
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/arkmedia"
	"github.com/gin-gonic/gin"
)

func arkAssetError(c *gin.Context, err error) {
	status, code, detail := http.StatusBadRequest, "invalid_video_asset", "Use an unexpired 2-30 second Seedance reference video."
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
		ContentType string `json:"content_type"`
		Size        int64  `json:"size"`
	}
	if c.ContentType() != "application/json" || common.DecodeJsonBody(http.MaxBytesReader(c.Writer, c.Request.Body, 2048), &input) != nil || input.Size < 1 || input.Size > arkmedia.MaxBytes {
		c.JSON(400, gin.H{"error": gin.H{"code": "invalid_upload", "message": "Send content_type and size in bytes (1–52428800) as JSON."}})
		return
	}
	groups, err := getModelListGroups(c)
	if err != nil {
		arkAssetError(c, arkmedia.ErrUnavailable)
		return
	}
	policy := requestModelListPolicy(c, groups.ownerGroups)
	allowed := false
	for _, name := range service.GetGroupsEnabledModels(groups.ownerGroups) {
		if strings.Contains(strings.ToLower(name), "seedance") && policy.allows(name) {
			allowed = true
			break
		}
	}
	if !allowed || common.GetContextKeyInt(c, constant.ContextKeyUserQuota) <= 0 {
		c.JSON(http.StatusForbidden, gin.H{"error": gin.H{"code": "video_upload_forbidden", "message": "Seedance access and a positive balance are required."}})
		return
	}
	upload, err := arkmedia.Default().NewUpload(arkmedia.Owner{UserID: c.GetInt("id"), TokenID: c.GetInt("token_id")}, input.ContentType, input.Size)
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
	video, err := arkmedia.Default().Inspect(c.Request.Context(), arkmedia.Owner{UserID: c.GetInt("id"), TokenID: c.GetInt("token_id")}, c.Param("id"))
	if err != nil {
		arkAssetError(c, err)
		return
	}
	c.JSON(http.StatusOK, video)
}
