package service

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base32"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/smartwalle/alipay/v3"
)

type alipayPageSettings struct {
	Enabled         bool   `json:"enabled"`
	AppID           string `json:"app_id"`
	SellerID        string `json:"seller_id"`
	AppPublicKey    string `json:"app_public_key"`
	AlipayPublicKey string `json:"alipay_public_key"`
	PrivateKey      string `json:"private_key"`
	AESKey          string `json:"aes_key"`
	SiteURL         string `json:"site_url"`
}
type gatewayResult struct {
	result string
	until  time.Time
}
type pageGateway struct {
	cacheKey                string
	check                   sync.Mutex
	status                  atomic.Pointer[gatewayResult]
	client                  *alipay.Client
	appID, sellerID, origin string
}

const AlipayGatewayURL = "https://openapi.alipay.com/gateway.do"
const AlipayNotifyPath = "/api/user/alipay/notify"
const AlipayReturnPath = "/api/user/alipay/return"

var (
	alipayGateway     atomic.Pointer[pageGateway]
	errAlipayConfig   = errors.New("invalid Alipay page credentials")
	errAlipayResponse = errors.New("invalid Alipay response")
	merchantID        = regexp.MustCompile(`^[0-9]{16}$`)
	pageOrderID       = regexp.MustCompile(`^CXY[A-Z2-7]{32}$`)
	pageTradeID       = regexp.MustCompile(`^[0-9]{10,64}$`)
	pageAmount        = regexp.MustCompile(`^(0|[1-9][0-9]{0,8})(\.[0-9]{1,2})?$`)
)

func decodeMerchantPublicKey(encoded string) *rsa.PublicKey {
	der, e := base64.StdEncoding.DecodeString(encoded)
	if e != nil {
		return nil
	}
	k, e := x509.ParsePKIXPublicKey(der)
	if e != nil {
		return nil
	}
	pub, ok := k.(*rsa.PublicKey)
	if !ok || pub.N.BitLen() != 2048 {
		return nil
	}
	return pub
}

// LoadAlipayPage reads a systemd credential at startup. Missing credentials
// disable this payment method and never fall back to options or Epay keys.
func LoadAlipayPage() error {
	alipayGateway.Store(nil)
	dir := os.Getenv("CREDENTIALS_DIRECTORY")
	if dir == "" {
		return nil
	}
	if !filepath.IsAbs(dir) {
		return errAlipayConfig
	}
	b, e := os.ReadFile(filepath.Join(dir, "cxy_alipay.json"))
	if os.IsNotExist(e) {
		return nil
	}
	var cfg alipayPageSettings
	if e != nil || len(b) > 65536 || common.Unmarshal(b, &cfg) != nil {
		return errAlipayConfig
	}
	if !cfg.Enabled {
		return nil
	}
	origin, e := url.Parse(cfg.SiteURL)
	if e != nil || origin.Scheme != "https" || origin.Hostname() == "" || origin.User != nil ||
		strings.TrimSuffix(cfg.SiteURL, "/") != "https://"+origin.Host || !merchantID.MatchString(cfg.AppID) ||
		!merchantID.MatchString(cfg.SellerID) || !strings.HasPrefix(cfg.SellerID, "2088") {
		return errAlipayConfig
	}
	app := decodeMerchantPublicKey(cfg.AppPublicKey)
	platform := decodeMerchantPublicKey(cfg.AlipayPublicKey)
	if app == nil || platform == nil || app.Equal(platform) {
		return errAlipayConfig
	}
	der, e := base64.StdEncoding.DecodeString(cfg.PrivateKey)
	if e != nil {
		return errAlipayConfig
	}
	p, e := x509.ParsePKCS8PrivateKey(der)
	priv, ok := p.(*rsa.PrivateKey)
	if e != nil || !ok || !app.Equal(&priv.PublicKey) {
		return errAlipayConfig
	}
	aesKey, e := base64.StdEncoding.DecodeString(cfg.AESKey)
	if e != nil || len(aesKey) != 16 {
		return errAlipayConfig
	}
	cli, e := alipay.New(cfg.AppID, cfg.PrivateKey, true, alipay.WithHTTPClient(&http.Client{Timeout: 6 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}), alipay.WithTimeLocation(time.FixedZone("CST", 8*60*60)))
	if e != nil || cli.LoadAliPayPublicKey(cfg.AlipayPublicKey) != nil || cli.SetEncryptKey(cfg.AESKey) != nil {
		return errAlipayConfig
	}
	fingerprint := sha256.Sum256(b)
	alipayGateway.Store(&pageGateway{cacheKey: fmt.Sprintf("cxy:alipay:gateway:v1:%x", fingerprint[:16]), client: cli, appID: cfg.AppID, sellerID: cfg.SellerID, origin: "https://" + origin.Host})
	return nil
}
func AlipayPageConfigured() bool { return alipayGateway.Load() != nil }
func AlipayNotifyURL() string {
	if gateway := alipayGateway.Load(); gateway != nil {
		return gateway.origin + AlipayNotifyPath
	}
	return ""
}

// Page submissions use the standard signed HTML form. The configured AES
// key is for encrypted server-to-server requests, not the browser form.
type alipayWebsiteForm struct{ alipay.TradePagePay }

