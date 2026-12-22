// Phone authentication for 超信云. All primary credentials still enter the
// existing login policy, including passkey/TOTP challenges and session version checks.
package controller

import (
	"errors"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
)

type phoneRequest struct {
	Phone             string `json:"phone"`
	Intent            string `json:"intent"`
	Code              string `json:"code"`
	FlowToken         string `json:"flow_token"`
	CapToken          string `json:"cap_token"`
	Password          string `json:"password"`
	PasswordEncrypted string `json:"password_encrypted"`
	EncryptionKeyID   string `json:"encryption_key_id"`
	AffCode           string `json:"aff_code"`
	Agreed            bool   `json:"agreed"`
}

func phoneError(c *gin.Context, code, message string) {
	setAuthNoStore(c)
	// Only server-defined operation and reason identifiers go into the log.
	// The request payload may contain credentials and is never logged.
	common.SysLog(common.LogText("Phone authentication failed on %s (%s)", c.FullPath(), code))
	c.JSON(http.StatusOK, gin.H{"success": false, "code": code, "message": message})
}
func phoneFailure(c *gin.Context, err error) {
	switch {
	case errors.Is(err, model.ErrPhoneLimited):
		phoneError(c, "PHONE_LIMITED", "操作过于频繁，请稍后再试。")
	case errors.Is(err, service.ErrPhoneSMSUnavailable):
		phoneError(c, "PHONE_NOT_READY", "短信服务尚未配置，请联系管理员。")
	case errors.Is(err, service.ErrPhoneSMSRejected):
		phoneError(c, "PHONE_SEND_FAILED", "短信暂时无法发送，请稍后重试。")
	case errors.Is(err, model.ErrPhoneCode):
		phoneError(c, "PHONE_CODE", "验证码有误或已失效，请检查或重新获取。")
	case errors.Is(err, model.ErrLastLoginMethod):
		phoneError(c, "PHONE_LAST", "手机号是唯一登录凭据，请验证新手机号后更换。")
	case errors.Is(err, model.ErrExternalIdentityAlreadyClaimed), errors.Is(err, model.ErrPhoneIdentity):
		phoneError(c, "PHONE_IDENTITY", "操作未完成，请确认手机号已注册且账号可用。")
	case errors.Is(err, model.ErrInvalidCredentials):
		phoneError(c, "PHONE_PASSWORD", "手机号或密码错误，或账号不可用。")
	default:
		phoneError(c, "PHONE_UNAVAILABLE", "服务暂时不可用，请稍后重试。")
	}
}

func phoneForm(c *gin.Context, consent bool) (phoneRequest, bool) {
	var req phoneRequest
	if !constant.Setup || common.DecodeJson(c.Request.Body, &req) != nil || len(req.Phone) > 20 ||
		len(req.Code) > 6 || len(req.FlowToken) > sealedFlowLength || len(req.CapToken) > 43 || len(req.AffCode) > 32 {
		phoneError(c, "PHONE_INVALID", "请检查输入内容。")
		return req, false
	}
	req.Phone = model.NormalizePhone(req.Phone)
	if req.Phone == "" {
		phoneError(c, "PHONE_NUMBER", "请输入正确的中国大陆手机号。")
		return req, false
	}
	legal := system_setting.GetLegalSettings()
	if consent && !req.Agreed && (legal.PrivacyPolicy != "" || legal.UserAgreement != "") {
		phoneError(c, "PHONE_CONSENT", "请先阅读并同意相关协议。")
		return req, false
	}
	return req, true
}
func phoneRegistrationEnabled() bool {
	return common.RegisterEnabled && common.PasswordRegisterEnabled && !operation_setting.SelfUseModeEnabled
}
func PhoneSend(c *gin.Context) {
	req, ok := phoneForm(c, true)
	if !ok {
		return
	}
	if req.Intent != "login" && req.Intent != "register" {
		phoneError(c, "PHONE_INVALID", "请检查输入内容。")
		return
	}
	if req.Intent == "register" && !phoneRegistrationEnabled() {
		phoneError(c, "PHONE_REG_DISABLED", "当前站点暂停新用户注册。")
		return
	}
	if !requirePhoneCap(c, req.Intent, req.CapToken) {
		return
	}
	dispatchPhone(c, req.Phone, req.Intent, model.AuthSessionIdentity{})
}

