package controller

import (
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
)

type pricingChannel struct {
	ID     int                `json:"id"`
	Name   string             `json:"name"`
	Status int                `json:"status"`
	Groups map[string]float64 `json:"groups"`
	Models []model.Pricing    `json:"models"`
}

func pricingChannels() ([]pricingChannel, error) {
	var rows []model.Channel
	if err := model.DB.Select("id", "name", "status", "group").Order("id").Find(&rows).Error; err != nil {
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
		channel := pricingChannel{ID: c.Id, Name: c.Name, Status: c.Status, Groups: map[string]float64{}, Models: prices[c.Id]}
		enabled := strings.Split(c.Group, ",")
		for g, legacy := range groups {
			if g == "auto" {
				continue
			}
			if !slices.Contains(enabled, g) {
				usable := service.GetUserUsableGroups(g)
				if !slices.ContainsFunc(enabled, func(route string) bool { _, ok := usable[route]; return ok }) {
					continue
				}
			}
			if r, ok := ratio_setting.GetGroupGroupRatio(g, g); ok {
				legacy = r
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
	common.ApiSuccess(c, gin.H{"rules": book.Rules, "revision": book.Revision, "channels": channels, "exchange": operation_setting.USDExchangeRate})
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
	idx := slices.IndexFunc(channels, func(ch pricingChannel) bool { return ch.ID == req.Rule.ChannelID })
	if idx < 0 {
		invalid()
		return
	}
	ch := channels[idx]
	prices := map[string]model.Pricing{}
	for _, p := range ch.Models {
		prices[p.ModelName] = p
	}
	for name, b := range req.Rule.Bases {
		if p, ok := prices[name]; !ok || !p.AcceptsBase(b) {
			invalid()
			return
		}
	}
	for group := range req.Rule.GroupRatios {
		if _, ok := ch.Groups[group]; !ok {
			invalid()
			return
		}
	}
	for group, models := range req.Rule.GroupModelRatios {
		if _, ok := ch.Groups[group]; !ok {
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
	recordManageAudit(c, "channel.pricing.update", map[string]any{"channel_id": ch.ID, "previous_revision": req.Revision, "rule": req.Rule})
	common.ApiSuccess(c, nil)
}
