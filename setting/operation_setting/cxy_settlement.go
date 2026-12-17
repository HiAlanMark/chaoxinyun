package operation_setting

import (
	"math"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/shopspring/decimal"
)

// External prices and user-entered orders are yuan. Keep all balances in
// New API's integer quota units to preserve existing balances and API costs.
func ValidateSettlementOption(key, value string) error {
	switch key {
	case "general_setting.quota_display_type":
		if value != QuotaDisplayTypeCNY {
			return common.NewMessage("Chaoxinyun settles in CNY only")
		}
	case "DisplayInCurrencyEnabled":
		if value != "true" {
			return common.NewMessage("Chaoxinyun settles in CNY only")
		}
	case "Price", "USDExchangeRate", "QuotaPerUnit":
		amount, err := strconv.ParseFloat(value, 64)
		if err != nil || !PositiveRate(amount) {
			return common.NewMessage("Billing rates must be positive and finite")
		}
	}
	return nil
}

func PositiveRate(n float64) bool { return n > 0 && !math.IsInf(n, 0) && !math.IsNaN(n) }

func CNYQuota(amount decimal.Decimal, roundUp bool) (int, error) {
	unit, rate := common.QuotaPerUnit, USDExchangeRate
	if !PositiveRate(unit) || !PositiveRate(rate) {
		return 0, common.NewMessage("Quota unit is misconfigured")
	}
	quota := amount.Mul(decimal.NewFromFloat(unit)).Div(decimal.NewFromFloat(rate))
	if roundUp {
		quota = quota.Ceil()
	} else {
		quota = quota.Round(0)
	}
	return common.WalletQuotaFromDecimalStrict(quota)
}
