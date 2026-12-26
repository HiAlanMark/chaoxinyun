package controller

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/relay"
	"github.com/QuantumNous/new-api/relay/channel/ai360"
	"github.com/QuantumNous/new-api/relay/channel/lingyiwanwu"
	"github.com/QuantumNous/new-api/relay/channel/minimax"
	"github.com/QuantumNous/new-api/relay/channel/moonshot"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/samber/lo"
)

// https://platform.openai.com/docs/api-reference/models/list

var openAIModels []dto.OpenAIModels
var openAIModelsMap map[string]dto.OpenAIModels
var channelId2Models map[int][]string

func init() {
	// https://platform.openai.com/docs/models/model-endpoint-compatibility
	for i := range constant.APITypeDummy {
		if i == constant.APITypeAIProxyLibrary {
			continue
		}
		adaptor := relay.GetAdaptor(i)
		channelName := adaptor.GetChannelName()
		modelNames := adaptor.GetModelList()
		for _, modelName := range modelNames {
			openAIModels = append(openAIModels, dto.OpenAIModels{
				Id:      modelName,
				Object:  "model",
				Created: 1626777600,
				OwnedBy: channelName,
			})
		}
	}
	for _, modelName := range ai360.ModelList {
		openAIModels = append(openAIModels, dto.OpenAIModels{
			Id:      modelName,
			Object:  "model",
			Created: 1626777600,
			OwnedBy: ai360.ChannelName,
		})
	}
	for _, modelName := range moonshot.ModelList {
		openAIModels = append(openAIModels, dto.OpenAIModels{
			Id:      modelName,
			Object:  "model",
			Created: 1626777600,
			OwnedBy: moonshot.ChannelName,
		})
	}
	for _, modelName := range lingyiwanwu.ModelList {
		openAIModels = append(openAIModels, dto.OpenAIModels{
			Id:      modelName,
			Object:  "model",
			Created: 1626777600,
			OwnedBy: lingyiwanwu.ChannelName,
		})
	}
	for _, modelName := range minimax.ModelList {
		openAIModels = append(openAIModels, dto.OpenAIModels{
			Id:      modelName,
			Object:  "model",
			Created: 1626777600,
			OwnedBy: minimax.ChannelName,
		})
	}
	for modelName, _ := range constant.MidjourneyModel2Action {
		openAIModels = append(openAIModels, dto.OpenAIModels{
			Id:      modelName,
			Object:  "model",
			Created: 1626777600,
			OwnedBy: "midjourney",
		})
	}
	openAIModelsMap = make(map[string]dto.OpenAIModels)
	for _, aiModel := range openAIModels {
		openAIModelsMap[aiModel.Id] = aiModel
	}
	channelId2Models = make(map[int][]string)
	for i := 1; i <= constant.ChannelTypeDummy; i++ {
		apiType, success := common.ChannelType2APIType(i)
		if !success || apiType == constant.APITypeAIProxyLibrary {
			if models := channelTypePluginModels(i); len(models) > 0 {
				channelId2Models[i] = models
			}
			continue
		}
		meta := &relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{
			ChannelType: i,
		}}
		adaptor := relay.GetAdaptor(apiType)
		adaptor.Init(meta)
		channelId2Models[i] = adaptor.GetModelList()
		if len(channelId2Models[i]) == 0 {
			if models := channelTypePluginModels(i); len(models) > 0 {
				channelId2Models[i] = models
			}
		}
	}
	openAIModels = lo.UniqBy(openAIModels, func(m dto.OpenAIModels) string {
		return m.Id
	})
}

// channelTypePluginModels lists the models of every plugin declaring a
// built-in channel type, each once, in plugin key order.
func channelTypePluginModels(channelType int) []string {
	var models []string
	for _, plugin := range jsplugin.DefaultRegistry.PluginsByChannelType(channelType) {
		for _, name := range plugin.Meta.Models {
			if !slices.Contains(models, name) {
				models = append(models, name)
			}
		}
	}
	return models
}

