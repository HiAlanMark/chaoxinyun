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
		Provider    string `json:"provider"`
		ContentType string `json:"content_type"`
		Size        int64  `json:"size"`
	}
	if c.ContentType() != "application/json" || common.DecodeJsonBody(http.MaxBytesReader(c.Writer, c.Request.Body, 2048), &input) != nil || input.Size < 1 || input.Size > arkmedia.MaxBytes {
		c.JSON(400, gin.H{"error": gin.H{"code": "invalid_upload", "message": "Send content_type and size in bytes (1–52428800) as JSON."}})
		return
	}
	input.Model = strings.TrimSpace(input.Model)
	provider, ok := uploadProvider(input.Model, input.Provider, true)
	if !ok {
		c.JSON(400, gin.H{"error": gin.H{"code": "invalid_upload", "message": "Use oss or tos and a compatible model if specified."}})
		return
	}
	allowed := permitsMediaUpload(mediaModelNames(c), input.Model, provider)
	if !allowed || common.GetContextKeyInt(c, constant.ContextKeyUserQuota) <= 0 {
		c.JSON(http.StatusForbidden, gin.H{"error": gin.H{"code": "video_upload_forbidden", "message": "Specify an available reference video model and use a project key with access and a positive balance."}})
		return
	}
	upload, err := arkmedia.NewAsset(&model.MediaAsset{Kind: "video", MIME: input.ContentType, Size: input.Size, UserID: c.GetInt("id"), TokenID: c.GetInt("token_id")}, provider)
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
	endpoints := []string{"/v1/videos", "/v1/images/edits", "/v1/images/generations"}
	for _, name := range service.GetGroupsEnabledModels(groups.ownerGroups) {
		if !policy.allows(name) {
			continue
		}
		canonical, ok := generation.CanonicalModel(name)
		if !ok || canonical == "WonderVSR-Pro" {
			continue
		}
		matched := false
		for _, endpoint := range endpoints {
			for _, binding := range generation.LookupEndpointCandidates(http.MethodPost, endpoint, canonical) {
				if binding.Plugin.Meta.Key == "cxy-video" || binding.Plugin.Meta.Key == "yike" {
					matched = true
					break
				}
			}
			if matched {
				names = append(names, name)
				break
			}
		}
	}
	return names
}

// The legacy video-only endpoint defaults to TOS when both fields are omitted.
func uploadProvider(name, provider string, legacyVideo bool) (string, bool) {
	if len(name) > 180 || strings.TrimSpace(name) != name || (provider != "" && provider != "oss" && provider != "tos") {
		return "", false
	}
	if name == "" {
		if provider == "" && legacyVideo {
			return "tos", true
		}
		return provider, provider != ""
	}
	expected := arkmedia.ProviderForModel(name)
	if provider != "" && provider != expected {
		return "", false
	}
	return expected, true
}

// Restrict storage to the same group and API-key policy as model uploads.
func permitsMediaUpload(models []string, name, provider string) bool {
	for _, m := range models {
		if arkmedia.ProviderForModel(m) == provider && (name == "" || strings.EqualFold(m, name)) {
			return true
		}
	}
	return false
}
