package controller

import (
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

// Creation delegates only routing and initial credentials, never arbitrary
// model.Channel fields, plugin bindings, proxy settings or header overrides.
func CreateManagedChannel(c *gin.Context) {
	invalid := func() { common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage("Invalid parameters")) }
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20))
	var fields map[string]any
	var ch model.Channel
	if err != nil || common.Unmarshal(raw, &fields) != nil || common.Unmarshal(raw, &ch) != nil {
		invalid()
		return
	}
	for k := range fields {
		switch k {
		case "type", "name", "key", "base_url", "models", "group", "priority", "weight":
		default:
			invalid()
			return
		}
	}
	if _, ok := constant.ChannelTypeNames[ch.Type]; !ok || ch.Type <= 0 || ch.Type == constant.ChannelTypeTaskPlugin ||
		strings.TrimSpace(ch.Name) == "" || len(ch.Name) > 128 || strings.TrimSpace(ch.Key) == "" || strings.ContainsRune(ch.Key, 0) ||
		strings.TrimSpace(ch.Models) == "" || strings.TrimSpace(ch.Group) == "" {
		invalid()
		return
	}
	for _, g := range strings.Split(ch.Group, ",") {
		if !ratio_setting.ContainsGroupRatio(g) {
			invalid()
			return
		}
	}
	for _, m := range strings.Split(ch.Models, ",") {
		if strings.TrimSpace(m) == "" || strings.TrimSpace(m) != m {
			invalid()
			return
		}
	}
	endpoint := ""
	if ch.BaseURL != nil {
		endpoint = *ch.BaseURL
	}
	if endpoint == "" {
		if !strings.HasPrefix(constant.GetChannelBaseURL(ch.Type), "https://") {
			invalid()
			return
		}
		ch.BaseURL = nil
	} else if len(endpoint) > 2048 || !strings.HasPrefix(endpoint, "https://") || service.ValidateTaskArtifactBaseURL(endpoint) != nil {
		invalid()
		return
	}
	ctx, err := common.Marshal(service.ChannelCreateContext{RequestDigest: fmt.Sprintf("%x", sha256.Sum256(raw))})
	if err != nil {
		writeSecurityOperationError(c, err)
		return
	}
	if middleware.RequireSecurityProof(c, service.VerificationOperation{Scope: service.VerificationScopeChannelCreate, Context: ctx}) == nil {
		return
	}
	if endpoint != "" && service.ValidateSSRFProtectedFetchURL(endpoint) != nil {
		invalid()
		return
	}
	ch.Status = common.ChannelStatusEnabled
	mode := "single"
	if strings.Contains(ch.Key, "\n") && !isStructuredChannelKey(ch.Key) {
		mode = "multi_to_single"
	}
	insertChannelRequest(c, AddChannelRequest{Mode: mode, MultiKeyMode: constant.MultiKeyModeRandom, Channel: &ch})
}

func DeleteManagedChannel(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage("Invalid parameters"))
		return
	}
	ctx, err := common.Marshal(service.ChannelKeyReadContext{ChannelID: id})
	if err != nil {
		writeSecurityOperationError(c, err)
		return
	}
	if middleware.RequireSecurityProof(c, service.VerificationOperation{Scope: service.VerificationScopeChannelDelete, Context: ctx}) == nil {
		return
	}
	if _, err := model.GetChannelById(id, false); err != nil {
		common.ApiErrorStatus(c, http.StatusNotFound, common.NewMessage("Channel does not exist"))
		return
	}
	DeleteChannel(c)
}
