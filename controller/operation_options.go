package controller

import (
	"net/http"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/console_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

// The scope is fixed by the route, never selected by a client option name.
// In particular group administrators cannot access recharge rates or payments.
var operationKeys = map[string][]string{
	"groups":        {"GroupRatio", "UserUsableGroups", "RestrictedGroups", "GroupGroupRatio", "AutoGroups", "MaxTokenAutoGroups", "DefaultUseAutoGroup", "group_ratio_setting.group_special_usable_group"},
	"announcements": {"Notice", "console_setting.announcements", "console_setting.announcements_enabled"},
}

func GetOperationOptions(scope string) gin.HandlerFunc {
	return func(c *gin.Context) {
		rows := make([]model.Option, 0, len(operationKeys[scope]))
		common.OptionMapRWMutex.RLock()
		for _, key := range operationKeys[scope] {
			if value, ok := common.OptionMap[key]; ok {
				rows = append(rows, model.Option{Key: key, Value: value})
			} else if key == "RestrictedGroups" {
				rows = append(rows, model.Option{Key: key, Value: setting.RestrictedGroups2JSONString()})
			}
		}
		common.OptionMapRWMutex.RUnlock()
		common.ApiSuccess(c, rows)
	}
}

func UpdateOperationOption(scope string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var request struct {
			OptionUpdateRequest
			Updates []OptionUpdateRequest `json:"updates"`
		}
		invalid := func() { common.ApiErrorStatus(c, http.StatusBadRequest, common.NewMessage("Invalid parameters")) }
		if err := common.DecodeJson(http.MaxBytesReader(c.Writer, c.Request.Body, 2<<20), &request); err != nil {
			invalid()
			return
		}
		updates := request.Updates
		if updates == nil {
			updates = []OptionUpdateRequest{request.OptionUpdateRequest}
		} else if scope != "groups" || len(updates) == 0 || len(updates) > len(operationKeys[scope]) || request.Key != "" || request.Value != nil {
			invalid()
			return
		}
		values := make(map[string]string, len(updates))
		keys := make([]string, 0, len(updates))
		for _, option := range updates {
			if !slices.Contains(operationKeys[scope], option.Key) {
				common.ApiErrorStatus(c, http.StatusForbidden, common.NewMessage("Unauthorized, insufficient privileges"))
				return
			}
			switch v := option.Value.(type) {
			case bool:
				if option.Key == "DefaultUseAutoGroup" || option.Key == "console_setting.announcements_enabled" {
					option.Value = common.Interface2String(v)
				}
			case float64:
				if option.Key == "MaxTokenAutoGroups" {
					option.Value = common.Interface2String(v)
				}
			}
			value, ok := option.Value.(string)
			if _, duplicate := values[option.Key]; !ok || duplicate || !validOperationValue(option.Key, value) {
				invalid()
				return
			}
			values[option.Key] = value
			keys = append(keys, option.Key)
		}
		var prevGroups map[string]float64
		if nextGroupRatioRaw, hasGroupRatio := values["GroupRatio"]; hasGroupRatio {
			prevGroups = ratio_setting.GetGroupRatioCopy()
			if guardErr := validateGroupDeletionSafety(prevGroups, nextGroupRatioRaw); guardErr != nil {
				common.ApiErrorStatus(c, http.StatusBadRequest, guardErr)
				return
			}
		}
		var prevRestricted []string
		if _, hasRestricted := values["RestrictedGroups"]; hasRestricted {
			prevRestricted = setting.GetRestrictedGroupsCopy()
		}
		if err := model.UpdateOptionsBulk(values); err != nil {
			common.ApiError(c, err)
			return
		}
		if prevGroups != nil || prevRestricted != nil {
			syncAddedPublicGroups(prevGroups, prevRestricted)
		}
		recordManageAudit(c, "option.update", map[string]any{"key": strings.Join(keys, ",")})
		common.ApiSuccess(c, nil)
	}
}

