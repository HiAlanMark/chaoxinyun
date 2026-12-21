package controller

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

type testPageTransport func(*http.Request) (*http.Response, error)

func (f testPageTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func testAlipayDigest(values url.Values) []byte {
	fields := []string{}
	for k, v := range values {
		if k != "sign" && len(v) > 0 && v[0] != "" {
			fields = append(fields, k+"="+v[0])
		}
	}
	sort.Strings(fields)
	sum := sha256.Sum256([]byte(strings.Join(fields, "&")))
	return sum[:]
}

func TestCxyAlipayPage(t *testing.T) {
	t.Setenv("TEST_SECURITY_DIALECT", "postgres")
	u, id := setupSecurityEnrollmentTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.TopUp{}))
	require.NoError(t, model.LOG_DB.AutoMigrate(&model.Log{}))
	dir := t.TempDir()
	t.Setenv("CREDENTIALS_DIRECTORY", dir)
	file := filepath.Join(dir, "cxy_alipay.json")
	app, e := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, e)
	platform, e := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, e)
	b64 := base64.StdEncoding.EncodeToString
	priv, e := x509.MarshalPKCS8PrivateKey(app)
	require.NoError(t, e)
	pub, e := x509.MarshalPKIXPublicKey(&app.PublicKey)
	require.NoError(t, e)
	platformPub, e := x509.MarshalPKIXPublicKey(&platform.PublicKey)
	require.NoError(t, e)
	const appID = "2021000000000001"
	const pid = "2088000000000001"
	cfg := map[string]any{"app_id": appID, "seller_id": pid, "enabled": true, "private_key": b64(priv), "app_public_key": b64(pub), "alipay_public_key": b64(platformPub), "aes_key": b64(make([]byte, 16)), "site_url": "https://pay.example.com"}
	configure := func() error {
		b, e := common.Marshal(cfg)
		require.NoError(t, e)
		require.NoError(t, os.WriteFile(file, b, 0600))
		return service.LoadAlipayPage()
	}
	t.Cleanup(func() { _ = os.Remove(file); _ = service.LoadAlipayPage() })
	for key, value := range map[string]string{"site_url": "http://wrong.example", "app_public_key": b64(platformPub), "seller_id": "000", "aes_key": "invalid", "alipay_public_key": b64(pub)} {
		old := cfg[key]
		cfg[key] = value
		require.Error(t, configure())
		require.False(t, service.AlipayPageConfigured())
		cfg[key] = old
	}
	require.NoError(t, configure())
	previous := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = previous })
	queryReply := `{"code":"40003","sub_code":"isv.not-online-app"}`
	calls := 0
	http.DefaultTransport = testPageTransport(func(req *http.Request) (*http.Response, error) {
		calls++
		require.Equal(t, "https://openapi.alipay.com/gateway.do", req.URL.Scheme+"://"+req.URL.Host+req.URL.Path)
		require.NoError(t, req.ParseForm())
		require.Equal(t, "alipay.trade.query", req.Form.Get("method"))
		require.Equal(t, "AES", req.Form.Get("encrypt_type"))
		sum := sha256.Sum256([]byte(queryReply))
		signature, err := rsa.SignPKCS1v15(rand.Reader, platform, crypto.SHA256, sum[:])
		require.NoError(t, err)
		body := `{"alipay_trade_query_response":` + queryReply + `,"sign":"` + b64(signature) + `"}`
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body)), Header: http.Header{}, Request: req}, nil
	})
	ps := operation_setting.GetPaymentSetting()
	old := *ps
	gs := operation_setting.GetGeneralSetting()
	curr, pr, rate, unit, minCharge := gs.QuotaDisplayType, operation_setting.Price, operation_setting.USDExchangeRate, common.QuotaPerUnit, operation_setting.MinTopUp
	t.Cleanup(func() {
		*ps = old
		gs.QuotaDisplayType, operation_setting.Price, operation_setting.USDExchangeRate, common.QuotaPerUnit, operation_setting.MinTopUp = curr, pr, rate, unit, minCharge
	})
	gs.QuotaDisplayType, operation_setting.Price, operation_setting.USDExchangeRate, common.QuotaPerUnit, operation_setting.MinTopUp = "CNY", 7.3, 7.3, 500000, 1
	ps.AmountDiscount = map[int]float64{100: 0.9}
	ps.ComplianceConfirmed = false
	info := func() string {
		return securityEnrollmentRequest("GET", "/api/user/topup/info", "", "", id, GetTopUpInfo).Body.String()
	}
	pay := func() string {
		return securityEnrollmentRequest("POST", "/api/user/pay", `{"payment_method":"alipay_page","amount":100}`, "", id, RequestEpay).Body.String()
	}
	require.NotContains(t, info(), "alipay_page")
	require.NotContains(t, pay(), "gateway.do")
	ps.ComplianceConfirmed = true
	ps.ComplianceTermsVersion = operation_setting.CurrentComplianceTermsVersion
	require.NotContains(t, info(), "alipay_page")
	require.NotContains(t, pay(), "gateway.do")
	require.Equal(t, "offline", service.AlipayGatewayStatus())
	require.Equal(t, 1, calls)
	queryReply = `{"code":"40004","sub_code":"ACQ.TRADE_NOT_EXIST"}`
	require.Equal(t, "ready", service.CheckAlipayGateway(t.Context(), true))
	require.Contains(t, info(), "alipay_page")
	require.Equal(t, 2, calls)
	var rsp struct {
		URL  string            `json:"url"`
		Data map[string]string `json:"data"`
	}
	start := func() *model.TopUp {
		result := pay()
		require.NotContains(t, result, b64(priv))
		require.NotContains(t, result, cfg["aes_key"])
		require.Contains(t, result, "gateway.do", result)
		require.NoError(t, common.Unmarshal([]byte(result), &rsp))
		require.Equal(t, "https://openapi.alipay.com/gateway.do", rsp.URL, result)
		p := url.Values{}
		for k, v := range rsp.Data {
			p.Set(k, v)
		}
		require.Equal(t, "alipay.trade.page.pay", p.Get("method"))
		require.Equal(t, "RSA2", p.Get("sign_type"))
		require.Equal(t, "utf-8", p.Get("charset"))
		require.Equal(t, "https://pay.example.com/api/user/alipay/return", p.Get("return_url"))
		require.Equal(t, "https://pay.example.com/api/user/alipay/notify", p.Get("notify_url"))
		// The direct browser checkout sends these common fields in the query
		// and only the signed biz_content string in the UTF-8 form body.
		require.Len(t, p, 11)
		for _, key := range []string{"app_id", "method", "format", "charset", "sign_type", "sign", "timestamp", "version", "notify_url", "return_url", "biz_content"} {
			require.NotEmpty(t, p.Get(key), key)
		}
		sig, e := base64.StdEncoding.DecodeString(p.Get("sign"))
		require.NoError(t, e)
		require.NoError(t, rsa.VerifyPKCS1v15(&app.PublicKey, crypto.SHA256, testAlipayDigest(p), sig))
		var item map[string]any
		require.NoError(t, common.Unmarshal([]byte(p.Get("biz_content")), &item))
		require.Equal(t, "超信云账户充值", item["subject"])
		require.Equal(t, pid, item["seller_id"])
		require.Equal(t, "90.00", item["total_amount"])
		require.Equal(t, "FAST_INSTANT_TRADE_PAY", item["product_code"])
		order := model.GetTopUpByTradeNo(item["out_trade_no"].(string))
		require.NotNil(t, order)
		require.Equal(t, common.TopUpStatusPending, order.Status)
		require.Equal(t, "CNY", order.Currency)
		require.Positive(t, order.CreditedQuota)
		return order
	}
	order := start()
	require.Error(t, model.ManualCompleteTopUp(order.TradeNo, "127.0.0.1"))
	original, e := model.GetUserQuota(u.Id, true)
	require.NoError(t, e)
	values := url.Values{"app_id": {appID}, "seller_id": {pid}, "out_trade_no": {order.TradeNo}, "trade_no": {"20260000000000000000001234"}, "trade_status": {"TRADE_SUCCESS"}, "total_amount": {"90.00"}, "notify_type": {"trade_status_sync"}}
	sign := func() string {
		sig, e := rsa.SignPKCS1v15(rand.Reader, platform, crypto.SHA256, testAlipayDigest(values))
		require.NoError(t, e)
		return values.Encode() + "&sign_type=RSA2&sign=" + url.QueryEscape(b64(sig))
	}
	notify := func(data string) string {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest("POST", "/api/user/alipay/notify", strings.NewReader(data))
		c.Request.Header.Set("Content-Type", "application/x-www-form-urlencoded; charset=utf-8")
		AlipayNotify(c)
		return w.Body.String()
	}
	raw := sign()
	for _, bad := range []string{raw + "&total_amount=90", strings.Replace(raw, "RSA2", "RSA", 1), strings.Replace(raw, "90.00", "91.00", 1), "", values.Encode()} {
		require.Equal(t, "failure", notify(bad))
	}
	for k, x := range map[string]string{"seller_id": "2088000000000002", "app_id": "2021000000000002", "total_amount": "89.00", "out_trade_no": "OTHER", "currency": "USD", "trade_no": ""} {
		old := values[k]
		values.Set(k, x)
		require.Equal(t, "failure", notify(sign()))
		if len(old) == 0 {
			values.Del(k)
		} else {
			values[k] = old
		}
	}
	values.Del("currency")
	values.Set("trade_status", "WAIT_BUYER_PAY")
	notify(sign())
	w := securityEnrollmentRequest(http.MethodGet, "/api/user/alipay/return?"+raw, "", "", id, AlipayReturn)
	require.Equal(t, 303, w.Code)
	require.Equal(t, "/wallet?show_history=true", w.Header().Get("Location"))
	get := func() int { x, e := model.GetUserQuota(u.Id, true); require.NoError(t, e); return x }
	require.Equal(t, original, get())
	// Payment retries must still settle an existing order after sales have stopped.
	ps.ComplianceConfirmed = false
	operation_setting.USDExchangeRate = 8.2
	results := make([]string, 8)
	var wg sync.WaitGroup
	for i := range results {
		wg.Add(1)
		go func() { defer wg.Done(); results[i] = notify(raw) }()
	}
	wg.Wait()
	for _, s := range results {
		require.Equal(t, "success", s)
	}
	require.Equal(t, original+order.CreditedQuota, get())
	require.Equal(t, common.TopUpStatusSuccess, model.GetTopUpByTradeNo(order.TradeNo).Status)
	values.Set("trade_status", "TRADE_FINISHED")
	require.Equal(t, "success", notify(sign()))
	values.Set("trade_no", "20260000000000000000001299")
	require.Equal(t, "failure", notify(sign()))
	values.Set("trade_no", "20260000000000000000001234")
	ps.ComplianceConfirmed = true
	operation_setting.USDExchangeRate = 7.3
	next := start()
	values.Set("out_trade_no", next.TradeNo)
	require.Equal(t, "failure", notify(sign()))
	require.Equal(t, original+order.CreditedQuota, get())
	values.Set("trade_no", "20260000000000000000001299")
	require.Equal(t, "success", notify(sign()))
	require.Equal(t, original+order.CreditedQuota+next.CreditedQuota, get())
}
