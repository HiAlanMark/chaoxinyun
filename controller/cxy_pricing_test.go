package controller

import (
	"testing"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCustomerPricingIgnoresUnroutedRelayDeclarations(t *testing.T) {
	rows := []model.Pricing{{
		ModelName: "video", EnableGroup: []string{"default"}, OrdinaryPricing: true,
		TaskProviders: map[string][]string{"default": {"active"}},
		BillingPluginVariants: []model.PricingPluginVariant{
			{PluginKey: "offline-relay", BillingMode: "tiered_expr"},
			{PluginKey: "active", BillingExpr: "active-price", BillingMode: "tiered_expr"},
		},
	}}
	for _, viewer := range []string{"default", ""} {
		got := customerPricing(rows, map[string]string{"default": "standard"}, viewer)
		require.Len(t, got, 1)
		require.False(t, got[0].OrdinaryPricing)
		require.Empty(t, got[0].BillingPluginVariants)
		require.Equal(t, "active-price", got[0].BillingExpr)
	}
	require.True(t, rows[0].OrdinaryPricing)
	require.Len(t, rows[0].BillingPluginVariants, 2)
	rows[0].OrdinaryGroups = map[string]bool{"partner": true}
	got := customerPricing(rows, map[string]string{"default": "standard"}, "default")
	require.False(t, got[0].OrdinaryPricing)
	rows[0].OrdinaryGroups["all"] = true
	got = customerPricing(rows, map[string]string{"default": "standard"}, "default")
	require.True(t, got[0].OrdinaryPricing)
	require.Len(t, got[0].BillingPluginVariants, 1)
	require.Equal(t, "active", got[0].BillingPluginVariants[0].PluginKey)
}

func TestCustomerPricingListsOnlyActiveTaskOverrides(t *testing.T) {
	rows := []model.Pricing{{
		ModelName: "video", TaskProviders: map[string][]string{"default": {"main"}, "vip": {"second"}},
		BillingPluginVariants: []model.PricingPluginVariant{
			{PluginKey: "installed-only", BillingExpr: "unused"}, {PluginKey: "main", BillingExpr: "standard"},
			{PluginKey: "second", BillingMode: "tiered_expr"},
		},
	}}
	require.True(t, pricedTaskModels(rows, []string{"default"})["video"])
	require.False(t, pricedTaskModels(rows, []string{"vip"})["video"])
	require.False(t, pricedTaskModels(rows, []string{"unknown"})["video"])
	rows[0].TaskProviders["all"] = []string{"main"}
	require.True(t, pricedTaskModels(rows, []string{"vip"})["video"])
}

func TestCustomerPricingUsesOnlyRoutableTaskProviders(t *testing.T) {
	const m = "video"
	rows := []model.Pricing{{
		ModelName: m, EnableGroup: []string{"default", "partner"},
		TaskProviders: map[string][]string{"default": {"main"}, "partner": {"second"}},
		BillingPluginVariants: []model.PricingPluginVariant{
			{PluginKey: "installed-only", BillingExpr: "unused"},
			{PluginKey: "main", BillingExpr: "standard", BillingMode: "tiered_expr"},
			{PluginKey: "second", BillingExpr: "special", BillingMode: "tiered_expr"},
		},
	}}
	usable := map[string]string{"default": "Standard", "partner": "Partner"}
	for group, expr := range map[string]string{"default": "standard", "partner": "special"} {
		got := customerPricing(rows, usable, group)
		require.Len(t, got, 1)
		require.Empty(t, got[0].BillingPluginVariants)
		require.Equal(t, expr, got[0].BillingExpr)
		require.Equal(t, "tiered_expr", got[0].BillingMode)
	}
	require.Len(t, rows[0].BillingPluginVariants, 3)
	require.Empty(t, rows[0].BillingExpr)
	rows[0].TaskProviders["all"] = []string{"second"}
	got := customerPricing(rows, usable, "default")
	require.Len(t, got[0].BillingPluginVariants, 2)
	require.Equal(t, "main", got[0].BillingPluginVariants[0].PluginKey)
	require.Equal(t, "second", got[0].BillingPluginVariants[1].PluginKey)
	require.Len(t, rows[0].BillingPluginVariants, 3)
	// Two channels with the exact same charge should have one public quote.
	rows[0].BillingPluginVariants[2].BillingExpr = "standard"
	same := customerPricing(rows, usable, "default")
	require.Empty(t, same[0].BillingPluginVariants)
	require.Equal(t, "standard", same[0].BillingExpr)
	require.Len(t, rows[0].BillingPluginVariants, 3)
	// A different group may be in the viewer's usable set. It must not
	// expose inactive provider prices when their own group has no route.
	delete(rows[0].TaskProviders, "all")
	other := customerPricing(rows, usable, "unavailable")
	require.Empty(t, other[0].BillingPluginVariants)
	require.Empty(t, other[0].BillingExpr)
}

func TestCustomerPricingTaskPolicyRespectsKeyLimits(t *testing.T) {
	const name = "cxy-test-provider-specific-tariff"
	lookups := 0
	policy := modelListPolicy{limited: true, models: map[string]bool{"other": true},
		taskPrice: func(modelName string) bool {
			lookups++
			return modelName == name
		},
	}
	require.False(t, policy.allows(name))
	require.Zero(t, lookups)
	policy.models[name] = true
	require.True(t, policy.allows(name))
	require.Equal(t, 1, lookups)
	require.False(t, policy.allows("cxy-test-unlisted"))
	delete(policy.models, name)
	policy.acceptUnsetPrice = true
	require.False(t, policy.allows(name))
}

func TestCustomerPricingAndGroupFallbackInheritDefaultBillingAndPrice(t *testing.T) {
	origUsable := setting.UserUsableGroups2JSONString()
	origRestricted := setting.RestrictedGroups2JSONString()
	origRatios := ratio_setting.GroupRatio2JSONString()
	t.Cleanup(func() {
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(origUsable))
		require.NoError(t, setting.UpdateRestrictedGroupsByJSONString(origRestricted))
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(origRatios))
	})

	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"Default group"}`))
	require.NoError(t, setting.UpdateRestrictedGroupsByJSONString(`["secret_whitelist"]`))
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":0.85,"custom_corp":1,"vip_global":0.6}`))

	rows := []model.Pricing{{
		ModelName:       "wan3.0-video",
		EnableGroup:     []string{"default"},
		OrdinaryPricing: true,
		OrdinaryGroups:  map[string]bool{"default": true},
		TaskProviders:   map[string][]string{"default": {"cxy-video"}},
		BillingPluginVariants: []model.PricingPluginVariant{
			{PluginKey: "cxy-video", BillingExpr: `tier("base", u("seconds") * 1.2)`, BillingMode: "tiered_expr"},
		},
	}}

	// 1. Anonymous ("") and default ("default") viewers get default group's billing method & 0.85 discount.
	for _, rawViewer := range []string{"", "default"} {
		usable := service.GetUserUsableGroups(rawViewer)
		viewer, ratios := service.PricingGroupRatios(rawViewer, usable)
		assert.Equal(t, "default", viewer)
		assert.InDelta(t, 0.85, ratios["default"], 1e-10)
		got := customerPricing(rows, usable, viewer)
		require.Len(t, got, 1)
		assert.True(t, got[0].OrdinaryPricing)
		assert.Equal(t, "tiered_expr", got[0].BillingPluginVariants[0].BillingMode)
		assert.Contains(t, got[0].EnableGroup, "default")
	}

	// 2. Dedicated group "custom_corp" without its own model/passage/global discount inherits
	// default group's billing method, EnableGroup visibility, featured listing, and 0.85 discount.
	corpUsable := service.GetUserUsableGroups("custom_corp")
	corpViewer, corpRatios := service.PricingGroupRatios("custom_corp", corpUsable)
	assert.Equal(t, "custom_corp", corpViewer)
	assert.InDelta(t, 0.85, corpRatios["custom_corp"], 1e-10)

	corpPricing := customerPricing(rows, corpUsable, corpViewer)
	require.Len(t, corpPricing, 1)
	assert.Contains(t, corpPricing[0].EnableGroup, "custom_corp")
	assert.True(t, corpPricing[0].OrdinaryPricing)
	require.Len(t, corpPricing[0].BillingPluginVariants, 1)
	assert.Equal(t, `tier("base", u("seconds") * 1.2)`, corpPricing[0].BillingPluginVariants[0].BillingExpr)
	assert.Equal(t, []string{"wan3.0-video"}, latestListedModels([]string{"wan3.0-video"}, rows, "custom_corp"))

	// 3. Dedicated group "vip_global" with explicit global 0.6 discount keeps 0.6 while still inheriting default billing method.
	vipUsable := service.GetUserUsableGroups("vip_global")
	vipViewer, vipRatios := service.PricingGroupRatios("vip_global", vipUsable)
	assert.Equal(t, "vip_global", vipViewer)
	assert.InDelta(t, 0.6, vipRatios["vip_global"], 1e-10)
	vipPricing := customerPricing(rows, vipUsable, vipViewer)
	require.Len(t, vipPricing, 1)
	assert.Contains(t, vipPricing[0].EnableGroup, "vip_global")
	require.Len(t, vipPricing[0].BillingPluginVariants, 1)

	// 4. Restricted whitelist-only group does NOT inherit default task billing routes without explicit authorization.
	secUsable := service.GetUserUsableGroups("secret_whitelist")
	secPricing := customerPricing(rows, secUsable, "secret_whitelist")
	require.Len(t, secPricing, 1)
	assert.Empty(t, secPricing[0].BillingExpr)
	assert.Empty(t, secPricing[0].BillingPluginVariants)
}