func dispatchPhone(c *gin.Context, phone, intent string, id model.AuthSessionIdentity) {
	if !service.PhoneSMSConfigured() {
		phoneFailure(c, service.ErrPhoneSMSUnavailable)
		return
	}
	response := gin.H{"expires_in": 300, "retry_after": 60}
	if intent == model.PhonePasswordChangeIntent {
		requires, err := passwordSMSRequiresStepUp(id)
		if err != nil {
			writeSecurityOperationError(c, err)
			return
		}
		response["requires_security_proof"] = requires
		response["password_encryption_enabled"] = common.PasswordLoginEncryptionEnabled
	}
	token, code, err := model.NewPhoneChallenge(phone, intent, c.ClientIP(), id)
	if err != nil {
		if intent == model.PhonePasswordChangeIntent && errors.Is(err, model.ErrPhoneIdentity) {
			phoneError(c, "PHONE_MISMATCH", "请输入当前账号已绑定的手机号。")
			return
		}
		phoneFailure(c, err)
		return
	}
	if err = service.SendPhoneCode(c.Request.Context(), phone, code); err != nil {
		model.CancelPhoneChallenge(token)
		phoneFailure(c, err)
		return
	}
	if intent == "register" || intent == "login" {
		token = sealPhoneFlow(token, phone, intent)
	}
	response["flow_token"] = token
	setAuthNoStore(c)
	common.ApiSuccess(c, response)
}

func (req phoneRequest) password() (string, error) {
	if common.PasswordLoginEncryptionEnabled {
		if req.PasswordEncrypted == "" || req.EncryptionKeyID == "" || req.Password != "" {
			return "", model.ErrInvalidCredentials
		}
		value, err := common.DecryptPassword(req.PasswordEncrypted, req.EncryptionKeyID)
		if err != nil {
			return "", model.ErrInvalidCredentials
		}
		return value, nil
	}
	if req.Password == "" {
		return "", model.ErrInvalidCredentials
	}
	return req.Password, nil
}

func PhonePassword(c *gin.Context) {
	req, ok := phoneForm(c, true)
	if !ok {
		return
	}
	if !common.PasswordLoginEnabled {
		phoneError(c, "PHONE_PASSWORD_DISABLED", "密码登录已停用，请使用验证码登录。")
		return
	}
	if !requirePhoneCap(c, "password", req.CapToken) {
		return
	}
	password, err := req.password()
	if err != nil {
		phoneFailure(c, err)
		return
	}
	user, err := model.VerifyPhonePassword(req.Phone, password, c.ClientIP())
	if err != nil {
		phoneFailure(c, err)
		return
	}
	c.Set("login_method", "phone_password")
	setupLogin(user, nil, c)
}

func PhoneLogin(c *gin.Context) {
	req, ok := phoneForm(c, true)
	if !ok {
		return
	}
	flowToken, ok := openPhoneFlow(c, req, "login")
	if !ok {
		return
	}
	user, err := model.VerifyPhoneLogin(req.Phone, flowToken, req.Code)
	if err != nil {
		phoneFailure(c, err)
		return
	}
	c.Set("login_method", "sms")
	setupLogin(user, nil, c)
}

func PhoneRegister(c *gin.Context) {
	req, ok := phoneForm(c, true)
	if !ok {
		return
	}
	if !phoneRegistrationEnabled() {
		phoneError(c, "PHONE_REG_DISABLED", "当前站点暂停新用户注册。")
		return
	}
	flowToken, ok := openPhoneFlow(c, req, "register")
	if !ok {
		return
	}
	password, err := req.password()
	if err != nil || common.ValidateNewAccountPassword(password) != nil {
		phoneError(c, "PHONE_PASSWORD_LENGTH", "密码长度应为 8 至 128 个字符。")
		return
	}
	user, err := model.RegisterPhoneUser(req.Phone, flowToken, req.Code, password, req.AffCode)
	if err != nil {
		if errors.Is(err, model.ErrExternalIdentityAlreadyClaimed) {
			phoneError(c, "PHONE_USED", "手机号已注册，请直接登录。")
			return
		}
		phoneFailure(c, err)
		return
	}
	c.Set("login_method", "sms_register")
	setupLogin(user, nil, c)
}

func PhoneStatus(c *gin.Context) {
	id, ok := middleware.GetSessionAuthIdentity(c)
	if !ok {
		writeSecurityOperationError(c, service.ErrAuthTokenInvalid)
		return
	}
	bound, err := model.HasPhone(id.UserID)
	if err != nil {
		phoneFailure(c, err)
		return
	}
	common.ApiSuccess(c, gin.H{"bound": bound, "sms_enabled": service.PhoneSMSConfigured()})
}

func PhoneBindSend(c *gin.Context) {
	id, ok := middleware.GetSessionAuthIdentity(c)
	if !ok {
		writeSecurityOperationError(c, service.ErrAuthTokenInvalid)
		return
	}
	req, ok := phoneForm(c, false)
	if !ok {
		return
	}
	dispatchPhone(c, req.Phone, "bind", id)
}

