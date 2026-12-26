package setting

import (
	"maps"
	"slices"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
)

// The default descriptions are English source keys that the web console
// translates; descriptions an administrator saves are shown as written.
var userUsableGroups = map[string]string{
	"default": "Default group",
}
var userUsableGroupsMutex sync.RWMutex

var restrictedGroups []string
var restrictedGroupsMutex sync.RWMutex

func GetUserUsableGroupsCopy() map[string]string {
	userUsableGroupsMutex.RLock()
	defer userUsableGroupsMutex.RUnlock()

	copyUserUsableGroups := make(map[string]string, len(userUsableGroups)+1)
	maps.Copy(copyUserUsableGroups, userUsableGroups)
	if _, ok := copyUserUsableGroups["default"]; !ok {
		copyUserUsableGroups["default"] = "Default group"
	}
	return copyUserUsableGroups
}

func UserUsableGroups2JSONString() string {
	userUsableGroupsMutex.RLock()
	defer userUsableGroupsMutex.RUnlock()

	jsonBytes, err := common.Marshal(userUsableGroups)
	if err != nil {
		common.SysLog(common.LogText("error marshalling user groups: %s", err.Error()))
	}
	return string(jsonBytes)
}

func UpdateUserUsableGroupsByJSONString(jsonStr string) error {
	userUsableGroupsMutex.Lock()
	defer userUsableGroupsMutex.Unlock()

	next := make(map[string]string)
	if err := common.Unmarshal([]byte(jsonStr), &next); err != nil {
		return err
	}
	if _, ok := next["default"]; !ok {
		next["default"] = "Default group"
	}
	userUsableGroups = next
	return nil
}

func GetUsableGroupDescription(groupName string) string {
	userUsableGroupsMutex.RLock()
	defer userUsableGroupsMutex.RUnlock()

	if desc, ok := userUsableGroups[groupName]; ok {
		return desc
	}
	return groupName
}

func GetRestrictedGroupsCopy() []string {
	restrictedGroupsMutex.RLock()
	defer restrictedGroupsMutex.RUnlock()

	return slices.Clone(restrictedGroups)
}

func IsRestrictedGroup(groupName string) bool {
	trimmed := strings.TrimSpace(groupName)
	if trimmed == "" || trimmed == "default" || trimmed == "auto" {
		return false
	}
	restrictedGroupsMutex.RLock()
	defer restrictedGroupsMutex.RUnlock()

	return slices.Contains(restrictedGroups, trimmed)
}

func RestrictedGroups2JSONString() string {
	restrictedGroupsMutex.RLock()
	defer restrictedGroupsMutex.RUnlock()

	if len(restrictedGroups) == 0 {
		return "[]"
	}
	jsonBytes, err := common.Marshal(restrictedGroups)
	if err != nil {
		common.SysLog(common.LogText("error marshalling restricted groups: %s", err.Error()))
		return "[]"
	}
	return string(jsonBytes)
}

func UpdateRestrictedGroupsByJSONString(jsonStr string) error {
	trimmed := strings.TrimSpace(jsonStr)
	if trimmed == "" {
		trimmed = "[]"
	}
	var parsed []string
	if err := common.Unmarshal([]byte(trimmed), &parsed); err != nil {
		return err
	}
	clean := make([]string, 0, len(parsed))
	for _, g := range parsed {
		g = strings.TrimSpace(g)
		if g == "" || g == "default" || g == "auto" {
			continue
		}
		if !slices.Contains(clean, g) {
			clean = append(clean, g)
		}
	}
	slices.Sort(clean)
	restrictedGroupsMutex.Lock()
	restrictedGroups = clean
	restrictedGroupsMutex.Unlock()
	return nil
}
