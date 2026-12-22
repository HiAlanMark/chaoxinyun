package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/require"
)

func TestCNYSubscriptionAndHistoricalCurrency(t *testing.T) {
	oldRate, oldUnit := operation_setting.USDExchangeRate, common.QuotaPerUnit
	t.Cleanup(func() { operation_setting.USDExchangeRate, common.QuotaPerUnit = oldRate, oldUnit })
	operation_setting.USDExchangeRate, common.QuotaPerUnit = 7.3, 500000
	for _, item := range []SubscriptionPlan{{Currency: "USD", PriceAmount: 1}, {Currency: "CNY", PriceAmount: 7.3}} {
		p, err := item.ForCNY()
		require.NoError(t, err)
		require.Equal(t, "CNY", p.Currency)
		require.Equal(t, 7.3, p.PriceAmount)
		quota, err := calcSubscriptionBalanceQuota(p.PriceAmount)
		require.NoError(t, err)
		require.Equal(t, 500000, quota)
	}
	_, err := (SubscriptionPlan{Currency: "EUR", PriceAmount: 4}).ForCNY()
	require.Error(t, err)
}
func TestCNYSettlementOptions(t *testing.T) {
	for _, opt := range [][2]string{{"USDExchangeRate", "NaN"}, {"USDExchangeRate", "0"}, {"Price", "-1"}, {"general_setting.quota_display_type", "USD"}, {"DisplayInCurrencyEnabled", "false"}} {
		require.Error(t, validateOptionValue(opt[0], opt[1]))
	}
	require.NoError(t, validateOptionValue("general_setting.quota_display_type", "CNY"))
}
func TestCNYSettlementUnitIsStable(t *testing.T) {
	oldRate, oldUnit := operation_setting.USDExchangeRate, common.QuotaPerUnit
	t.Cleanup(func() { operation_setting.USDExchangeRate, common.QuotaPerUnit = oldRate, oldUnit })
	operation_setting.USDExchangeRate, common.QuotaPerUnit = 1, 500000
	require.Error(t, validateOptionValue("USDExchangeRate", "7.3"))
	require.Error(t, validateOptionValue("QuotaPerUnit", "1000000"))
	require.NoError(t, validateOptionValue("USDExchangeRate", "1.00"))
	require.NoError(t, validateOptionValue("QuotaPerUnit", "500000"))
	// Loading a legacy deployment must preserve its existing unit.
	require.NoError(t, operation_setting.ValidateSettlementOption("USDExchangeRate", "7.3"))
	operation_setting.USDExchangeRate = 7.3
	require.NoError(t, validateOptionValue("USDExchangeRate", "7.30"))
	require.Error(t, validateOptionValue("USDExchangeRate", "1"))
}
func TestYuanCreditSnapshotDoesNotReprice(t *testing.T) {
	topup := TopUp{Amount: 73, Money: 65.70, Currency: "CNY", CreditedQuota: 5000000, PaymentProvider: PaymentProviderEpay}
	quota, err := topup.epayCredit()
	require.NoError(t, err)
	require.Equal(t, 5000000, quota)
	topup.CreditedQuota = 0
	_, err = topup.epayCredit()
	require.Error(t, err)
	topup.Currency = ""
	quota, err = topup.epayCredit()
	require.NoError(t, err)
	require.Equal(t, int(73*common.QuotaPerUnit), quota)
}

func TestCNYHistoryStatusScope(t *testing.T) {
	setupUserSessionTest(t)
	require.NoError(t, DB.AutoMigrate(&TopUp{}))
	t.Cleanup(func() {
		DB.Where("trade_no in ?", []string{"CX-A-1", "CX-A-2", "CX-A-3", "CX-A-4", "CX-B-1"}).Delete(&TopUp{})
	})
	now := common.GetTimestamp()
	for _, row := range []TopUp{
		{UserId: 17, TradeNo: "CX-A-1", Status: common.TopUpStatusSuccess, CreateTime: now},
		{UserId: 17, TradeNo: "CX-A-2", Status: common.TopUpStatusPending, CreateTime: now},
		{UserId: 17, TradeNo: "CX-A-3", Status: common.TopUpStatusSuccess, CreateTime: now - 32*86400},
		{UserId: 18, TradeNo: "CX-A-4", Status: common.TopUpStatusSuccess, CreateTime: now},
		{UserId: 17, TradeNo: "CX-B-1", Status: common.TopUpStatusSuccess, CreateTime: now},
	} {
		require.NoError(t, DB.Create(&row).Error)
	}
	page := &common.PageInfo{Page: 1, PageSize: 2}
	rows, total, err := SearchUserTopUps(17, "CX-A%", common.TopUpStatusSuccess, page)
	require.NoError(t, err)
	require.EqualValues(t, 1, total)
	require.Len(t, rows, 1)
	require.Equal(t, "CX-A-1", rows[0].TradeNo)
	rows, total, err = SearchAllTopUps("CX-A%", common.TopUpStatusSuccess, page)
	require.NoError(t, err)
	require.EqualValues(t, 3, total)
	require.Len(t, rows, 2)
	_, _, err = SearchUserTopUps(17, "", "invalid", page)
	require.ErrorIs(t, err, ErrTopUpStatusInvalid)
}
