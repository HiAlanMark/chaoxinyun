package controller

import (
	"crypto/rand"
	"encoding/base32"
	"fmt"
	"math"
	"mime"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

func AlipayPageStatus(c *gin.Context) {
	gateway := service.AlipayGatewayStatus()
	if c.Request.Method == http.MethodPost {
		gateway = service.CheckAlipayGateway(c.Request.Context(), true)
	}
	common.ApiSuccess(c, gin.H{"gateway": gateway, "configured": service.AlipayPageConfigured(), "cny": operation_setting.IsCNYDisplay(), "confirmed": operation_setting.IsPaymentComplianceConfirmed(), "notify_url": service.AlipayNotifyURL()})
}

func startAlipayPage(c *gin.Context, id int, amount int64, credit int, money float64) {
	if !service.AlipayPageConfigured() || !operation_setting.IsCNYDisplay() || !operation_setting.IsPaymentComplianceConfirmed() || service.CheckAlipayGateway(c.Request.Context(), false) != service.AlipayReady {
		paymentError(c, common.NewMessage("Payment method does not exist"))
		return
	}
	if money < 0.01 || money > 100000000 || math.IsNaN(money) {
		paymentError(c, common.NewMessage("Invalid parameters"))
		return
	}
	var nonce [20]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		paymentError(c, common.NewMessage("Failed to create order"))
		return
	}
	tradeNo := "CXY" + base32.StdEncoding.EncodeToString(nonce[:])
	form, err := service.AlipayCheckoutForm(tradeNo, fmt.Sprintf("%.2f", money))
	if err != nil {
		paymentError(c, common.NewMessage("Failed to start payment"))
		return
	}
	row := model.TopUp{UserId: id, Amount: amount, Currency: "CNY", CreditedQuota: credit, Money: money, TradeNo: tradeNo,
		PaymentMethod: model.PaymentMethodAlipayPage, PaymentProvider: model.PaymentProviderAlipay, CreateTime: common.GetTimestamp(), Status: common.TopUpStatusPending}
	if err := row.Insert(); err != nil {
		paymentError(c, common.NewMessage("Failed to create order"))
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"message": "success", "url": service.AlipayGatewayURL, "data": form})
}

// AlipayReturn deliberately ignores browser parameters. Only a verified
// server notification can complete the payment.
func AlipayReturn(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	c.Header("Referrer-Policy", "no-referrer")
	c.Redirect(http.StatusSeeOther, "/wallet?show_history=true")
}

func AlipayNotify(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	fail := func() { c.String(http.StatusOK, "failure") }
	typ, _, err := mime.ParseMediaType(c.GetHeader("Content-Type"))
	if err != nil || typ != "application/x-www-form-urlencoded" || c.Request.Method != http.MethodPost || c.Request.URL.RawQuery != "" {
		fail()
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 65536)
	if err := c.Request.ParseForm(); err != nil {
		fail()
		return
	}
	receipt, err := service.VerifyAlipayNotification(c.Request.Context(), c.Request.PostForm)
	if err != nil {
		fail()
		return
	}
	// Even if new checkouts are paused, honor previously accepted orders.
	if receipt.Paid {
		if err := model.RechargeAlipay(receipt.Order, receipt.TradeID, receipt.Amount, c.ClientIP()); err != nil {
			common.SysError(common.LogText("Alipay receipt could not settle order %s", receipt.Order))
			fail()
			return
		}
	}
	c.String(http.StatusOK, "success")
}
