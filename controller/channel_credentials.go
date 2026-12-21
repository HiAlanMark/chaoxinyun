package controller

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/authz"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// UpdateChannelCredentials is deliberately separate from UpdateChannel.
// Only the supplied key and/or destination may change. A channel key read
// proof, a proof for another channel or an earlier payload cannot be used.
func UpdateChannelCredentials(c *gin.Context) {
	invalid := func() { common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage("Invalid parameters")) }
	forbidden := func() {
		common.ApiErrorStatus(c, http.StatusForbidden, common.NewMessage("Unauthorized, insufficient privileges"))
	}
	id, err := strconv.Atoi(c.Param("id"))
	var fields map[string]string
	if err != nil || id <= 0 || common.DecodeJsonBody(http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20), &fields) != nil || len(fields) == 0 {
		invalid()
		return
	}
	for k, v := range fields {
		if (k != "key" && k != "base_url") || strings.TrimSpace(v) == "" || strings.TrimSpace(v) != v || strings.ContainsRune(v, 0) {
			invalid()
			return
		}
	}
	key, endpoint := fields["key"], fields["base_url"]
	if endpoint != "" && (len(endpoint) > 2048 || !strings.HasPrefix(endpoint, "https://") || service.ValidateTaskArtifactBaseURL(endpoint) != nil) {
		invalid()
		return
	}
	actor, role := c.GetInt("id"), c.GetInt("role")
	canRead := authz.Can(actor, role, authz.ChannelSecretView)
	// A write-only operator may rotate a credential, but may not redirect a
	// previously stored key to an arbitrary host.
	if endpoint != "" && !canRead && key == "" {
		forbidden()
		return
	}
	ctx, err := common.Marshal(service.NewChannelCredentialContext(id, key, endpoint))
	if err != nil {
		writeSecurityOperationError(c, err)
		return
	}
	verified := middleware.RequireSecurityProof(c, service.VerificationOperation{Scope: service.VerificationScopeChannelCredentialsWrite, Context: ctx})
	if verified == nil {
		return
	}
	original, err := model.GetChannelById(id, true)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		common.ApiErrorStatus(c, http.StatusNotFound, common.NewMessage("Channel does not exist"))
		return
	}
	if err != nil {
		writeSecurityOperationError(c, err)
		return
	}
	// Managed login credentials have their own plugin lifecycle.
	if jsplugin.RedactCredentialLines(original.Key) != original.Key {
		forbidden()
		return
	}
	next := *original
	changed := make([]string, 0, 2)
	if endpoint != "" && endpoint != original.GetBaseURL() {
		if service.ValidateSSRFProtectedFetchURL(endpoint) != nil {
			invalid()
			return
		}
		next.BaseURL = &endpoint
		changed = append(changed, "base_url")
	}
	if key != "" && key != original.Key {
		next.Key = key
		next.Keys = nil
		changed = append(changed, "key")
		if !next.ChannelInfo.IsMultiKey && strings.ContainsAny(key, "\r\n") && !isStructuredChannelKey(key) {
			invalid()
			return
		}
		if service.CheckSubmittedPluginCredentials(next.Type, next.GetSetting().TaskPluginKey, key, original.Key) != nil {
			invalid()
			return
		}
	}
	if len(changed) == 0 {
		invalid()
		return
	}
	if validateChannel(&next, false) != nil {
		invalid()
		return
	}
	if key != "" && key != original.Key && checkPluginChannelKeys(c, &next, key, original.Key) != nil {
		invalid()
		return
	}
	_, err = model.UpdateChannelCredentialsLocked(id, func(stored *model.Channel) error {
		if stored.Type != original.Type || stored.Key != original.Key || !equalStringPtr(stored.BaseURL, original.BaseURL) ||
			!equalStringPtr(stored.Setting, original.Setting) || stored.OtherSettings != original.OtherSettings ||
			stored.ChannelInfo.IsMultiKey != original.ChannelInfo.IsMultiKey {
			return model.ErrChannelKeyChanged
		}
		if endpoint != "" {
			stored.BaseURL = &endpoint
		}
		if key != "" && stored.Key != key {
			if stored.ChannelInfo.IsMultiKey {
				if err := remapCredentialStatuses(stored, key); err != nil {
					return err
				}
			}
			stored.Key = key
		}
		return nil
	})
	if errors.Is(err, model.ErrChannelKeyChanged) {
		common.ApiErrorStatus(c, http.StatusConflict, common.NewMessage("Channel data has changed, please refresh and try again"))
		return
	}
	if errors.Is(err, errInvalidKeySet) {
		invalid()
		return
	}
	if err != nil {
		writeSecurityOperationError(c, err)
		return
	}
	if key != "" && key != original.Key {
		service.RevokeRemovedChannelCredentials(original, original.Key, key)
	}
	recordManageAudit(c, "channel.update", map[string]any{"id": id, "changed_fields": changed, "verification_method": verified.Method})
	common.ApiSuccess(c, nil)
}

func isStructuredChannelKey(key string) bool {
	var obj map[string]any
	return common.Unmarshal([]byte(key), &obj) == nil && obj != nil
}

var errInvalidKeySet = errors.New("invalid replacement key set")

// Preserve disablement for keys retained during a pool replacement, even
// when the user reorders lines. Removed keys leave no indexed state behind.
func remapCredentialStatuses(ch *model.Channel, replacement string) error {
	old := make(map[string]int)
	for i, k := range ch.GetKeys() {
		old[k] = i
	}
	next := (&model.Channel{Key: replacement}).GetKeys()
	if len(next) == 0 {
		return errInvalidKeySet
	}
	info := ch.ChannelInfo
	info.MultiKeySize = len(next)
	info.MultiKeyPollingIndex = 0
	info.MultiKeyStatusList = make(map[int]int)
	info.MultiKeyDisabledTime = make(map[int]int64)
	info.MultiKeyDisabledReason = make(map[int]string)
	seen := make(map[string]bool)
	for i, k := range next {
		if strings.TrimSpace(k) == "" || seen[k] {
			return errInvalidKeySet
		}
		seen[k] = true
		if j, ok := old[k]; ok {
			if v, ok := ch.ChannelInfo.MultiKeyStatusList[j]; ok {
				info.MultiKeyStatusList[i] = v
			}
			if v, ok := ch.ChannelInfo.MultiKeyDisabledTime[j]; ok {
				info.MultiKeyDisabledTime[i] = v
			}
			if v, ok := ch.ChannelInfo.MultiKeyDisabledReason[j]; ok {
				info.MultiKeyDisabledReason[i] = v
			}
		}
	}
	ch.ChannelInfo = info
	return nil
}
