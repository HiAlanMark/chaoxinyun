package model

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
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
	rows := p.Offers(book, "vip", .5)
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
