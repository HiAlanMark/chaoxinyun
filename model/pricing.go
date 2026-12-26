package model

import (
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/billing_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/types"
)

type PricingPluginVariant struct {
	PluginKey            string                               `json:"plugin_key"`
	PluginName           string                               `json:"plugin_name"`
	Icon                 string                               `json:"icon,omitempty"`
	BillingExpr          string                               `json:"billing_expr"`
	BillingMode          string                               `json:"billing_mode"`
	BillingUsageSchema   map[string]jsplugin.UsageFieldSchema `json:"billing_usage_schema"`
	BillingUsageExamples []jsplugin.UsageExample              `json:"billing_usage_examples,omitempty"`
}

type PricingBinding struct {
	Relay     bool
	ID        int
	Group     string
	Plugin    string
	Endpoints []constant.EndpointType
}

type Pricing struct {
	Bindings []PricingBinding `json:"-"`
	Channels []ChannelOffer   `json:"channels,omitempty"`
	// Internal listing order for the dashboard. Never expose database IDs.
	ListedAt  int64 `json:"-"`
	ListingID int   `json:"-"`
	// Populated from enabled channel bindings, never from the list of installed
	// plugins. This is for viewer selection, not part of the public contract.
	TaskProviders          map[string][]string                  `json:"-"`
	OrdinaryGroups         map[string]bool                      `json:"-"`
	BillingPluginVariants  []PricingPluginVariant               `json:"billing_plugin_variants,omitempty"`
	ModelName              string                               `json:"model_name"`
	Description            string                               `json:"description,omitempty"`
	Icon                   string                               `json:"icon,omitempty"`
	Tags                   string                               `json:"tags,omitempty"`
	VendorID               int                                  `json:"vendor_id,omitempty"`
	QuotaType              int                                  `json:"quota_type"`
	ModelRatio             float64                              `json:"model_ratio"`
	ModelPrice             float64                              `json:"model_price"`
	OwnerBy                string                               `json:"owner_by"`
	CompletionRatio        float64                              `json:"completion_ratio"`
	CacheRatio             *float64                             `json:"cache_ratio,omitempty"`
	CreateCacheRatio       *float64                             `json:"create_cache_ratio,omitempty"`
	ImageRatio             *float64                             `json:"image_ratio,omitempty"`
	AudioRatio             *float64                             `json:"audio_ratio,omitempty"`
	AudioCompletionRatio   *float64                             `json:"audio_completion_ratio,omitempty"`
	EnableGroup            []string                             `json:"enable_groups"`
	SupportedEndpointTypes []constant.EndpointType              `json:"supported_endpoint_types"`
	BillingMode            string                               `json:"billing_mode,omitempty"`
	BillingExpr            string                               `json:"billing_expr,omitempty"`
	BillingUsageSchema     map[string]jsplugin.UsageFieldSchema `json:"billing_usage_schema,omitempty"`
	BillingUsageExamples   []jsplugin.UsageExample              `json:"billing_usage_examples,omitempty"`
	PricingVersion         string                               `json:"pricing_version,omitempty"`
	// OrdinaryPricing reports that requests outside the plugin variants still
	// pay the model-level price: chat requests to a plugin relaying the model,
	// or requests to ordinary channels.
	OrdinaryPricing bool `json:"ordinary_pricing,omitempty"`
}

type PricingVendor struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Icon        string `json:"icon,omitempty"`
}

var (
	pricingMap           []Pricing
	vendorsList          []PricingVendor
	supportedEndpointMap map[string]common.EndpointInfo
	lastGetPricingTime   time.Time
	updatePricingLock    sync.RWMutex

	// 缓存映射：模型名 -> 启用分组 / 计费类型
	modelEnableGroups     = make(map[string][]string)
	modelQuotaTypeMap     = make(map[string]int)
	modelEnableGroupsLock = sync.RWMutex{}
)

var (
	modelSupportEndpointTypes = make(map[string][]constant.EndpointType)
	modelSupportEndpointsLock = sync.RWMutex{}
)

