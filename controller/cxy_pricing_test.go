package controller

import (
	"testing"

	"github.com/QuantumNous/new-api/model"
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
