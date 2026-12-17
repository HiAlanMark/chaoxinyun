package controller

import (
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/require"
	"testing"
)

func TestYuanTopupQuoteAndQuota(t *testing.T) {
	settings := operation_setting.GetGeneralSetting()
	oldCurrency, oldPrice, oldRate, oldUnit := settings.QuotaDisplayType, operation_setting.Price, operation_setting.USDExchangeRate, common.QuotaPerUnit
	oldDiscount := operation_setting.GetPaymentSetting().AmountDiscount
	t.Cleanup(func() {
		settings.QuotaDisplayType, operation_setting.Price, operation_setting.USDExchangeRate, common.QuotaPerUnit = oldCurrency, oldPrice, oldRate, oldUnit
		operation_setting.GetPaymentSetting().AmountDiscount = oldDiscount
	})
	settings.QuotaDisplayType, operation_setting.Price, operation_setting.USDExchangeRate, common.QuotaPerUnit = "CNY", 7.3, 7.3, 500000
	operation_setting.GetPaymentSetting().AmountDiscount = map[int]float64{100: 0.9}
	require.Equal(t, 73.0, getPayMoney(73, "default"))
	require.Equal(t, 90.0, getPayMoney(100, "default"))
	credit, err := getTopUpQuota(73)
	require.NoError(t, err)
	require.Equal(t, 5000000, credit)
	quota, err := getTopUpQuota(10)
	require.NoError(t, err)
	require.InDelta(t, 10, float64(quota)*7.3/500000, 0.00001)
	operation_setting.USDExchangeRate = 0
	_, err = getTopUpQuota(50)
	require.Error(t, err)
}

func TestYuanCallbackValue(t *testing.T) {
	require.True(t, epayMoneyMatches("7.3", 7.3))
	require.True(t, epayMoneyMatches("7.30", 7.3))
	for _, money := range []string{"", "NaN", "7.299", "0.01", "-7.30", "70", "1e10"} {
		require.False(t, epayMoneyMatches(money, 7.3))
	}
}

func TestYuanPresetRespectsTheGroupAndDiscount(t *testing.T) {
	previous := common.TopupGroupRatio2JSONString()
	t.Cleanup(func() { require.NoError(t, common.UpdateTopupGroupRatioByJSONString(previous)) })
	require.NoError(t, common.UpdateTopupGroupRatioByJSONString(`{"default":1,"member":0.8}`))
	oldPrice, oldRate := operation_setting.Price, operation_setting.USDExchangeRate
	oldDiscount := operation_setting.GetPaymentSetting().AmountDiscount
	t.Cleanup(func() {
		operation_setting.Price, operation_setting.USDExchangeRate = oldPrice, oldRate
		operation_setting.GetPaymentSetting().AmountDiscount = oldDiscount
	})
	operation_setting.Price, operation_setting.USDExchangeRate = 7.3, 7.3
	operation_setting.GetPaymentSetting().AmountDiscount = map[int]float64{100: 0.9}
	require.Equal(t, 0.8, topupMultiplier("member"))
	require.Equal(t, 72.0, getPayMoney(100, "member"))
	require.Equal(t, 90.0, getPayMoney(100, "default"))
}
