package model

import (
	"fmt"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// RechargeAlipay accepts a verified server receipt. The merchant order row
// serializes retries across replicas. The unique gateway ID additionally
// prevents a receipt from settling a different order.
func RechargeAlipay(order, tradeID, amount, callerIP string) error {
	paid, err := decimal.NewFromString(amount)
	if err != nil || !paid.IsPositive() || !paid.Equal(paid.Round(2)) || order == "" || tradeID == "" {
		return ErrPaymentMethodMismatch
	}
	var row TopUp
	credited := 0
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).Where("trade_no = ?", order).First(&row).Error; err != nil {
			return ErrTopUpNotFound
		}
		if row.PaymentProvider != PaymentProviderAlipay || row.PaymentMethod != PaymentMethodAlipayPage || row.Currency != "CNY" ||
			!paid.Equal(decimal.NewFromFloat(row.Money)) {
			return ErrPaymentMethodMismatch
		}
		if row.Status == common.TopUpStatusSuccess {
			if row.AlipayTradeNo == nil || *row.AlipayTradeNo != tradeID {
				return ErrPaymentMethodMismatch
			}
			return nil
		}
		if row.Status != common.TopUpStatusPending || row.AlipayTradeNo != nil {
			return ErrTopUpStatusInvalid
		}
		quota, e := row.epayCredit()
		if e != nil {
			return e
		}
		row.CompleteTime = common.GetTimestamp()
		row.AlipayTradeNo = &tradeID
		row.Status = common.TopUpStatusSuccess
		if e := tx.Save(&row).Error; e != nil {
			return e
		}
		if e := creditTopUpQuota(tx, row.UserId, quota, nil); e != nil {
			return e
		}
		credited = quota
		return nil
	})
	if err != nil || credited == 0 {
		return err
	}
	syncCreditUserQuotaCache(row.UserId, credited, common.LogText("Alipay topup"))
	RecordTopupLog(row.UserId, common.NewMessage("Online top-up succeeded, amount added: {{quota}}, payment amount: {{amount}}",
		map[string]any{"quota": logger.FormatQuota(credited), "amount": fmt.Sprintf("¥%.2f", row.Money)}), callerIP, PaymentMethodAlipayPage, PaymentProviderAlipay)
	return nil
}
