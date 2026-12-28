package controller

import (
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

type pricingSystemModel struct {
	ModelName   string `json:"model_name"`
	VendorID    int    `json:"vendor_id,omitempty"`
	Description string `json:"description,omitempty"`
	Tags        string `json:"tags,omitempty"`
}

func loadRegisteredSystemModels() ([]pricingSystemModel, map[string]pricingSystemModel, error) {
	var rows []model.Model
	if err := model.DB.Select("model_name", "vendor_id", "description", "tags").
		Where("status = ? AND name_rule = ?", 1, model.NameRuleExact).
		Order("model_name asc").
		Find(&rows).Error; err != nil {
		return nil, nil, err
	}
	list := make([]pricingSystemModel, 0, len(rows))
	byName := make(map[string]pricingSystemModel, len(rows))
	for _, row := range rows {
		name := strings.TrimSpace(row.ModelName)
		if name == "" {
			continue
		}
		if _, dup := byName[name]; dup {
			continue
		}
		item := pricingSystemModel{
			ModelName:   name,
			VendorID:    row.VendorID,
			Description: strings.TrimSpace(row.Description),
			Tags:        strings.TrimSpace(row.Tags),
		}
		list = append(list, item)
		byName[name] = item
	}
	return list, byName, nil
}

func standaloneModelPricing(name string, sysMeta map[string]pricingSystemModel) model.Pricing {
	p := model.Pricing{
		ModelName: name,
	}
	if meta, ok := sysMeta[name]; ok {
		p.VendorID = meta.VendorID
		p.Description = meta.Description
		p.Tags = meta.Tags
	}
	if mp, ok := ratio_setting.GetModelPrice(name, false); ok {
		p.ModelPrice = mp
		p.QuotaType = 1
	} else {
		mr, _, _ := ratio_setting.GetModelRatio(name)
		p.ModelRatio = mr
		p.CompletionRatio = ratio_setting.GetCompletionRatio(name)
		p.QuotaType = 0
	}
	if billingMode := billing_setting.GetBillingMode(name); billingMode == "tiered_expr" {
		if expr, ok := billing_setting.GetBillingExpr(name); ok && strings.TrimSpace(expr) != "" {
			p.BillingMode = billingMode
			p.BillingExpr = expr
		}
	}
	gen := jsplugin.DefaultRegistry.Generation()
	if plugin, ok := gen.GetByModel(name); ok && plugin != nil {
		schema, examples := plugin.Meta.UsageForModel(name)
		p.BillingUsageSchema = jsplugin.CloneUsageSchema(schema)
		p.BillingUsageExamples = jsplugin.CloneUsageExamples(examples)
	} else if target, resolved := model.ResolveTaskModelAlias(gen, name); resolved {
		if plugin, ok := gen.Get(target.PluginKey); ok && plugin != nil {
			schema, examples := plugin.Meta.UsageForModel(target.Declared)
			p.BillingUsageSchema = jsplugin.CloneUsageSchema(schema)
			p.BillingUsageExamples = jsplugin.CloneUsageExamples(examples)
		}
	}
	return p
}

type pricingChannel struct {
	ID           int                `json:"id"`
	Name         string             `json:"name"`
	Type         int                `json:"type,omitempty"`
	Status       int                `json:"status"`
	Priority     int64              `json:"priority,omitempty"`
	Weight       uint               `json:"weight,omitempty"`
	Tag          string             `json:"tag,omitempty"`
	Remark       string             `json:"remark,omitempty"`
	Groups       map[string]float64 `json:"groups"`
	ModelMapping map[string]string  `json:"model_mapping,omitempty"`
	Models       []model.Pricing    `json:"models"`
}

func pricingChannels() ([]pricingChannel, error) {
	var rows []model.Channel
	if err := model.DB.Select("id", "name", "type", "status", "priority", "weight", "tag", "remark", "group", "models", "model_mapping").Order("id").Find(&rows).Error; err != nil {
		return nil, err
	}
	prices := map[int][]model.Pricing{}
	knownByName := map[string]model.Pricing{}
	seenByChannel := map[int]map[string]bool{}
	for _, p := range model.GetPricing() {
		cleanCopy := p
		cleanCopy.Bindings = nil
		cleanCopy.Channels = nil
		knownByName[p.ModelName] = cleanCopy
		seen := map[int]bool{}
		for _, b := range p.Bindings {
			if seen[b.ID] {
				continue
			}
			if price, ok := p.ForBinding(b); ok {
				prices[b.ID] = append(prices[b.ID], price)
				seen[b.ID] = true
				if seenByChannel[b.ID] == nil {
					seenByChannel[b.ID] = map[string]bool{}
				}
				seenByChannel[b.ID][p.ModelName] = true
			}
		}
	}
	_, sysMetaByName, _ := loadRegisteredSystemModels()
	groups := ratio_setting.GetGroupRatioCopy()
	if _, ok := groups["default"]; !ok {
		groups["default"] = 1
	}
	result := make([]pricingChannel, 0, len(rows))
	for _, c := range rows {
		var mapping map[string]string
		if rawMap := strings.TrimSpace(c.GetModelMapping()); rawMap != "" && rawMap != "{}" {
			_ = common.UnmarshalJsonStr(rawMap, &mapping)
		}
		var priority int64
		if c.Priority != nil {
			priority = *c.Priority
		}
		var weight uint
		if c.Weight != nil {
			weight = *c.Weight
		}
		var tag string
		if c.Tag != nil {
			tag = strings.TrimSpace(*c.Tag)
		}
		var remark string
		if c.Remark != nil {
			remark = strings.TrimSpace(*c.Remark)
		}
		channelModels := append([]model.Pricing(nil), prices[c.Id]...)
		for _, mName := range normalizeModelNames(c.GetModels()) {
			if seenByChannel[c.Id][mName] {
				continue
			}
			if known, ok := knownByName[mName]; ok {
				channelModels = append(channelModels, known)
			} else {
				channelModels = append(channelModels, standaloneModelPricing(mName, sysMetaByName))
			}
			if seenByChannel[c.Id] == nil {
				seenByChannel[c.Id] = map[string]bool{}
			}
			seenByChannel[c.Id][mName] = true
		}
		channel := pricingChannel{
			ID:           c.Id,
			Name:         c.Name,
			Type:         c.Type,
			Status:       c.Status,
			Priority:     priority,
			Weight:       weight,
			Tag:          tag,
			Remark:       remark,
			Groups:       map[string]float64{},
			ModelMapping: mapping,
			Models:       channelModels,
		}
		for g, legacy := range groups {
			if g == "auto" {
				continue
			}
			channel.Groups[g] = legacy
		}
		slices.SortFunc(channel.Models, func(a, b model.Pricing) int { return strings.Compare(a.ModelName, b.ModelName) })
		result = append(result, channel)
	}
	return result, nil
}
func GetChannelPricing(c *gin.Context) {
	book, err := model.ChannelPrices()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	channels, err := pricingChannels()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	systemModels, _, err := loadRegisteredSystemModels()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{
		"rules":         book.Rules,
		"revision":      book.Revision,
		"channels":      channels,
		"vendors":       model.GetVendors(),
		"exchange":      operation_setting.USDExchangeRate,
		"system_models": systemModels,
	})
}
func UpdateChannelPricing(c *gin.Context) {
	var req struct {
		Revision string                   `json:"revision"`
		Rule     model.ChannelPricingRule `json:"rule"`
		Confirm  bool                     `json:"confirm"`
	}
	invalid := func() { c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "Invalid channel prices"}) }
	if err := common.DecodeJson(c.Request.Body, &req); err != nil || !req.Confirm || req.Revision == "" || req.Rule.ChannelID <= 0 {
		invalid()
		return
	}
	channels, err := pricingChannels()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	channelByID := make(map[int]pricingChannel, len(channels))
	for _, ch := range channels {
		channelByID[ch.ID] = ch
	}
	primaryCh, ok := channelByID[req.Rule.ChannelID]
	if !ok {
		invalid()
		return
	}
	memberIDs := req.Rule.MemberChannelIDs()
	prices := map[string]model.Pricing{}
	for _, cid := range memberIDs {
		memberCh, exists := channelByID[cid]
		if !exists {
			invalid()
			return
		}
		for _, p := range memberCh.Models {
			if _, seen := prices[p.ModelName]; !seen {
				prices[p.ModelName] = p
			}
		}
	}
	allGroups := ratio_setting.GetGroupRatioCopy()
	if _, ok := allGroups["default"]; !ok {
		allGroups["default"] = 1
	}
	for _, g := range req.Rule.VisibleGroups {
		if _, ok := allGroups[g]; !ok || g == "auto" {
			invalid()
			return
		}
	}
	for _, g := range req.Rule.AllowedGroups {
		if _, ok := allGroups[g]; !ok || g == "auto" {
			invalid()
			return
		}
	}
	for name, groups := range req.Rule.ModelAllowedGroups {
		if _, ok := prices[name]; !ok {
			invalid()
			return
		}
		for _, g := range groups {
			if _, ok := allGroups[g]; !ok || g == "auto" {
				invalid()
				return
			}
		}
	}
	for group, models := range req.Rule.GroupDisabledModels {
		if _, ok := primaryCh.Groups[group]; !ok {
			invalid()
			return
		}
		for _, name := range models {
			if _, ok := prices[name]; !ok {
				invalid()
				return
			}
		}
	}
	for name := range req.Rule.Capabilities {
		if _, ok := prices[name]; !ok {
			invalid()
			return
		}
	}
	for name, b := range req.Rule.Bases {
		if p, ok := prices[name]; !ok || !p.AcceptsBase(b) {
			invalid()
			return
		}
	}
	for group := range req.Rule.GroupRatios {
		if _, ok := primaryCh.Groups[group]; !ok {
			invalid()
			return
		}
	}
	for group, models := range req.Rule.GroupModelRatios {
		if _, ok := primaryCh.Groups[group]; !ok {
			invalid()
			return
		}
		for name := range models {
			if _, ok := prices[name]; !ok {
				invalid()
				return
			}
		}
	}
	prevBook, _ := model.ChannelPrices()
	var prevMemberIDs []int
	if prevBook != nil {
		prevMemberIDs = prevBook.PassageMemberIDs(req.Rule.ChannelID)
	}
	if err := model.UpdateChannelPricingRule(req.Rule, req.Revision); err != nil {
		if errors.Is(err, model.ErrChannelPricesChanged) {
			c.JSON(http.StatusConflict, gin.H{"success": false, "message": "Prices changed. Reload and try again."})
			return
		}
		invalid()
		return
	}
	newBook, _ := model.ChannelPrices()
	exactGroups := req.Rule.AuthorizedRoutingGroups()
	if newBook != nil {
		exactGroups = newBook.Rule(req.Rule.ChannelID).AuthorizedRoutingGroups()
	}
	affectedIDs := slices.Clone(memberIDs)
	for _, oldID := range prevMemberIDs {
		if oldID > 0 && !slices.Contains(affectedIDs, oldID) {
			affectedIDs = append(affectedIDs, oldID)
		}
	}
	for _, cid := range affectedIDs {
		targetGroups := exactGroups
		if !slices.Contains(memberIDs, cid) {
			targetGroups = nil
			if newBook != nil {
				targetGroups = newBook.Rule(cid).AuthorizedRoutingGroups()
			}
		}
		if syncErr := model.ReplaceChannelRoutingGroups(cid, targetGroups); syncErr != nil {
			common.SysLog(common.LogText("failed to sync channel routing groups for channel %d: %v", cid, syncErr))
		}
	}
	model.InvalidatePricingCache()
	recordManageAudit(c, "channel.pricing.update", map[string]any{"channel_id": primaryCh.ID, "channel_ids": memberIDs, "previous_revision": req.Revision, "rule": req.Rule})
	common.ApiSuccess(c, nil)
}