func channelOwnerName(channelType int) string {
	apiType, success := common.ChannelType2APIType(channelType)
	if !success {
		return strings.ToLower(constant.GetChannelTypeName(channelType))
	}
	adaptor := relay.GetAdaptor(apiType)
	if adaptor == nil {
		return strings.ToLower(constant.GetChannelTypeName(channelType))
	}
	adaptor.Init(&relaycommon.RelayInfo{ChannelMeta: &relaycommon.ChannelMeta{
		ChannelType: channelType,
	}})
	if name := strings.TrimSpace(adaptor.GetChannelName()); name != "" {
		return name
	}
	return strings.ToLower(constant.GetChannelTypeName(channelType))
}

func getPreferredModelOwners(modelNames []string, groups []string) map[string]string {
	channelTypes, err := model.GetPreferredModelOwnerChannelTypes(modelNames, groups)
	if err != nil {
		common.SysLog(common.LogText("GetPreferredModelOwnerChannelTypes error: %v", err))
		return map[string]string{}
	}

	ownerByChannelType := make(map[int]string)
	owners := make(map[string]string, len(channelTypes))
	for modelName, channelType := range channelTypes {
		owner, ok := ownerByChannelType[channelType]
		if !ok {
			owner = channelOwnerName(channelType)
			ownerByChannelType[channelType] = owner
		}
		if owner != "" {
			owners[modelName] = owner
		}
	}
	return owners
}

func buildOpenAIModel(modelName string, ownerByModel map[string]string) dto.OpenAIModels {
	var oaiModel dto.OpenAIModels
	if staticModel, ok := openAIModelsMap[modelName]; ok {
		oaiModel = staticModel
	} else {
		oaiModel = dto.OpenAIModels{
			Id:      modelName,
			Object:  "model",
			Created: 1626777600,
			OwnedBy: "custom",
		}
	}
	if owner, ok := ownerByModel[modelName]; ok && owner != "" {
		oaiModel.OwnedBy = owner
	}
	oaiModel.SupportedEndpointTypes = model.GetModelSupportEndpointTypes(modelName)
	return oaiModel
}

type modelListGroups struct {
	userGroup   string
	tokenGroup  string
	ownerGroups []string
}

func getModelListGroups(c *gin.Context) (modelListGroups, error) {
	tokenGroup := common.GetContextKeyString(c, constant.ContextKeyTokenGroup)
	userGroup := common.GetContextKeyString(c, constant.ContextKeyUserGroup)
	if userGroup == "" && (tokenGroup == "" || tokenGroup == "auto") {
		var err error
		userGroup, err = model.GetUserGroup(c.GetInt("id"), false)
		if err != nil {
			return modelListGroups{}, err
		}
	}

	if tokenGroup == "auto" {
		return modelListGroups{
			userGroup:   userGroup,
			tokenGroup:  tokenGroup,
			ownerGroups: service.GetRequestAutoGroups(c, userGroup),
		}, nil
	}

	group := strings.TrimSpace(userGroup)
	if group == "" {
		group = "default"
	}
	ownerGroups := []string{group}
	if tokenGroup != "" && tokenGroup != group {
		ownerGroups = []string{tokenGroup}
	} else if group != "default" && !setting.IsRestrictedGroup(group) && service.GroupInUserUsableGroups(group, "default") {
		ownerGroups = []string{group, "default"}
	}
	return modelListGroups{
		userGroup:   userGroup,
		tokenGroup:  tokenGroup,
		ownerGroups: ownerGroups,
	}, nil
}

// modelListPolicy applies the same token and pricing visibility rules to
// the host model lists and to plugin-native model discovery.
type modelListPolicy struct {
	acceptUnsetPrice bool
	limited          bool
	models           map[string]bool
	taskPrice        func(string) bool
}

func requestModelListPolicy(c *gin.Context, ownerGroups []string) modelListPolicy {
	acceptUnsetRatioModel := operation_setting.SelfUseModeEnabled
	if !acceptUnsetRatioModel {
		userId := c.GetInt("id")
		if userId > 0 {
			userSettings, _ := model.GetUserSetting(userId, false)
			if userSettings.AcceptUnsetRatioModel {
				acceptUnsetRatioModel = true
			}
		}
	}

	limits, _ := common.GetContextKeyType[map[string]bool](c, constant.ContextKeyTokenModelLimit)
	// Only read the pricing cache when a model has no global rate. The
	// closure is local to this request, including for plugin discovery.
	var taskPrices map[string]bool
	return modelListPolicy{
		taskPrice: func(name string) bool {
			if taskPrices == nil {
				taskPrices = pricedTaskModels(model.GetPricing(), ownerGroups)
			}
			return taskPrices[name]
		},
		acceptUnsetPrice: acceptUnsetRatioModel,
		limited:          common.GetContextKeyBool(c, constant.ContextKeyTokenModelLimitEnabled),
		models:           limits,
	}
}

