package model

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"math"
	"testing"
)

func TestChannelPricingIsolationAndRevision(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Option{}))
	prev := common.OptionMap
	common.OptionMap = map[string]string{}
	t.Cleanup(func() { common.OptionMap = prev; DB.Where("key = ?", channelPricingOptionKey).Delete(&Option{}) })
	book, err := ChannelPrices()
	require.NoError(t, err)
	a, b, vip, special, free := 2., 3., .8, .6, 0.
	r := ChannelPricingRule{ChannelID: 21, Label: "route A", Bases: map[string]ChannelBase{"m": {Request: &a}}, GroupRatios: map[string]*float64{"vip": &vip}, GroupModelRatios: map[string]map[string]*float64{"vip": {"m": &special}, "trial": {"m": &free}}}
	require.NoError(t, UpdateChannelPricingRule(r, book.Revision))
	require.ErrorIs(t, UpdateChannelPricingRule(r, book.Revision), ErrChannelPricesChanged)
	first, err := SelectedChannelPrice(21, "vip", "m")
	require.NoError(t, err)
	require.Equal(t, .6, first.Ratio)
	book, err = ChannelPrices()
	require.NoError(t, err)
	require.NoError(t, UpdateChannelPricingRule(ChannelPricingRule{ChannelID: 22, Bases: map[string]ChannelBase{"m": {Request: &b}}, GroupRatios: r.GroupRatios}, book.Revision))
	book, err = ChannelPrices()
	require.NoError(t, err)
	p := Pricing{ModelName: "m", QuotaType: 1, ModelPrice: 10, Bindings: []PricingBinding{{ID: 22, Group: "vip"}, {ID: 21, Group: "vip"}, {ID: 23, Group: "other"}}}
	rows := p.Offers(book, "vip", map[string]float64{"vip": .5}, .5)
	require.Len(t, rows, 2)
	for i, want := range []float64{1.2, 2.4} {
		require.InDelta(t, want, rows[i].Price.ModelPrice*rows[i].Ratio*operation_setting.USDExchangeRate, 1e-9)
	}
	raw, err := common.Marshal(rows)
	require.NoError(t, err)
	require.NotContains(t, string(raw), "trial")
	require.NotContains(t, string(raw), "group_ratios")
	require.Equal(t, 10., p.ModelPrice)
	require.Equal(t, .8, r.Quote("vip", "other", .3).Ratio)
	require.Equal(t, .3, r.Quote("default", "m", .3).Ratio)
	require.Zero(t, r.Quote("trial", "m", .3).Ratio)
	require.NoError(t, UpdateChannelPricingRule(ChannelPricingRule{ChannelID: 21}, book.Revision))
	require.Equal(t, .6, first.Ratio)
	q, err := SelectedChannelPrice(21, "vip", "m")
	require.NoError(t, err)
	require.False(t, q.Configured)
}
func TestChannelPricingValidation(t *testing.T) {
	for _, v := range []float64{-.1, 1.01, math.Inf(1), math.NaN()} {
		_, err := normalizeChannelPricingRules([]ChannelPricingRule{{ChannelID: 1, GroupRatios: map[string]*float64{"g": &v}}})
		require.Error(t, err)
	}
	for _, s := range []string{`null`, `[{"channel_id":1,"group_ratios":{"g":null}}]`, `[{"channel_id":1,"bases":{"m":{"input_cny":0,"output_cny":1}}}]`, `[{"channel_id":1},{"channel_id":1}]`} {
		require.Error(t, validateOptionValue(channelPricingOptionKey, s))
	}
}

func TestChannelPricingTwoLayers(t *testing.T) {
	rate, markup, group, special, free, flat := .6, 1.2, .8, .7, 0., 5.
	a := ChannelPricingRule{ChannelID: 1, DefaultScale: &rate, GroupRatios: map[string]*float64{"vip": &group}, GroupModelRatios: map[string]map[string]*float64{"vip": {"wan": &special}, "trial": {"wan": &free}}, Bases: map[string]ChannelBase{"deepseek": {Scale: &markup}, "manual": {Request: &flat}}}
	b := ChannelPricingRule{ChannelID: 2, DefaultScale: &markup}
	book := &ChannelPriceBook{byID: map[int]ChannelPricingRule{1: a, 2: b}}
	p := Pricing{ModelName: "wan", QuotaType: 1, ModelPrice: 10 / operation_setting.USDExchangeRate, Bindings: []PricingBinding{{ID: 1, Group: "default"}, {ID: 1, Group: "vip"}, {ID: 2, Group: "default"}, {ID: 3, Group: "restricted"}}}
	rows := p.Offers(book, "vip", map[string]float64{"vip": .45, "default": .25}, .9)
	require.Len(t, rows, 2)
	for i, want := range []float64{4.2, 10.8} {
		assert.InDelta(t, want, rows[i].Price.ModelPrice*operation_setting.USDExchangeRate*rows[i].Ratio, 1e-9)
		assert.Equal(t, []string{"vip"}, rows[i].Price.EnableGroup)
	}
	assert.Equal(t, []string{"vip", "default"}, rows[0].RoutingGroups)
	delete(book.byID, 2)
	inherited := p.Offers(book, "vip", map[string]float64{"vip": .45, "default": .25}, .9)
	require.Len(t, inherited, 2)
	assert.True(t, inherited[1].Configured)
	assert.Equal(t, .9, inherited[1].Ratio)
	book.byID[1] = ChannelPricingRule{ChannelID: 1, GroupModelRatios: map[string]map[string]*float64{"other": {"wan": &free}}}
	shared := p.Offers(book, "vip", map[string]float64{"vip": .45, "default": .25}, .9)
	require.True(t, shared[0].Configured)
	require.Equal(t, .9, shared[0].Ratio)
	delete(book.byID, 1)
	original := p.Offers(book, "vip", map[string]float64{"vip": .45, "default": .25}, .9)
	assert.False(t, original[1].Configured)
	assert.Equal(t, .25, original[1].Ratio)
	assert.InDelta(t, .48, a.Quote("vip", "ali", .9).Ratio, 1e-10)
	assert.InDelta(t, .96, a.Quote("vip", "deepseek", .9).Ratio, 1e-10)
	assert.InDelta(t, .8, a.Quote("vip", "manual", .9).Ratio, 1e-10)
	assert.Zero(t, a.Quote("trial", "wan", 1).Ratio)
	for _, price := range []Pricing{{QuotaType: 1}, {QuotaType: 0}, {BillingExpr: "variable"}} {
		assert.True(t, price.AcceptsBase(ChannelBase{Scale: &markup}))
	}
	for _, bad := range []float64{-1, 101, math.Inf(1), math.NaN()} {
		_, err := normalizeChannelPricingRules([]ChannelPricingRule{{ChannelID: 1, DefaultScale: &bad}})
		require.Error(t, err)
	}
}
