package ratio_setting

import (
	"errors"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/types"
)

var defaultGroupRatio = map[string]float64{
	"default": 1,
	"vip":     1,
	"svip":    1,
}

var groupRatioMap = types.NewRWMap[string, float64]()

var defaultGroupGroupRatio = map[string]map[string]float64{
	"vip": {
		"edit_this": 0.9,
	},
}

var groupGroupRatioMap = types.NewRWMap[string, map[string]float64]()

var defaultGroupSpecialUsableGroup = map[string]map[string]string{}

type GroupRatioSetting struct {
	GroupRatio              *types.RWMap[string, float64]            `json:"group_ratio"`
	GroupGroupRatio         *types.RWMap[string, map[string]float64] `json:"group_group_ratio"`
	GroupSpecialUsableGroup *types.RWMap[string, map[string]string]  `json:"group_special_usable_group"`
}

var groupRatioSetting GroupRatioSetting

func init() {
	groupSpecialUsableGroup := types.NewRWMap[string, map[string]string]()
	groupSpecialUsableGroup.AddAll(defaultGroupSpecialUsableGroup)

	groupRatioMap.AddAll(defaultGroupRatio)
	groupGroupRatioMap.AddAll(defaultGroupGroupRatio)

	groupRatioSetting = GroupRatioSetting{
		GroupSpecialUsableGroup: groupSpecialUsableGroup,
		GroupRatio:              groupRatioMap,
		GroupGroupRatio:         groupGroupRatioMap,
	}

	config.GlobalConfig.Register("group_ratio_setting", &groupRatioSetting)
}

func GetGroupRatioSetting() *GroupRatioSetting {
	if groupRatioSetting.GroupSpecialUsableGroup == nil {
		groupRatioSetting.GroupSpecialUsableGroup = types.NewRWMap[string, map[string]string]()
		groupRatioSetting.GroupSpecialUsableGroup.AddAll(defaultGroupSpecialUsableGroup)
	}
	return &groupRatioSetting
}

func GetGroupRatioCopy() map[string]float64 {
	return groupRatioMap.ReadAll()
}

func ContainsGroupRatio(name string) bool {
	_, ok := groupRatioMap.Get(name)
	return ok
}

func GroupRatio2JSONString() string {
	return groupRatioMap.MarshalJSONString()
}

func UpdateGroupRatioByJSONString(jsonStr string) error {
	return types.LoadFromJsonString(groupRatioMap, jsonStr)
}

const FallbackGroupRatio = 1.0

// GetDefaultGroupRatio returns the configured global discount ratio for the
// "default" user group, or FallbackGroupRatio (1.0) when unset.
func GetDefaultGroupRatio() float64 {
	if ratio, ok := groupRatioMap.Get("default"); ok {
		return ratio
	}
	return FallbackGroupRatio
}

// HasDedicatedGroupRatio reports whether groupName is a non-default user group
// with an explicitly configured global ratio other than 1.0 (100%).
func HasDedicatedGroupRatio(groupName string) (float64, bool) {
	trimmed := strings.TrimSpace(groupName)
	if trimmed == "" || trimmed == "default" || trimmed == "auto" {
		return GetDefaultGroupRatio(), false
	}
	ratio, ok := groupRatioMap.Get(trimmed)
	if !ok || ratio == 1 {
		return GetDefaultGroupRatio(), false
	}
	return ratio, true
}

// EffectiveAccountGroupRatio resolves the effective global discount ratio for
// an account group: dedicated groups with a custom non-100% global ratio use
// their own ratio, while unauthenticated, "default", unconfigured, or 100%-placeholder
// groups inherit the "default" user group's global ratio.
func EffectiveAccountGroupRatio(groupName string) float64 {
	if ratio, ok := HasDedicatedGroupRatio(groupName); ok {
		return ratio
	}
	return GetDefaultGroupRatio()
}

func GetGroupRatio(name string) float64 {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" || trimmed == "auto" {
		return GetDefaultGroupRatio()
	}
	ratio, ok := groupRatioMap.Get(trimmed)
	if !ok {
		common.SysLog(common.LogText("group ratio not found: %s", trimmed))
		return GetDefaultGroupRatio()
	}
	return ratio
}

func GetGroupGroupRatio(userGroup, usingGroup string) (float64, bool) {
	gp, ok := groupGroupRatioMap.Get(userGroup)
	if !ok {
		return -1, false
	}
	ratio, ok := gp[usingGroup]
	if !ok {
		return -1, false
	}
	return ratio, true
}

func GroupGroupRatio2JSONString() string {
	return groupGroupRatioMap.MarshalJSONString()
}

func UpdateGroupGroupRatioByJSONString(jsonStr string) error {
	return types.LoadFromJsonString(groupGroupRatioMap, jsonStr)
}

func CheckGroupRatio(jsonStr string) error {
	checkGroupRatio := make(map[string]float64)
	err := common.Unmarshal([]byte(jsonStr), &checkGroupRatio)
	if err != nil {
		return err
	}
	for name, ratio := range checkGroupRatio {
		if ratio < 0 {
			return errors.New("group ratio must be not less than 0: " + name)
		}
	}
	return nil
}