func buildOpenAICompatibleModelsURLs(baseURL string) []string {
	clean := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if clean == "" {
		return nil
	}
	for _, suffix := range []string{"/v1", "/v2", "/v3", "/v4"} {
		if strings.HasSuffix(clean, suffix) {
			return []string{clean + "/models"}
		}
	}
	return []string{clean + "/v1/models", clean + "/models"}
}

func fetchOpenAICompatibleUpstreamModels(channel *model.Channel, baseURL string) ([]string, error) {
	urls := buildOpenAICompatibleModelsURLs(baseURL)
	if len(urls) == 0 {
		return nil, errors.New("upstream base URL is empty")
	}
	key, _, apiErr := channel.GetNextEnabledKey()
	if apiErr != nil {
		return nil, fmt.Errorf("failed to get channel key: %w", apiErr)
	}
	key = strings.TrimSpace(key)
	headers, err := buildFetchModelsHeaders(channel, key)
	if err != nil {
		return nil, sanitizeFetchModelsError(err, key)
	}

	var lastErr error
	for _, candidateURL := range urls {
		body, reqErr := getFetchModelsResponseBody(http.MethodGet, candidateURL, channel, headers.Clone())
		if reqErr != nil {
			lastErr = sanitizeAdvancedCustomRequestError(reqErr, key, candidateURL)
			continue
		}
		ids, parseErr := parseOpenAIModelIDs(body)
		if parseErr != nil {
			lastErr = parseErr
			continue
		}
		return ids, nil
	}
	if lastErr != nil {
		return nil, lastErr
	}
	return nil, errors.New("failed to fetch upstream models")
}