func validateGroupDeletionSafety(prevGroups map[string]float64, nextGroupRatioRaw string) error {
	var nextGroups map[string]float64
	if err := common.Unmarshal([]byte(nextGroupRatioRaw), &nextGroups); err != nil || nextGroups == nil {
		return common.NewMessage("Invalid parameters")
	}
	if _, hasDefault := nextGroups["default"]; !hasDefault {
		return common.NewMessage("Default user group cannot be deleted")
	}
	var deleted []string
	for g := range prevGroups {
		if g == "" || g == "auto" {
			continue
		}
		if _, exists := nextGroups[g]; !exists {
			deleted = append(deleted, g)
		}
	}
	if len(deleted) == 0 {
		return nil
	}
	slices.Sort(deleted)
	book, err := model.ChannelPrices()
	if err != nil {
		return err
	}
	for _, g := range deleted {
		if model.DB != nil && model.DB.Migrator().HasTable(&model.User{}) {
			var userCount int64
			if dbErr := model.DB.Model(&model.User{}).Where(map[string]any{"group": g}).Count(&userCount).Error; dbErr == nil && userCount > 0 {
				return common.NewMessage("Cannot delete user group {{group}} while users are still assigned to it", map[string]any{"group": g})
			}
		}
		if book != nil && book.ReferencesGroup(g) {
			return common.NewMessage("Cannot delete user group {{group}} while passage pricing or access rules still reference it", map[string]any{"group": g})
		}
	}
	return nil
}

func syncAddedPublicGroups(prevGroups map[string]float64, prevRestricted []string) {
	nextGroups := ratio_setting.GetGroupRatioCopy()
	var added []string
	for g := range nextGroups {
		if g == "" || g == "auto" || setting.IsRestrictedGroup(g) {
			continue
		}
		newlyAdded := prevGroups != nil
		if newlyAdded {
			_, existed := prevGroups[g]
			newlyAdded = !existed
		}
		unrestrictedNow := slices.Contains(prevRestricted, g) && !setting.IsRestrictedGroup(g)
		if newlyAdded || unrestrictedNow {
			added = append(added, g)
		}
	}
	if len(added) > 0 {
		if err := model.SyncPublicChannelsForGroups(added); err != nil {
			common.SysLog(common.LogText("failed to sync public channels for new groups: %v", err))
		}
	}
}

func validGroupName(name string) bool {
	return name != "" && name == strings.TrimSpace(name) && utf8.RuneCountInString(name) <= 64 && !strings.ContainsAny(name, ",\x00\n\r")
}

// Decode before writing. JSON null must never turn into a zero price.
func validOperationValue(key, value string) bool {
	switch key {
	case "Notice":
		return len(value) <= 256<<10 && !strings.ContainsRune(value, 0)
	case "console_setting.announcements":
		return strings.HasPrefix(strings.TrimSpace(value), "[") && console_setting.ValidateConsoleSettings(value, "Announcements") == nil
	case "DefaultUseAutoGroup", "console_setting.announcements_enabled":
		return value == "true" || value == "false"
	case "MaxTokenAutoGroups":
		return setting.ValidateMaxTokenAutoGroups(value) == nil
	case "AutoGroups":
		var names []string
		if common.Unmarshal([]byte(value), &names) != nil || names == nil {
			return false
		}
		for _, name := range names {
			if !validGroupName(name) {
				return false
			}
		}
		return true
	case "RestrictedGroups":
		var names []string
		if common.Unmarshal([]byte(value), &names) != nil || names == nil {
			return false
		}
		for _, name := range names {
			if !validGroupName(name) || name == "default" || name == "auto" {
				return false
			}
		}
		return true
	case "GroupRatio", "GroupGroupRatio", "UserUsableGroups", "group_ratio_setting.group_special_usable_group":
		var items map[string]any
		if common.Unmarshal([]byte(value), &items) != nil || items == nil {
			return false
		}
		numeric := key == "GroupRatio" || key == "GroupGroupRatio"
		nested := key == "GroupGroupRatio" || key == "group_ratio_setting.group_special_usable_group"
		for name, item := range items {
			if !validGroupName(name) {
				return false
			}
			if !nested {
				if !validGroupValue(item, numeric) {
					return false
				}
				continue
			}
			children, ok := item.(map[string]any)
			if !ok {
				return false
			}
			for child, v := range children {
				if !validGroupName(child) || !validGroupValue(v, numeric) {
					return false
				}
			}
		}
		return true
	}
	return false
}

func validGroupValue(value any, numeric bool) bool {
	if numeric {
		number, ok := value.(float64)
		return ok && number >= 0
	}
	_, ok := value.(string)
	return ok
}
