package service

import (
	"fmt"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

// BuildAdminChannelUpstreamInfo builds AdminUpstreamDebugInfo from a selected or cached channel.
func BuildAdminChannelUpstreamInfo(channel *model.Channel, originModel, pluginKey string) common.AdminUpstreamDebugInfo {
	info := common.AdminUpstreamDebugInfo{
		Plugin:      strings.TrimSpace(pluginKey),
		OriginModel: strings.TrimSpace(originModel),
	}
	if channel == nil {
		info.Code = "unrouted"
		return info
	}
	info.ChannelID = channel.Id
	if channel.Id > 0 {
		info.Code = fmt.Sprintf("ch_%d", channel.Id)
	} else {
		info.Code = "unrouted"
	}
	info.ChannelName = strings.TrimSpace(channel.Name)
	info.ChannelType = channel.Type

	baseURL := strings.TrimSpace(channel.GetBaseURL())
	if baseURL == "" && channel.Type > 0 {
		baseURL = constant.GetChannelBaseURL(channel.Type)
	}
	info.UpstreamHost = common.ExtractSafeUpstreamHost(baseURL)

	if info.Plugin == "" && channel.Type == constant.ChannelTypeTaskPlugin {
		info.Plugin = strings.TrimSpace(channel.GetSetting().TaskPluginKey)
	}

	if channel.Id > 0 {
		info.PassageID = channel.Id
		if book, err := model.ChannelPrices(); err == nil && book != nil {
			if passageID := book.PassageID(channel.Id); passageID > 0 {
				info.PassageID = passageID
			}
		}
		if info.PassageID == channel.Id {
			info.PassageName = info.ChannelName
		} else if passageCh, err := model.CacheGetChannel(info.PassageID); err == nil && passageCh != nil {
			info.PassageName = strings.TrimSpace(passageCh.Name)
		}
	}
	return info
}

// BuildAdminTaskUpstreamInfo builds AdminUpstreamDebugInfo for a persisted async task
// (video / image / Suno / task plugin) so task queries, list endpoints, and failure
// responses expose exact upstream channel & raw upstream failure diagnostics to admins.
func BuildAdminTaskUpstreamInfo(task *model.Task) *common.AdminUpstreamDebugInfo {
	if task == nil {
		return nil
	}
	var ch *model.Channel
	if task.ChannelId > 0 {
		if loaded, err := model.CacheGetChannel(task.ChannelId); err == nil && loaded != nil {
			ch = loaded
		} else if loaded, err := model.GetChannelById(task.ChannelId, false); err == nil && loaded != nil {
			ch = loaded
		}
	}

	pluginKey := strings.TrimSpace(string(task.Platform))
	if task.PrivateData.Execution != nil && task.PrivateData.Execution.TaskPlugin != nil {
		if key := strings.TrimSpace(task.PrivateData.Execution.TaskPlugin.Key); key != "" {
			pluginKey = key
		}
	}

	info := BuildAdminChannelUpstreamInfo(ch, task.Properties.OriginModelName, pluginKey)
	if task.ChannelId > 0 && info.ChannelID == 0 {
		info.ChannelID = task.ChannelId
		info.Code = fmt.Sprintf("ch_%d", task.ChannelId)
	}
	if upstreamModel := strings.TrimSpace(task.Properties.UpstreamModelName); upstreamModel != "" {
		info.UpstreamModel = upstreamModel
	} else if info.OriginModel != "" {
		info.UpstreamModel = info.OriginModel
	}
	if upstreamTaskID := strings.TrimSpace(task.GetUpstreamTaskID()); upstreamTaskID != "" {
		info.UpstreamTaskID = upstreamTaskID
	}

	if task.Status == model.TaskStatusFailure {
		var secrets []string
		if task.PrivateData.Key != "" {
			secrets = append(secrets, task.PrivateData.Key)
		}
		if ch != nil && ch.Key != "" {
			secrets = append(secrets, ch.Key)
		}
		if rawReason := strings.TrimSpace(task.FailReason); rawReason != "" {
			info.UpstreamError = common.SanitizeAdminUpstreamText(rawReason, secrets...)
		}
	}
	return &info
}

// RecordAdminTaskUpstream populates the Gin context's AdminUpstreamState from a persisted task.
func RecordAdminTaskUpstream(c *gin.Context, task *model.Task) {
	if !common.IsAdminTokenRequest(c) || task == nil {
		return
	}
	info := BuildAdminTaskUpstreamInfo(task)
	if info == nil {
		return
	}
	if task.PrivateData.Key != "" {
		common.RecordAdminUpstreamSecret(c, task.PrivateData.Key)
	}
	common.RecordAdminUpstreamChannel(c, *info)
}