func fetchUpstreamModelsForPricingChannel(channel *model.Channel) ([]string, error) {
	if channel == nil {
		return nil, errors.New("channel is required")
	}
	if channel.Type == constant.ChannelTypeTaskPlugin {
		pluginKey := strings.TrimSpace(channel.GetSetting().TaskPluginKey)
		if pluginKey != "" {
			if plugin, ok := jsplugin.DefaultRegistry.Get(pluginKey); ok {
				if _, hasRoute := plugin.Meta.ModelListRoute(); hasRoute {
					return fetchProviderPluginUpstreamModelIDs(channel, plugin)
				}
			}
		}
		baseURL := strings.TrimSpace(channel.GetBaseURL())
		if baseURL == "" {
			return nil, errors.New("this channel does not have an upstream URL supporting model discovery")
		}
		return fetchOpenAICompatibleUpstreamModels(channel, baseURL)
	}

	baseURL := strings.TrimRight(strings.TrimSpace(channel.GetBaseURL()), "/")
	if baseURL != "" &&
		channel.Type != constant.ChannelTypeOllama &&
		channel.Type != constant.ChannelTypeGemini &&
		channel.Type != constant.ChannelTypeCodex &&
		channel.Type != constant.ChannelTypeAli &&
		channel.Type != constant.ChannelTypeZhipu_v4 &&
		channel.Type != constant.ChannelTypeVolcEngine &&
		channel.Type != constant.ChannelTypeMoonshot &&
		!constant.IsAdvancedCustomChannel(channel.Type) {
		for _, suffix := range []string{"/v1", "/v2", "/v3", "/v4"} {
			if strings.HasSuffix(baseURL, suffix) {
				return fetchOpenAICompatibleUpstreamModels(channel, baseURL)
			}
		}
	}

	return fetchChannelUpstreamModelIDs(channel)
}