// Each refresh builds new slices and maps. Keep the slice headers under the
// same lock as their publication, then let readers use that immutable snapshot.
// A successful empty catalog is valid too. Invalidation resets the timestamp.
func readPricingSnapshot() ([]Pricing, []PricingVendor) {
	updatePricingLock.RLock()
	if time.Since(lastGetPricingTime) <= time.Minute {
		prices, vendors := pricingMap, vendorsList
		updatePricingLock.RUnlock()
		return prices, vendors
	}
	updatePricingLock.RUnlock()
	updatePricingLock.Lock()
	defer updatePricingLock.Unlock()
	if time.Since(lastGetPricingTime) > time.Minute {
		modelSupportEndpointsLock.Lock()
		defer modelSupportEndpointsLock.Unlock()
		updatePricing()
	}
	return pricingMap, vendorsList
}
func GetPricing() []Pricing {
	prices, _ := readPricingSnapshot()
	return prices
}

func InvalidatePricingCache() {
	updatePricingLock.Lock()
	defer updatePricingLock.Unlock()

	pricingMap = nil
	vendorsList = nil
	lastGetPricingTime = time.Time{}
}

// GetVendors 返回当前定价接口使用到的供应商信息
func GetVendors() []PricingVendor {
	_, vendors := readPricingSnapshot()
	return vendors
}

func GetModelSupportEndpointTypes(model string) []constant.EndpointType {
	if model == "" {
		return make([]constant.EndpointType, 0)
	}
	modelSupportEndpointsLock.RLock()
	defer modelSupportEndpointsLock.RUnlock()
	if endpoints, ok := modelSupportEndpointTypes[model]; ok {
		return endpoints
	}
	return make([]constant.EndpointType, 0)
}

type pricingChannelRoutes struct {
	relay  *dto.AdvancedCustomConfig
	plugin *jsplugin.LoadedPlugin
}

func getPricingEndpointTypesForAbility(ability AbilityWithChannel, routes pricingChannelRoutes, generation *jsplugin.RoutingGeneration) []constant.EndpointType {
	if ability.ChannelType == constant.ChannelTypeAdvancedCustom && routes.relay != nil {
		return routes.relay.SupportedEndpointTypesForModel(ability.Model)
	}
	if ability.ChannelType != constant.ChannelTypeTaskPlugin || routes.plugin == nil {
		return common.GetEndpointTypesByChannelType(ability.ChannelType, ability.Model)
	}

	endpoints := routes.relay.SupportedEndpointTypesForModel(ability.Model)
	if len(routes.plugin.Meta.Protocols) == 0 && len(routes.plugin.Meta.Routes) == 0 {
		if len(endpoints) == 0 {
			return common.GetEndpointTypesByChannelType(ability.ChannelType, ability.Model)
		}
		return endpoints
	}
	// A model can have relay routes, vendor-native task routes, and compatibility
	// protocols. Keep relay priority, surface official vendor endpoints ahead of
	// generic compatibility wrappers, and check the same model bindings as the
	// request router.
	_, declared, ok := ResolveTaskPluginModel(generation, ability.Model, routes.plugin.Meta.Models)
	if !ok {
		return endpoints
	}
	for _, endpoint := range []constant.EndpointType{
		constant.EndpointTypeDashScopeVideo,
		constant.EndpointTypeDashScopeMultimodalImage,
		constant.EndpointTypeDashScopeImageGeneration,
		constant.EndpointTypeArkVideoTask,
		constant.EndpointTypeMiniMaxVideoV2,
		constant.EndpointTypeMiniMaxVideoV1,
	} {
		info, exists := common.GetDefaultEndpointInfo(endpoint)
		if !exists || slices.Contains(endpoints, endpoint) {
			continue
		}
		for _, route := range routes.plugin.Meta.Routes {
			if route.Type == jsplugin.RouteTypeSubmit && route.Method == info.Method && route.Path == info.Path &&
				(len(route.Models) == 0 || slices.Contains(route.Models, declared)) {
				endpoints = append(endpoints, endpoint)
				break
			}
		}
	}
	for _, endpoint := range []constant.EndpointType{
		constant.EndpointTypeImageGeneration, constant.EndpointTypeImageEdit, constant.EndpointTypeOpenAIVideo, constant.EndpointTypeOpenAIResponse,
	} {
		info, exists := common.GetDefaultEndpointInfo(endpoint)
		if !exists || slices.Contains(endpoints, endpoint) {
			continue
		}
		for _, candidate := range generation.LookupEndpointCandidates(info.Method, info.Path, declared) {
			if candidate.Plugin == routes.plugin {
				endpoints = append(endpoints, endpoint)
				break
			}
		}
	}
	return endpoints
}

