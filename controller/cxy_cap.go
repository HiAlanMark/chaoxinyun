package controller

import (
	"crypto/hmac"
	"errors"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/internal/capgate"
	"github.com/gin-gonic/gin"
)

var localPhoneCap = capgate.Local()

func phoneCap() capgate.Gate {
	if common.RedisEnabled {
		return capgate.Shared(common.RDB)
	}
	return localPhoneCap
}

// These two routes speak the Cap widget protocol, without the usual API envelope.
func PhoneCapChallenge(c *gin.Context) {
	setAuthNoStore(c)
	result, err := phoneCap().Challenge(c.Request.Context(), c.Param("purpose"))
	if err != nil {
		capProtocolError(c, err)
		return
	}
	c.JSON(http.StatusOK, result)
}

func PhoneCapRedeem(c *gin.Context) {
	setAuthNoStore(c)
	var answer capgate.Answer
	if common.DecodeJson(http.MaxBytesReader(c.Writer, c.Request.Body, 2048), &answer) != nil {
		capProtocolError(c, capgate.ErrInvalid)
		return
	}
	result, err := phoneCap().Redeem(c.Request.Context(), c.Param("purpose"), answer)
	if err != nil {
		capProtocolError(c, err)
		return
	}
	c.JSON(http.StatusOK, result)
}

func capProtocolError(c *gin.Context, err error) {
	status, reason := http.StatusBadRequest, "invalid_solution"
	if !errors.Is(err, capgate.ErrInvalid) {
		status, reason = http.StatusServiceUnavailable, "unavailable"
	}
	common.SysLog(common.LogText("Cap verification failed on %s (%s)", c.FullPath(), reason))
	c.JSON(status, gin.H{"success": false, "reason": reason})
}

func requirePhoneCap(c *gin.Context, purpose, token string) bool {
	err := phoneCap().Consume(c.Request.Context(), purpose, token)
	if err == nil {
		return true
	}
	if errors.Is(err, capgate.ErrInvalid) {
		phoneError(c, "PHONE_CAP", "请重新完成安全验证。如果页面未显示验证入口，请刷新页面。")
	} else {
		phoneError(c, "PHONE_CAP_UNAVAILABLE", "安全验证暂时不可用，请稍后重试。")
	}
	return false
}

const (
	phoneFlowLength  = 43
	sealedFlowLength = phoneFlowLength + 1 + 64
)

// A public SMS flow is sealed only after a successful Cap check and SMS send.
// This links the proof to the phone, operation and single-use OTP transaction,
// including across replicas. Old or authenticated binding flows cannot be used.
func sealPhoneFlow(token, phone, purpose string) string {
	return token + "." + common.GenerateHMAC("cxy:cap:sms:v2:"+purpose+":"+phone+":"+token)
}

func openPhoneFlow(c *gin.Context, req phoneRequest, purpose string) (string, bool) {
	if len(req.FlowToken) == sealedFlowLength {
		token := req.FlowToken[:phoneFlowLength]
		if hmac.Equal([]byte(req.FlowToken), []byte(sealPhoneFlow(token, req.Phone, purpose))) {
			return token, true
		}
	}
	phoneError(c, "PHONE_CAP_FLOW", "请完成安全验证后重新获取短信验证码。")
	return "", false
}