func FetchChannelPricingUpstreamModels(c *gin.Context) {
	var req struct {
		ChannelID int `json:"channel_id"`
	}
	if err := common.DecodeJson(c.Request.Body, &req); err != nil || req.ChannelID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "Invalid channel id"})
		return
	}
	channel, err := model.GetChannelById(req.ChannelID, true)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	_, registeredByName, err := loadRegisteredSystemModels()
	if err != nil {
		common.ApiError(c, err)
		return
	}
	upstreamModels, err := fetchUpstreamModelsForPricingChannel(channel)
	if err != nil {
		common.ApiErrorT(c, "Failed to fetch models: {{error}}", map[string]any{"error": err.Error()})
		return
	}

	mountedSet := make(map[string]bool)
	for _, m := range normalizeModelNames(channel.GetModels()) {
		mountedSet[m] = true
	}
	for src, dst := range normalizeChannelModelMapping(channel) {
		mountedSet[src] = true
		mountedSet[dst] = true
	}

	addable := make([]string, 0)
	alreadyMounted := make([]string, 0)
	unregistered := make([]string, 0)
	for _, name := range normalizeModelNames(upstreamModels) {
		if _, isRegistered := registeredByName[name]; !isRegistered {
			unregistered = append(unregistered, name)
			continue
		}
		if mountedSet[name] {
			alreadyMounted = append(alreadyMounted, name)
			continue
		}
		addable = append(addable, name)
	}
	slices.Sort(addable)
	slices.Sort(alreadyMounted)
	slices.Sort(unregistered)

	common.ApiSuccess(c, gin.H{
		"channel_id":             channel.Id,
		"upstream_models":        upstreamModels,
		"addable_models":         addable,
		"already_mounted_models": alreadyMounted,
		"unregistered_models":    unregistered,
	})
}