func PhoneBinding(c *gin.Context) {
	id, ok := middleware.GetSessionAuthIdentity(c)
	if !ok {
		writeSecurityOperationError(c, service.ErrAuthTokenInvalid)
		return
	}
	removing := c.FullPath() == "/api/user/phone/unbind"
	var req phoneRequest
	action := "remove"
	if !removing {
		req, ok = phoneForm(c, false)
		if !ok {
			return
		}
		if len(req.FlowToken) != phoneFlowLength {
			phoneFailure(c, model.ErrPhoneCode)
			return
		}
		action = req.FlowToken
	}
	context, err := common.Marshal(service.AccountBindingContext{Provider: model.PhoneProvider, Code: action})
	if err != nil {
		phoneFailure(c, err)
		return
	}
	if middleware.RequireSecurityProof(c, service.VerificationOperation{Scope: service.VerificationScopeAccountBind, Context: context}) == nil {
		return
	}
	event := "user.binding_complete"
	if removing {
		event = "user.binding_remove"
		err = model.UnbindPhone(id)
	} else {
		err = model.BindPhone(id, req.Phone, req.FlowToken, req.Code)
	}
	recordUserSecurityAudit(c, id.UserID, event, map[string]any{"provider": "phone", "success": err == nil})
	if err != nil {
		if errors.Is(err, model.ErrExternalIdentityAlreadyClaimed) {
			phoneError(c, "PHONE_BOUND", "该号码无法绑定，请检查原有绑定。")
			return
		}
		phoneFailure(c, err)
		return
	}
	bundle, err := service.AdvanceCurrentSessionToUserVersion(id, "phone_binding_changed")
	if err != nil {
		writeSecurityOperationError(c, err)
		return
	}
	data := authRotationData(bundle)
	data["bound"] = !removing
	common.ApiSuccess(c, data)
}

func passwordSMSRequiresStepUp(id service.AuthIdentity) (bool, error) {
	policy, err := service.GetVerificationRequirements(id, service.VerificationScopePasswordChange)
	if err != nil {
		return false, err
	}
	// Only a password-only policy can be satisfied by a bound SMS challenge.
	return len(policy.Methods) != 1 || policy.Methods[0].Method != service.VerificationMethodPassword, nil
}

func PhonePasswordSend(c *gin.Context) {
	id, ok := middleware.GetSessionAuthIdentity(c)
	if !ok {
		writeSecurityOperationError(c, service.ErrAuthTokenInvalid)
		return
	}
	req, ok := phoneForm(c, false)
	if !ok {
		return
	}
	dispatchPhone(c, req.Phone, model.PhonePasswordChangeIntent, id)
}

func PhonePasswordChange(c *gin.Context) {
	id, ok := middleware.GetSessionAuthIdentity(c)
	if !ok {
		writeSecurityOperationError(c, service.ErrAuthTokenInvalid)
		return
	}
	succeeded, notificationFailed := false, false
	defer func() {
		recordUserSecurityAudit(c, id.UserID, "user.password_change", map[string]any{"success": succeeded, "notification_failed": notificationFailed, "verification_method": "sms"})
	}()
	req, ok := phoneForm(c, false)
	if !ok {
		return
	}
	if len(req.FlowToken) != phoneFlowLength || len(req.Code) != 6 {
		phoneFailure(c, model.ErrPhoneCode)
		return
	}
	password, err := req.password()
	if err != nil {
		phoneError(c, "PHONE_PASSWORD_INPUT", "请重新输入新密码。")
		return
	}
	if err := common.ValidateNewAccountPassword(password); err != nil {
		writeSecurityOperationError(c, err)
		return
	}
	requires, err := passwordSMSRequiresStepUp(id)
	if err != nil {
		writeSecurityOperationError(c, err)
		return
	}
	verified := false
	if requires {
		auth := middleware.RequireSecurityProof(c, service.VerificationOperation{Scope: service.VerificationScopePasswordChange})
		if auth == nil {
			return
		}
		verified = auth.Method == service.VerificationMethodTwoFA || auth.Method == service.VerificationMethodPasskey
		if !verified {
			writeSecurityOperationError(c, service.ErrProofMethod)
			return
		}
	}
	current, err := model.GetUserById(id.UserID, false)
	if err != nil {
		writeSecurityOperationError(c, err)
		return
	}
	if err := model.ChangePasswordByPhone(id, req.Phone, req.FlowToken, req.Code, password, verified); err != nil {
		if errors.Is(err, model.ErrPhoneCode) || errors.Is(err, model.ErrPhoneIdentity) {
			phoneFailure(c, err)
			return
		}
		writeSecurityOperationError(c, err)
		return
	}
	succeeded = true
	notificationFailed = finishPasswordChange(c, id, current)
}
