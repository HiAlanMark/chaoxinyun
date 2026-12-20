package controller

import (
	"testing"

	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/require"
)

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
