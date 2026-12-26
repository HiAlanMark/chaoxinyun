package service

import (
	"net/http"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

func GetUserUsableGroups(userGroup string) map[string]string {
	groupsCopy := setting.GetUserUsableGroupsCopy()
	if userGroup != "" {
		specialSettings, b := ratio_setting.GetGroupRatioSetting().GroupSpecialUsableGroup.Get(userGroup)
		if b {
			// 处理特殊可用分组
			for specialGroup, desc := range specialSettings {
				if after, ok := strings.CutPrefix(specialGroup, "-:"); ok {
					// 移除分组
					groupToRemove := after
					delete(groupsCopy, groupToRemove)
				} else if after, ok := strings.CutPrefix(specialGroup, "+:"); ok {
					// 添加分组
					groupToAdd := after
					groupsCopy[groupToAdd] = desc
				} else {
					// 直接添加分组
					groupsCopy[specialGroup] = desc
				}
			}
		}
		// 如果userGroup不在UserUsableGroups中，返回UserUsableGroups + userGroup。
		// 描述是英文源文本，由 web 控制台翻译；管理员配置的描述原样显示。
		if _, ok := groupsCopy[userGroup]; !ok {
			groupsCopy[userGroup] = "User group"
		}
	}
	return groupsCopy
}

func GroupInUserUsableGroups(userGroup, groupName string) bool {
	_, ok := GetUserUsableGroups(userGroup)[groupName]
	return ok
}

func IsUserSelectableGroup(userGroup, groupName string) bool {
	if groupName == "" || groupName == "auto" {
		return false
	}
	return GroupInUserUsableGroups(userGroup, groupName) && ratio_setting.ContainsGroupRatio(groupName)
}

// GetUserAutoGroup 根据用户分组获取自动分组设置
func GetUserAutoGroup(userGroup string) []string {
	configured := setting.GetAutoGroups()
	autoGroups := make([]string, 0, len(configured)+1)
	seen := make(map[string]struct{}, len(configured)+1)
	if userGroup != "" && !slices.Contains(configured, userGroup) && IsUserSelectableGroup(userGroup, userGroup) {
		seen[userGroup] = struct{}{}
		autoGroups = append(autoGroups, userGroup)
	}
	for _, group := range configured {
		if !IsUserSelectableGroup(userGroup, group) {
			continue
		}
		if _, ok := seen[group]; ok {
			continue
		}
		seen[group] = struct{}{}
		autoGroups = append(autoGroups, group)
	}
	return autoGroups
}

// FilterUserTokenAutoGroups applies current permissions before the current
// per-token limit. It intentionally does not fall back to the global Auto list.
func FilterUserTokenAutoGroups(userGroup string, groups []string) []string {
	maxCount := setting.GetMaxTokenAutoGroups()
	filtered := make([]string, 0, min(len(groups), maxCount))
	seen := make(map[string]struct{})
	for _, group := range groups {
		if !IsUserSelectableGroup(userGroup, group) {
			continue
		}
		if _, ok := seen[group]; ok {
			continue
		}
		seen[group] = struct{}{}
		filtered = append(filtered, group)
		if len(filtered) == maxCount {
			break
		}
	}
	return filtered
}

// GetRequestAutoGroups resolves the ordered Auto groups for the current token.
// The absence of the context value means that the token inherits the complete
// global Auto list; a present (even empty) value is an explicit token snapshot.
func GetRequestAutoGroups(c *gin.Context, userGroup string) []string {
	value, ok := common.GetContextKey(c, constant.ContextKeyTokenAutoGroups)
	if !ok {
		return GetUserAutoGroup(userGroup)
	}
	groups, ok := value.([]string)
	if !ok {
		return []string{}
	}
	return FilterUserTokenAutoGroups(userGroup, groups)
}

// GetGroupsEnabledModels 按 groups 顺序获取各分组启用的模型并去重
func GetGroupsEnabledModels(groups []string) []string {
	seen := make(map[string]struct{})
	models := make([]string, 0)
	for _, group := range groups {
		for _, modelName := range model.GetGroupEnabledModels(group) {
			if _, ok := seen[modelName]; !ok {
				seen[modelName] = struct{}{}
				models = append(models, modelName)
			}
		}
	}
	return models
}

// GetPlaygroundChatModels narrows the already authorized list to routes the
// chat composer can actually call. Task and Responses routes use other bodies.
func GetPlaygroundChatModels(groups []string) []string {
	enabled := GetGroupsEnabledModels(groups)
	if len(enabled) == 0 {
		return enabled
	}
	prices := model.GetPricing()
	return filterChatModels(enabled, groups, prices, model.GetSupportedEndpointMap())
}

func filterChatModels(enabled, groups []string, prices []model.Pricing, endpoints map[string]common.EndpointInfo) []string {
	out := make([]string, 0, len(enabled))
	if len(groups) == 0 {
		return out
	}
	chat := make(map[string]bool)
	for _, p := range prices {
		if len(p.EnableGroup) > 0 && !slices.Contains(p.EnableGroup, "all") && !slices.ContainsFunc(p.EnableGroup, func(group string) bool {
			return slices.Contains(groups, group)
		}) {
			continue
		}
		for _, key := range p.SupportedEndpointTypes {
			ep := endpoints[string(key)]
			if ep.Path == "/v1/chat/completions" && strings.EqualFold(ep.Method, http.MethodPost) {
				chat[p.ModelName] = true
				break
			}
		}
	}
	for _, name := range enabled {
		if chat[name] {
			out = append(out, name)
		}
	}
	return out
}

// GetUserGroupRatio 获取用户使用某个分组的倍率
// userGroup 用户分组
// group 需要获取倍率的分组
func GetUserGroupRatio(userGroup, group string) float64 {
	ratio, ok := ratio_setting.GetGroupGroupRatio(userGroup, group)
	if ok {
		return ratio
	}
	if strings.TrimSpace(userGroup) != "" {
		return ratio_setting.EffectiveAccountGroupRatio(userGroup)
	}
	return ratio_setting.GetGroupRatio(group)
}

// PricingGroupRatios selects the public or signed-in quote and filters the
// catalog's ratio snapshot. Anonymous or default-group viewers always use the
// "default" user group's price, and dedicated groups without an explicit global
// discount inherit the "default" user group's ratio.
func PricingGroupRatios(userGroup string, usable map[string]string) (string, map[string]float64) {
	viewer := strings.TrimSpace(userGroup)
	if viewer == "" || viewer == "auto" {
		viewer = "default"
	}
	ratios := ratio_setting.GetGroupRatioCopy()
	viewerRate := ratio_setting.EffectiveAccountGroupRatio(viewer)
	if _, ok := usable[viewer]; ok {
		ratios[viewer] = viewerRate
	}
	if _, ok := usable["default"]; ok {
		ratios["default"] = ratio_setting.GetDefaultGroupRatio()
	}
	for group := range ratios {
		if _, ok := usable[group]; !ok {
			delete(ratios, group)
			continue
		}
		if strings.TrimSpace(userGroup) != "" {
			if ratio, ok := ratio_setting.GetGroupGroupRatio(userGroup, group); ok {
				ratios[group] = ratio
			} else {
				ratios[group] = viewerRate
			}
		} else {
			ratios[group] = ratio_setting.GetDefaultGroupRatio()
		}
	}
	return viewer, ratios
}
