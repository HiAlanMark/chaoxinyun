// Aliyun SMS integration for 超信云. Credentials stay on the server.
package service

import (
	"context"
	"errors"
	"os"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	openapi "github.com/alibabacloud-go/darabonba-openapi/v2/utils"
	dysms "github.com/alibabacloud-go/dysmsapi-20170525/v6/client"
	"github.com/alibabacloud-go/tea/dara"
)

const (
	PhoneSignName = "超信云计算"
	PhoneTemplate = "SMS_334270878"
)

var (
	ErrPhoneSMSUnavailable = errors.New("sms unavailable")
	ErrPhoneSMSRejected    = errors.New("sms rejected")
)

type smsSettings struct{ key, secret, token string }

func readSMSSettings() smsSettings {
	s := smsSettings{
		key:    strings.TrimSpace(os.Getenv("CXY_SMS_ACCESS_KEY_ID")),
		secret: strings.TrimSpace(os.Getenv("CXY_SMS_ACCESS_KEY_SECRET")),
		token:  strings.TrimSpace(os.Getenv("CXY_SMS_SECURITY_TOKEN")),
	}
	return s
}
func (s smsSettings) configured() bool {
	return s.key != "" && s.secret != ""
}
func PhoneSMSConfigured() bool { return readSMSSettings().configured() }

func (s smsSettings) sendRequest(phone, code string) (*dysms.SendSmsRequest, error) {
	args := map[string]string{"code": code}
	params, err := common.Marshal(args)
	if err != nil {
		return nil, ErrPhoneSMSUnavailable
	}
	return &dysms.SendSmsRequest{PhoneNumbers: dara.String(phone), SignName: dara.String(PhoneSignName),
		TemplateCode: dara.String(PhoneTemplate), TemplateParam: dara.String(string(params))}, nil
}

type aliyunSMSClient interface {
	SendSmsWithContext(context.Context, *dysms.SendSmsRequest, *dara.RuntimeOptions) (*dysms.SendSmsResponse, error)
}

func sendAliyunCode(ctx context.Context, client aliyunSMSClient, request *dysms.SendSmsRequest) error {
	// Request URLs and SDK errors may contain a phone number and OTP. Never
	// return a raw exception, response body or request to clients or to logs.
	timeout, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	response, err := client.SendSmsWithContext(timeout, request, &dara.RuntimeOptions{
		Autoretry: dara.Bool(false), MaxAttempts: dara.Int(1), ConnectTimeout: dara.Int(3500), ReadTimeout: dara.Int(6000),
	})
	if err != nil || response == nil || response.Body == nil || dara.StringValue(response.Body.Code) != "OK" {
		return ErrPhoneSMSRejected
	}
	return nil
}

func SendPhoneCode(ctx context.Context, phone, code string) error {
	s := readSMSSettings()
	if !s.configured() {
		return ErrPhoneSMSUnavailable
	}
	config := &openapi.Config{
		AccessKeyId: dara.String(s.key), AccessKeySecret: dara.String(s.secret),
		Endpoint: dara.String("dysmsapi.aliyuncs.com"), RegionId: dara.String("cn-hangzhou"), Protocol: dara.String("https"),
	}
	if s.token != "" {
		config.SecurityToken = dara.String(s.token)
	}
	client, err := dysms.NewClient(config)
	if err != nil {
		return ErrPhoneSMSUnavailable
	}
	request, err := s.sendRequest(phone, code)
	if err != nil {
		return err
	}
	return sendAliyunCode(ctx, client, request)
}