func AddChannelPricingModels(c *gin.Context) {
	var req struct {
		ChannelID int      `json:"channel_id"`
		Models    []string `json:"models"`
	}
	if err := common.DecodeJson(c.Request.Body, &req); err != nil || req.ChannelID <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "Invalid parameters"})
		return
	}
	requested := normalizeModelNames(req.Models)
	if len(requested) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "No models selected"})
		return
	}

	channel, err := model.GetChannelById(req.ChannelID, true)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	_, registeredByName, err := loadRegisteredSystemModels()
	if err != nil {
		common.ApiError(c, err)
		return
	}

	validRequested := make([]string, 0, len(requested))
	unregistered := make([]string, 0)
	for _, name := range requested {
		if _, isRegistered := registeredByName[name]; isRegistered {
			validRequested = append(validRequested, name)
		} else {
			unregistered = append(unregistered, name)
		}
	}
	slices.Sort(unregistered)

	originModels := normalizeModelNames(channel.GetModels())
	addedModels := subtractModelNames(validRequested, originModels)
	alreadyMounted := intersectModelNames(validRequested, originModels)
	slices.Sort(addedModels)
	slices.Sort(alreadyMounted)

	if len(addedModels) > 0 {
		nextModels := mergeModelNames(originModels, addedModels)
		channel.Models = strings.Join(nextModels, ",")
		book, _ := model.ChannelPrices()
		var authorizedGroups []string
		if book != nil {
			authorizedGroups = book.Rule(channel.Id).AuthorizedRoutingGroups()
		}
		channel.Group = strings.Join(authorizedGroups, ",")
		if err := model.DB.Model(&model.Channel{}).Where("id = ?", channel.Id).Updates(map[string]any{
			"models": channel.Models,
			"group":  channel.Group,
		}).Error; err != nil {
			common.ApiError(c, err)
			return
		}
		if err := channel.UpdateAbilities(nil); err != nil {
			common.ApiError(c, err)
			return
		}
		model.BumpSyncTopic(model.SyncTopicChannels)
		refreshChannelRuntimeCache()
		model.InvalidatePricingCache()
		recordManageAudit(c, "channel.pricing.add_models", map[string]any{
			"channel_id":           channel.Id,
			"added_models":         addedModels,
			"skipped_unregistered": unregistered,
		})
	}

	common.ApiSuccess(c, gin.H{
		"channel_id":             channel.Id,
		"added_models":           addedModels,
		"already_mounted_models": alreadyMounted,
		"unregistered_models":    unregistered,
	})
}