// These channel types depend on the channel's routes or plugin binding.
func pricingUsesRelayRoutes(channelType int) bool {
	return channelType == constant.ChannelTypeAdvancedCustom || channelType == constant.ChannelTypeTaskPlugin
}

// loadPricingAdvancedCustomConfigs runs inside updatePricing while
// updatePricingLock is held, and nests channelSyncLock.RLock. This defines the
// global lock order updatePricingLock -> channelSyncLock: any code path holding
// channelSyncLock must release it before touching the pricing cache (see
// InitChannelCache / CacheUpdateChannel), otherwise it deadlocks.
// The returned configs are pointers shared with the channel cache; they are
// replaced wholesale on update and never mutated in place, so reading them after
// RUnlock is safe.
func loadPricingAdvancedCustomConfigs(enableAbilities []AbilityWithChannel, generation *jsplugin.RoutingGeneration) map[int]pricingChannelRoutes {
	channelIDs := make([]int, 0)
	seen := make(map[int]struct{})
	for _, ability := range enableAbilities {
		if !pricingUsesRelayRoutes(ability.ChannelType) {
			continue
		}
		if _, exists := seen[ability.ChannelId]; exists {
			continue
		}
		seen[ability.ChannelId] = struct{}{}
		channelIDs = append(channelIDs, ability.ChannelId)
	}
	if len(channelIDs) == 0 {
		return nil
	}

	configs := make(map[int]pricingChannelRoutes, len(channelIDs))
	if common.MemoryCacheEnabled {
		channelSyncLock.RLock()
		defer channelSyncLock.RUnlock()
		for _, channelID := range channelIDs {
			if config := channel2advancedCustomConfig[channelID]; config != nil {
				configs[channelID] = pricingChannelRoutes{relay: config}
			} else if channel := channelsIDM[channelID]; channel != nil {
				configs[channelID] = channelPluginRoutes(channel, generation)
			}
		}
		return configs
	}

	for _, channelID := range channelIDs {
		channel, err := CacheGetChannel(channelID)
		if err != nil {
			common.SysLog(common.LogText("load advanced custom channel settings error: channel_id=%d, error=%v", channelID, err))
			continue
		}
		switch channel.Type {
		case constant.ChannelTypeTaskPlugin:
			configs[channelID] = channelPluginRoutes(channel, generation)
		case constant.ChannelTypeAdvancedCustom:
			configs[channelID] = pricingChannelRoutes{relay: channel.GetOtherSettings().AdvancedCustom}
		}
	}
	return configs
}

func appendPricingEndpoint(endpoints []string, endpoint string) []string {
	if endpoint == "" || common.StringsContains(endpoints, endpoint) {
		return endpoints
	}
	return append(endpoints, endpoint)
}