func (p modelListPolicy) allows(name string) bool {
	if p.limited && !p.models[name] && !p.models[ratio_setting.RoutingMatchModelName(name)] {
		return false
	}
	return p.acceptUnsetPrice || helper.HasModelBillingConfig(name) || (p.taskPrice != nil && p.taskPrice(name))
}

func resolveAuthorizedUserModels(c *gin.Context) ([]string, []string, error) {
	groups, err := getModelListGroups(c)
	if err != nil {
		return nil, nil, err
	}
	ownerGroups := groups.ownerGroups
	tokenChannelID := c.GetInt("token_channel_id")
	effectiveGroups := ownerGroups
	if tokenChannelID > 0 && (groups.tokenGroup == "" || groups.tokenGroup == "default") && groups.userGroup != "" && !slices.Contains(effectiveGroups, groups.userGroup) {
		effectiveGroups = append(slices.Clone(effectiveGroups), groups.userGroup)
	}
	models := service.GetGroupsEnabledModels(effectiveGroups)
	book, _ := model.ChannelPrices()
	if tokenChannelID > 0 {
		if book != nil && !book.AllowsGroup(tokenChannelID, groups.userGroup) {
			models = nil
		} else {
			memberIDs := []int{tokenChannelID}
			if book != nil {
				memberIDs = book.PassageMemberIDs(tokenChannelID)
			}
			filtered := make([]string, 0, len(models))
			for _, m := range models {
				servedByPassage := slices.ContainsFunc(memberIDs, func(cid int) bool {
					return model.IsChannelEnabledForAnyGroupModel(effectiveGroups, m, cid)
				})
				if servedByPassage && (book == nil || book.AllowsGroupModel(tokenChannelID, groups.userGroup, m)) {
					filtered = append(filtered, m)
				}
			}
			models = filtered
		}
	} else if book != nil && len(book.Rules) > 0 {
		allowedSet := make(map[string]bool)
		for _, p := range model.GetPricing() {
			if len(p.Bindings) == 0 || slices.ContainsFunc(p.Bindings, func(b model.PricingBinding) bool {
				return slices.Contains(ownerGroups, b.Group) && book.AllowsGroupModel(b.ID, groups.userGroup, p.ModelName)
			}) {
				allowedSet[p.ModelName] = true
			}
		}
		filtered := make([]string, 0, len(models))
		for _, m := range models {
			if allowedSet[m] || allowedSet[model.CanonicalPublicModelID(m, false)] {
				filtered = append(filtered, m)
			}
		}
		models = filtered
	}
	policy := requestModelListPolicy(c, effectiveGroups)
	userModelNames := make([]string, 0, len(models))
	for _, modelName := range models {
		if !policy.allows(modelName) {
			continue
		}
		userModelNames = append(userModelNames, modelName)
	}
	return userModelNames, effectiveGroups, nil
}

