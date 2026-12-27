package controller

import (
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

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
	if err := model.DB.Select("id", "name", "type", "status", "priority", "weight", "tag", "remark", "group", "model_mapping").Order("id").Find(&rows).Error; err != nil {
		return nil, err
	}
	prices := map[int][]model.Pricing{}
	for _, p := range model.GetPricing() {
		seen := map[int]bool{}
		for _, b := range p.Bindings {
			if seen[b.ID] {
				continue
			}
			if price, ok := p.ForBinding(b); ok {
				prices[b.ID] = append(prices[b.ID], price)
				seen[b.ID] = true
			}
		}
	}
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
			Models:       prices[c.Id],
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
	common.ApiSuccess(c, gin.H{"rules": book.Rules, "revision": book.Revision, "channels": channels, "vendors": model.GetVendors(), "exchange": operation_setting.USDExchangeRate})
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
	if err := model.UpdateChannelPricingRule(req.Rule, req.Revision); err != nil {
		if errors.Is(err, model.ErrChannelPricesChanged) {
			c.JSON(http.StatusConflict, gin.H{"success": false, "message": "Prices changed. Reload and try again."})
			return
		}
		invalid()
		return
	}
	explicitGroups := make([]string, 0, len(req.Rule.AllowedGroups)+len(req.Rule.GroupRatios)+len(req.Rule.GroupModelRatios))
	explicitGroups = append(explicitGroups, req.Rule.AllowedGroups...)
	for _, groups := range req.Rule.ModelAllowedGroups {
		explicitGroups = append(explicitGroups, groups...)
	}
	for group, ratio := range req.Rule.GroupRatios {
		if ratio != nil {
			explicitGroups = append(explicitGroups, group)
		}
	}
	for group, models := range req.Rule.GroupModelRatios {
		if len(models) > 0 {
			explicitGroups = append(explicitGroups, group)
		}
	}
	var openGroups []string
	if len(req.Rule.AllowedGroups) == 0 {
		openGroups = make([]string, 0, len(allGroups))
		for group := range allGroups {
			if group != "auto" && !setting.IsRestrictedGroup(group) {
				openGroups = append(openGroups, group)
			}
		}
	}
	for _, cid := range memberIDs {
		if syncErr := model.SyncChannelRoutingGroups(cid, explicitGroups, openGroups); syncErr != nil {
			common.SysLog(common.LogText("failed to sync channel routing groups for channel %d: %v", cid, syncErr))
		}
	}
	recordManageAudit(c, "channel.pricing.update", map[string]any{"channel_id": primaryCh.ID, "channel_ids": memberIDs, "previous_revision": req.Revision, "rule": req.Rule})
	common.ApiSuccess(c, nil)
}