func updatePricing() {
	//modelRatios := common.GetModelRatios()
	enableAbilities, err := GetAllEnableAbilityWithChannels()
	if err != nil {
		common.SysLog(common.LogText("GetAllEnableAbilityWithChannels error: %v", err))
		return
	}
	// 预加载模型元数据与供应商一次，避免循环查询
	var allMeta []Model
	_ = DB.Find(&allMeta).Error
	names := make([]string, 0, len(enableAbilities))
	for _, ability := range enableAbilities {
		names = append(names, ability.Model)
	}
	metaMap := resolveModelMetadata(allMeta, names)

	// 预加载供应商
	var vendors []Vendor
	_ = DB.Find(&vendors).Error
	vendorMap := make(map[int]*Vendor)
	for i := range vendors {
		vendorMap[vendors[i].Id] = &vendors[i]
	}

	// 初始化默认供应商映射
	initDefaultVendorMapping(metaMap, vendorMap, enableAbilities)

	// 构建对前端友好的供应商列表
	vendorsList = make([]PricingVendor, 0, len(vendorMap))
	for _, v := range vendorMap {
		vendorsList = append(vendorsList, PricingVendor{
			ID:          v.Id,
			Name:        v.Name,
			Description: v.Description,
			Icon:        v.Icon,
		})
	}

	modelGroupsMap := make(map[string]*types.Set[string])
	firstChannel := make(map[string]AbilityWithChannel)
	pluginGeneration := jsplugin.DefaultRegistry.Generation()
	// Models an ordinary channel serves: neither a task plugin channel nor a
	// legacy channel type that one of the model's plugins claims.
	ordinaryGroups := make(map[string]map[string]bool)
	channelRoutes := loadPricingAdvancedCustomConfigs(enableAbilities, pluginGeneration)

	for _, ability := range enableAbilities {
		groups, ok := modelGroupsMap[ability.Model]
		if !ok {
			groups = types.NewSet[string]()
			modelGroupsMap[ability.Model] = groups
		}
		groups.Add(ability.Group)
		// Models configured only on a channel have no catalog record. Adding a
		// redundant route must not promote the model as a new arrival.
		first, seen := firstChannel[ability.Model]
		if !seen || ability.ChannelCreatedTime < first.ChannelCreatedTime ||
			(ability.ChannelCreatedTime == first.ChannelCreatedTime && ability.ChannelId < first.ChannelId) {
			firstChannel[ability.Model] = ability
		}
		if ordinaryGroups[ability.Model][ability.Group] {
			continue
		}
		// An installed-but-unbound relay must not create a public chat
		// price for a task-only model on another plugin.
		if ability.ChannelType == constant.ChannelTypeTaskPlugin {
			if len(channelRoutes[ability.ChannelId].relay.SupportedEndpointTypesForModel(ability.Model)) == 0 {
				continue
			}
		} else if slices.ContainsFunc(pluginGeneration.PluginsByModel(ability.Model), func(plugin *jsplugin.LoadedPlugin) bool {
			return slices.Contains(plugin.Meta.ChannelTypes, ability.ChannelType) && !plugin.Meta.RelaysModel(ability.Model)
		}) {
			continue
		}
		if ordinaryGroups[ability.Model] == nil {
			ordinaryGroups[ability.Model] = make(map[string]bool)
		}
		ordinaryGroups[ability.Model][ability.Group] = true
	}

	//这里使用切片而不是Set，因为一个模型可能支持多个端点类型，并且第一个端点是优先使用端点
	modelSupportEndpointsStr := make(map[string][]string)
	bindings := map[string][]PricingBinding{}
	activeProviders := make(map[string]map[string][]string)

	// 先根据已有能力填充原生端点
	for _, ability := range enableAbilities {
		endpoints := modelSupportEndpointsStr[ability.Model]
		if plugin := channelRoutes[ability.ChannelId].plugin; plugin != nil && ability.ChannelType == constant.ChannelTypeTaskPlugin {
			byGroup := activeProviders[ability.Model]
			if byGroup == nil {
				byGroup = make(map[string][]string)
				activeProviders[ability.Model] = byGroup
			}
			if !slices.Contains(byGroup[ability.Group], plugin.Meta.Key) {
				byGroup[ability.Group] = append(byGroup[ability.Group], plugin.Meta.Key)
			}
		}
		channelTypes := getPricingEndpointTypesForAbility(ability, channelRoutes[ability.ChannelId], pluginGeneration)
		binding := PricingBinding{ID: ability.ChannelId, Group: ability.Group, Endpoints: channelTypes}
		if plugin := channelRoutes[ability.ChannelId].plugin; plugin != nil {
			binding.Plugin = plugin.Meta.Key
			binding.Relay = len(channelRoutes[ability.ChannelId].relay.SupportedEndpointTypesForModel(ability.Model)) > 0
		}
		bindings[ability.Model] = append(bindings[ability.Model], binding)
		for _, channelType := range channelTypes {
			if !common.StringsContains(endpoints, string(channelType)) {
				endpoints = append(endpoints, string(channelType))
			}
		}
		modelSupportEndpointsStr[ability.Model] = endpoints
	}

	// 再补充模型自定义端点：若配置有效则追加到已有推断，不再裁剪渠道真实能力
	for modelName, meta := range metaMap {
		if strings.TrimSpace(meta.Endpoints) == "" {
			continue
		}
		var raw map[string]any
		if err := common.Unmarshal([]byte(meta.Endpoints), &raw); err == nil {
			endpoints := modelSupportEndpointsStr[modelName]
			for k, v := range raw {
				switch v.(type) {
				case string, map[string]any:
					endpoints = appendPricingEndpoint(endpoints, k)
				}
			}
			if len(endpoints) > 0 {
				modelSupportEndpointsStr[modelName] = endpoints
			}
		}
	}

	modelSupportEndpointTypes = make(map[string][]constant.EndpointType)
	for model, endpoints := range modelSupportEndpointsStr {
		supportedEndpoints := make([]constant.EndpointType, 0)
		for _, endpointStr := range endpoints {
			endpointType := constant.EndpointType(endpointStr)
			supportedEndpoints = append(supportedEndpoints, endpointType)
		}
		modelSupportEndpointTypes[model] = supportedEndpoints
	}

	// 构建全局 supportedEndpointMap（默认 + 自定义覆盖）
	supportedEndpointMap = make(map[string]common.EndpointInfo)
	// 1. 默认端点
	for _, endpoints := range modelSupportEndpointTypes {
		for _, et := range endpoints {
			if info, ok := common.GetDefaultEndpointInfo(et); ok {
				if _, exists := supportedEndpointMap[string(et)]; !exists {
					supportedEndpointMap[string(et)] = info
				}
			}
		}
	}
	// 2. 自定义端点（models 表）覆盖默认
	for _, meta := range metaMap {
		if strings.TrimSpace(meta.Endpoints) == "" {
			continue
		}
		var raw map[string]any
		if err := common.Unmarshal([]byte(meta.Endpoints), &raw); err == nil {
			for k, v := range raw {
				switch val := v.(type) {
				case string:
					supportedEndpointMap[k] = common.EndpointInfo{Path: val, Method: "POST"}
				case map[string]any:
					ep := common.EndpointInfo{Method: "POST"}
					if p, ok := val["path"].(string); ok {
						ep.Path = p
					}
					if m, ok := val["method"].(string); ok {
						ep.Method = strings.ToUpper(m)
					}
					supportedEndpointMap[k] = ep
				default:
					// ignore unsupported types
				}
			}
		}
	}

	pricingMap = make([]Pricing, 0)
	for model, groups := range modelGroupsMap {
		pricing := Pricing{
			Bindings: bindings[model],
			ListedAt: firstChannel[model].ChannelCreatedTime, ListingID: firstChannel[model].ChannelId,
			TaskProviders:          activeProviders[model],
			OrdinaryGroups:         ordinaryGroups[model],
			ModelName:              model,
			EnableGroup:            groups.Items(),
			SupportedEndpointTypes: modelSupportEndpointTypes[model],
		}

		// 补充模型元数据（描述、标签、供应商、状态）
		if meta, ok := metaMap[model]; ok {
			// 若模型被禁用(status!=1)，则直接跳过，不返回给前端
			if meta.Status != 1 {
				continue
			}
			if meta.ModelName == model && meta.CreatedTime > 0 {
				pricing.ListedAt, pricing.ListingID = meta.CreatedTime, meta.Id
			}
			pricing.Description = meta.Description
			pricing.Icon = meta.Icon
			pricing.Tags = meta.Tags
			pricing.VendorID = meta.VendorID
		}
		modelPrice, findPrice := ratio_setting.GetModelPrice(model, false)
		if findPrice {
			pricing.ModelPrice = modelPrice
			pricing.QuotaType = 1
		} else {
			modelRatio, _, _ := ratio_setting.GetModelRatio(model)
			pricing.ModelRatio = modelRatio
			pricing.CompletionRatio = ratio_setting.GetCompletionRatio(model)
			pricing.QuotaType = 0
		}
		if cacheRatio, ok := ratio_setting.GetCacheRatio(model); ok {
			pricing.CacheRatio = &cacheRatio
		}
		if createCacheRatio, ok := ratio_setting.GetCreateCacheRatio(model); ok {
			pricing.CreateCacheRatio = &createCacheRatio
		}
		if imageRatio, ok := ratio_setting.GetImageRatio(model); ok {
			pricing.ImageRatio = &imageRatio
		}
		if ratio_setting.ContainsAudioRatio(model) {
			audioRatio := ratio_setting.GetAudioRatio(model)
			pricing.AudioRatio = &audioRatio
		}
		if ratio_setting.ContainsAudioCompletionRatio(model) {
			audioCompletionRatio := ratio_setting.GetAudioCompletionRatio(model)
			pricing.AudioCompletionRatio = &audioCompletionRatio
		}
		if billingMode := billing_setting.GetBillingMode(model); billingMode == "tiered_expr" {
			if expr, ok := billing_setting.GetBillingExpr(model); ok && strings.TrimSpace(expr) != "" {
				pricing.BillingMode = billingMode
				pricing.BillingExpr = expr
			}
		} else if target, resolved := ResolveTaskModelAlias(pluginGeneration, model); resolved && target.Declared != "" {
			if tailMode := billing_setting.GetBillingMode(target.Declared); tailMode == "tiered_expr" {
				if expr, ok := billing_setting.GetBillingExpr(target.Declared); ok && strings.TrimSpace(expr) != "" {
					pricing.BillingMode = tailMode
					pricing.BillingExpr = expr
				}
			}
		}
		usageModel := model
		plugin, ok := pluginGeneration.GetByModel(model)
		if !ok {
			if target, resolved := ResolveTaskModelAlias(pluginGeneration, model); resolved {
				plugin, ok = pluginGeneration.Get(target.PluginKey)
				usageModel = target.Declared
			}
		}
		if ok && plugin != nil {
			usageSchema, usageExamples := plugin.Meta.UsageForModel(usageModel)
			pricing.BillingUsageSchema = jsplugin.CloneUsageSchema(usageSchema)
			pricing.BillingUsageExamples = jsplugin.CloneUsageExamples(usageExamples)
		}
		providers := pluginGeneration.PluginsByModel(model)
		hasProviderOverride, relayed := false, false
		for _, provider := range providers {
			if _, configured := billing_setting.GetPluginBillingExpr(provider.Meta.Key, model); configured {
				hasProviderOverride = true
			}
			relayed = relayed || provider.Meta.RelaysModel(model)
		}
		// The model-level price may be only a chat price: a provider also
		// relays the model, or the expression reads chat request quantities.
		// List the providers so those whose tasks it cannot price show as
		// unconfigured.
		tieredModel := pricing.BillingMode == billing_setting.BillingModeTieredExpr
		if hasProviderOverride || relayed || tieredModel && (len(providers) >= 2 || billingexpr.UsesChatQuantities(pricing.BillingExpr)) {
			_, defaultPrice := ratio_setting.GetDefaultModelPriceMap()[model]
			perCall := pricing.QuotaType == 1 || defaultPrice
			for _, provider := range providers {
				schema, examples := provider.Meta.UsageForModel(model)
				if schema == nil {
					schema = map[string]jsplugin.UsageFieldSchema{}
				}
				expression, overridden, hasExpression := billing_setting.ResolveTaskBillingExpr(provider.Meta.Key, model, "")
				relaysModel := provider.Meta.RelaysModel(model)
				mode := billing_setting.BillingModeRatio
				// Inherited ratio pricing prices the provider's tasks per call
				// only; with just a token ratio its tasks have no price.
				if hasExpression || billing_setting.GetBillingMode(model) == billing_setting.BillingModeTieredExpr || relaysModel && !perCall {
					mode = billing_setting.BillingModeTieredExpr
				}
				if mode == billing_setting.BillingModeTieredExpr && (!billing_setting.TaskExprCompatible(expression, schema) || !billing_setting.TaskPriceExpr(expression, overridden, relaysModel)) {
					expression = ""
				}
				pricing.BillingPluginVariants = append(pricing.BillingPluginVariants, PricingPluginVariant{
					PluginKey: provider.Meta.Key, PluginName: provider.Meta.Name, Icon: provider.Meta.Icon,
					BillingExpr: expression, BillingMode: mode,
					BillingUsageSchema: jsplugin.CloneUsageSchema(schema), BillingUsageExamples: jsplugin.CloneUsageExamples(examples),
				})
			}
			// An expression reading u() prices tasks only; ordinary requests
			// reject it.
			pricing.OrdinaryPricing = (relayed || len(ordinaryGroups[model]) > 0) && !(tieredModel && billingexpr.UsedVars(pricing.BillingExpr)["u"])
		}
		pricingMap = append(pricingMap, pricing)
	}

	// 防止大更新后数据不通用
	if len(pricingMap) > 0 {
		pricingMap[0].PricingVersion = "5a90f2b86c08bd983a9a2e6d66c255f4eaef9c4bc934386d2b6ae84ef0ff1f1f"
	}

	// 刷新缓存映射，供高并发快速查询
	modelEnableGroupsLock.Lock()
	modelEnableGroups = make(map[string][]string)
	modelQuotaTypeMap = make(map[string]int)
	for _, p := range pricingMap {
		modelEnableGroups[p.ModelName] = p.EnableGroup
		modelQuotaTypeMap[p.ModelName] = p.QuotaType
	}
	modelEnableGroupsLock.Unlock()

	lastGetPricingTime = time.Now()
}