func (alipayWebsiteForm) NeedEncrypt() bool { return false }
func AlipayCheckoutForm(order, amount string) (map[string]string, error) {
	g := alipayGateway.Load()
	if g == nil || !pageOrderID.MatchString(order) || !pageAmount.MatchString(amount) {
		return nil, errAlipayConfig
	}
	target, e := g.client.BuildURL(alipayWebsiteForm{alipay.TradePagePay{Trade: alipay.Trade{
		Subject: "超信云账户充值", OutTradeNo: order, TotalAmount: amount,
		ProductCode: "FAST_INSTANT_TRADE_PAY", SellerId: g.sellerID, TimeoutExpress: "30m",
		ReturnURL: g.origin + AlipayReturnPath, NotifyURL: g.origin + AlipayNotifyPath,
	}}})
	if e != nil || target == nil || target.Scheme+"://"+target.Host+target.Path != AlipayGatewayURL {
		return nil, errAlipayConfig
	}
	form := map[string]string{}
	for k, v := range target.Query() {
		form[k] = v[0]
	}
	if form["method"] != "alipay.trade.page.pay" || form["sign_type"] != "RSA2" || form["sign"] == "" {
		return nil, errAlipayConfig
	}
	return form, nil
}

type AlipayReceipt struct {
	Order, TradeID, Amount string
	Paid                   bool
}

func VerifyAlipayNotification(ctx context.Context, fields url.Values) (AlipayReceipt, error) {
	g := alipayGateway.Load()
	if g == nil || fields.Get("sign_type") != "RSA2" || fields.Get("sign") == "" || fields.Has("alipay_cert_sn") {
		return AlipayReceipt{}, errAlipayResponse
	}
	for k, v := range fields {
		if len(v) != 1 || k == "" || strings.ContainsAny(k, "=&\r\n") {
			return AlipayReceipt{}, errAlipayResponse
		}
	}
	n, err := g.client.DecodeNotification(ctx, fields)
	if err != nil || n == nil || n.AppId != g.appID || n.SellerId != g.sellerID || n.NotifyType != "trade_status_sync" ||
		!pageOrderID.MatchString(n.OutTradeNo) || !pageTradeID.MatchString(n.TradeNo) || !pageAmount.MatchString(n.TotalAmount) ||
		(fields.Has("currency") && fields.Get("currency") != "CNY") {
		return AlipayReceipt{}, errAlipayResponse
	}
	switch n.TradeStatus {
	case alipay.TradeStatusSuccess, alipay.TradeStatusFinished:
		return AlipayReceipt{Order: n.OutTradeNo, TradeID: n.TradeNo, Amount: n.TotalAmount, Paid: true}, nil
	case alipay.TradeStatusClosed, alipay.TradeStatusWaitBuyerPay:
		return AlipayReceipt{}, nil
	}
	return AlipayReceipt{}, errAlipayResponse
}

const (
	AlipayReady       = "ready"
	alipayUnknown     = "unchecked"
	alipayOffline     = "offline"
	alipayUnavailable = "unavailable"
)

// Only a signed response for an intentionally nonexistent merchant reference
// can mark the gateway ready. This does not create a trade or move funds.
func (g *pageGateway) probe(ctx context.Context) string {
	var nonce [18]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return alipayUnavailable
	}
	ref := "CXYCHECK" + base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(nonce[:])
	result, err := g.client.TradeQuery(ctx, alipay.TradeQuery{OutTradeNo: ref})
	if err != nil || result == nil {
		return alipayUnavailable
	}
	switch {
	case result.Code == "40004" && result.SubCode == "ACQ.TRADE_NOT_EXIST":
		return AlipayReady
	case result.SubCode == "isv.not-online-app":
		return alipayOffline
	default:
		return alipayUnavailable
	}
}
func (g *pageGateway) cached() string {
	if common.RedisEnabled && common.RDB != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 400*time.Millisecond)
		defer cancel()
		if v, e := common.RDB.Get(ctx, g.cacheKey).Result(); e == nil && (v == AlipayReady || v == alipayOffline || v == alipayUnavailable) {
			return v
		}
	}
	if p := g.status.Load(); p != nil && time.Now().Before(p.until) {
		return p.result
	}
	return alipayUnknown
}
func AlipayGatewayStatus() string {
	if g := alipayGateway.Load(); g != nil {
		return g.cached()
	}
	return alipayUnknown
}

// Cache shared across replicas. An operator can explicitly re-check after
// Alipay approves the app without re-entering credentials or restarting.
func CheckAlipayGateway(ctx context.Context, force bool) string {
	g := alipayGateway.Load()
	if g == nil {
		return alipayUnknown
	}
	if !force {
		if state := g.cached(); state != alipayUnknown {
			return state
		}
	}
	g.check.Lock()
	defer g.check.Unlock()
	if !force {
		if state := g.cached(); state != alipayUnknown {
			return state
		}
	}
	state := g.probe(ctx)
	if ctx.Err() != nil {
		return alipayUnavailable
	}
	ttl := 2 * time.Minute
	if state == AlipayReady {
		ttl = 12 * time.Hour
	}
	if state == alipayOffline {
		ttl = 30 * time.Minute
	}
	g.status.Store(&gatewayResult{result: state, until: time.Now().Add(ttl)})
	if common.RedisEnabled && common.RDB != nil {
		rctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
		defer cancel()
		if common.RDB.Set(rctx, g.cacheKey, state, ttl).Err() != nil {
			common.SysError(common.LogText("Failed to cache Alipay gateway status"))
		}
	}
	return state
}