func ListModels(c *gin.Context, modelType int) {
	userModelNames, ownerGroups, err := resolveAuthorizedUserModels(c)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{
			"success": false,
			"message": "get user group failed",
		})
		return
	}

	ownerByModel := map[string]string{}
	if len(ownerGroups) > 0 {
		ownerByModel = getPreferredModelOwners(userModelNames, ownerGroups)
	}
	userOpenAiModels := make([]dto.OpenAIModels, 0, len(userModelNames))
	for _, modelName := range userModelNames {
		userOpenAiModels = append(userOpenAiModels, buildOpenAIModel(modelName, ownerByModel))
	}

	switch modelType {
	case constant.ChannelTypeAnthropic:
		useranthropicModels := make([]dto.AnthropicModel, len(userOpenAiModels))
		for i, model := range userOpenAiModels {
			useranthropicModels[i] = dto.AnthropicModel{
				ID:          model.Id,
				CreatedAt:   time.Unix(int64(model.Created), 0).UTC().Format(time.RFC3339),
				DisplayName: model.Id,
				Type:        "model",
			}
		}
		firstID := ""
		lastID := ""
		if len(useranthropicModels) > 0 {
			firstID = useranthropicModels[0].ID
			lastID = useranthropicModels[len(useranthropicModels)-1].ID
		}
		c.JSON(200, gin.H{
			"data":     useranthropicModels,
			"first_id": firstID,
			"has_more": false,
			"last_id":  lastID,
		})
	case constant.ChannelTypeGemini:
		userGeminiModels := make([]dto.GeminiModel, len(userOpenAiModels))
		for i, model := range userOpenAiModels {
			userGeminiModels[i] = dto.GeminiModel{
				Name:        model.Id,
				DisplayName: model.Id,
			}
		}
		c.JSON(200, gin.H{
			"models":        userGeminiModels,
			"nextPageToken": nil,
		})
	default:
		c.JSON(200, gin.H{
			"success": true,
			"data":    userOpenAiModels,
			"object":  "list",
		})
	}
}

func ChannelListModels(c *gin.Context) {
	c.JSON(200, gin.H{
		"success": true,
		"data":    openAIModels,
	})
}

func DashboardListModels(c *gin.Context) {
	modelsByChannel := make(map[int][]string, len(channelId2Models))
	for channelType, models := range channelId2Models {
		modelsByChannel[channelType] = append([]string(nil), models...)
	}
	for channelType := 1; channelType <= constant.ChannelTypeDummy; channelType++ {
		if models := channelTypePluginModels(channelType); len(models) > 0 {
			modelsByChannel[channelType] = models
		}
	}
	c.JSON(200, gin.H{
		"success": true,
		"data":    modelsByChannel,
	})
}

func EnabledListModels(c *gin.Context) {
	c.JSON(200, gin.H{
		"success": true,
		"data":    model.GetEnabledModels(),
	})
}

func RetrieveModel(c *gin.Context, modelType int) {
	modelId := strings.TrimSpace(c.Param("model"))
	userModelNames, ownerGroups, err := resolveAuthorizedUserModels(c)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": types.OpenAIError{
				Message: "failed to resolve authorized models",
				Type:    "api_error",
				Code:    "internal_error",
			},
		})
		return
	}
	matchedName := ""
	canonicalTarget := model.CanonicalPublicModelID(modelId, false)
	for _, candidate := range userModelNames {
		if candidate == modelId {
			matchedName = candidate
			break
		}
		if matchedName == "" && (strings.EqualFold(candidate, modelId) || (canonicalTarget != "" && model.CanonicalPublicModelID(candidate, false) == canonicalTarget)) {
			matchedName = candidate
		}
	}
	if matchedName != "" {
		ownerByModel := map[string]string{}
		if len(ownerGroups) > 0 {
			ownerByModel = getPreferredModelOwners([]string{matchedName}, ownerGroups)
		}
		aiModel := buildOpenAIModel(matchedName, ownerByModel)
		// Preserve client's canonical query ID when an alias resolved cleanly.
		if canonicalTarget != "" && canonicalTarget == modelId {
			aiModel.Id = modelId
		}
		switch modelType {
		case constant.ChannelTypeAnthropic:
			c.JSON(http.StatusOK, dto.AnthropicModel{
				ID:          aiModel.Id,
				CreatedAt:   time.Unix(int64(aiModel.Created), 0).UTC().Format(time.RFC3339),
				DisplayName: aiModel.Id,
				Type:        "model",
			})
		case constant.ChannelTypeGemini:
			c.JSON(http.StatusOK, dto.GeminiModel{
				Name:        aiModel.Id,
				DisplayName: aiModel.Id,
			})
		default:
			c.JSON(http.StatusOK, aiModel)
		}
		return
	}
	openAIError := types.OpenAIError{
		Message: fmt.Sprintf("The model '%s' does not exist or you do not have access to it", modelId),
		Type:    "invalid_request_error",
		Param:   "model",
		Code:    "model_not_found",
	}
	c.JSON(http.StatusNotFound, gin.H{
		"error": openAIError,
	})
}