// GetSupportedEndpointMap 返回全局端点到路径的映射
func GetSupportedEndpointMap() map[string]common.EndpointInfo {
	modelSupportEndpointsLock.RLock()
	defer modelSupportEndpointsLock.RUnlock()
	return supportedEndpointMap
}

// ChannelOffer contains only the chosen route's public rates. No channel
// metadata, other group's discounts or internal endpoints leave this layer.
type ChannelOffer struct {
	ChannelQuote
	RoutingGroups []string `json:"routing_groups,omitempty"`
	Price         Pricing  `json:"price"`
}

func (p Pricing) ForBinding(binding PricingBinding) (Pricing, bool) {
	p.Bindings = nil
	p.Channels = nil
	p.EnableGroup = []string{binding.Group}
	p.SupportedEndpointTypes = binding.Endpoints
	variants := p.BillingPluginVariants
	p.BillingPluginVariants = nil
	if len(variants) > 0 && binding.Plugin != "" {
		found := false
		for _, v := range variants {
			if v.PluginKey != binding.Plugin {
				continue
			}
			found = true
			if p.OrdinaryPricing && binding.Relay {
				p.BillingPluginVariants = []PricingPluginVariant{v}
				break
			}
			p.BillingMode, p.BillingExpr = v.BillingMode, v.BillingExpr
			p.BillingUsageSchema, p.BillingUsageExamples = v.BillingUsageSchema, v.BillingUsageExamples
			break
		}
		if !found {
			return Pricing{}, false
		}
	}
	if p.BillingMode == billing_setting.BillingModeTieredExpr && p.BillingExpr == "" && len(p.BillingPluginVariants) == 0 {
		return Pricing{}, false
	}
	if p.QuotaType == 0 && p.BillingExpr == "" && len(p.BillingPluginVariants) == 0 {
		if _, ok, _ := ratio_setting.GetModelRatio(p.ModelName); !ok {
			return Pricing{}, false
		}
	}
	return p, true
}
func (p Pricing) AcceptsBase(b ChannelBase) bool {
	if b.Scale != nil {
		return b.Request == nil && b.Input == nil && b.Output == nil
	}
	if p.BillingExpr != "" || len(p.BillingPluginVariants) > 0 || p.BillingUsageSchema != nil || p.QuotaType > 1 {
		return false
	}
	if p.QuotaType == 1 {
		return b.Request != nil
	}
	return b.Input != nil && b.Output != nil
}
func (p Pricing) Offers(book *ChannelPriceBook, group string, routes map[string]float64, accountRate float64) []ChannelOffer {
	// A key's routing group limits reachability. Only the account group selects
	// a discount. Prefer the account's own route when a passage has multiple bindings,
	// and merge multiple upstream channels belonging to the same Passage into one
	// unified customer-facing Passage offer.
	seen := map[int]bool{}
	bindings := slices.Clone(p.Bindings)
	slices.SortStableFunc(bindings, func(a, b PricingBinding) int {
		if (a.Group == group) != (b.Group == group) {
			if a.Group == group {
				return -1
			}
			return 1
		}
		return strings.Compare(a.Group, b.Group)
	})
	groups := map[int][]string{}
	endpointsByPassage := map[int][]constant.EndpointType{}
	required := false
	for _, binding := range bindings {
		passageID := book.PassageID(binding.ID)
		if _, ok := routes[binding.Group]; !ok || binding.Group == "auto" || !book.AllowsGroupModel(passageID, group, p.ModelName) {
			continue
		}
		if !slices.Contains(groups[passageID], binding.Group) {
			groups[passageID] = append(groups[passageID], binding.Group)
		}
		for _, ep := range binding.Endpoints {
			if !slices.Contains(endpointsByPassage[passageID], ep) {
				endpointsByPassage[passageID] = append(endpointsByPassage[passageID], ep)
			}
		}
		if !required && book != nil && book.quoteForRequest(passageID, group, p.ModelName, accountRate).Configured {
			required = true
		}
	}
	var offers []ChannelOffer
	for _, binding := range bindings {
		passageID := book.PassageID(binding.ID)
		legacy, allowed := routes[binding.Group]
		if !allowed || binding.Group == "auto" || seen[passageID] || !book.AllowsGroupModel(passageID, group, p.ModelName) {
			continue
		}
		price, ok := p.ForBinding(binding)
		if !ok {
			continue
		}
		rate := legacy
		if required {
			rate = accountRate
		}
		var q ChannelQuote
		if book != nil {
			q = book.quoteForRequest(passageID, group, p.ModelName, rate)
		} else {
			q = ChannelQuote{ChannelID: passageID, Ratio: rate, Source: "legacy"}
		}
		q.Configured = required
		seen[passageID] = true
		price.EnableGroup = []string{group}
		if len(endpointsByPassage[passageID]) > 0 {
			price.SupportedEndpointTypes = endpointsByPassage[passageID]
		}
		if q.Base != (ChannelBase{}) && !price.AcceptsBase(q.Base) {
			continue
		}
		if q.Base.Request != nil {
			price.ModelPrice = q.Base.RequestRate()
		}
		if q.Base.Input != nil {
			price.ModelRatio, price.CompletionRatio = q.Base.TokenRates()
		}
		offers = append(offers, ChannelOffer{ChannelQuote: q, Price: price, RoutingGroups: groups[passageID]})
	}
	slices.SortFunc(offers, func(a, b ChannelOffer) int { return a.ChannelID - b.ChannelID })
	return offers
}
