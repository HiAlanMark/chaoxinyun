package router

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/authz"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/config"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
)

func TestPublicMediaFormatHTML(t *testing.T) {
	index, err := os.ReadFile("../web/index.html")
	require.NoError(t, err)
	for _, id := range []string{"doubao-seedance-2-5-flash-261115", "happywan-prime", "qwen-image-3.0"} {
		site := publicSite{Name: "超信云", Origin: "https://cloud.example", Enabled: true, Pricing: true, Models: []string{id}, Catalog: map[string]modelListing{id: {}}}
		for _, path := range []string{"/market", "/pricing", "/pricing/" + id} {
			page, found := site.page(path)
			require.True(t, found)
			html, ok := page.render(index)
			require.True(t, ok)
			s := string(html)
			switch id {
			case "happywan-prime":
				require.Contains(t, s, "480P、720P、1080P、4K")
				require.Contains(t, s, "2–45 秒")
			case "qwen-image-3.0":
				require.Contains(t, s, "1K、2K、4K")
			default:
				require.Contains(t, s, "480P、720P")
				require.NotContains(t, s, "1080P")
				require.Contains(t, s, "4–30 秒")
			}
		}
	}
}

func TestPublicRoutePolicy(t *testing.T) {
	index, err := os.ReadFile("../web/index.html")
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/services", "/services/models", "/services/quickstart/", "/chat/chat", "/chat2link", "/chat%2Ftest", "/rankings", "/forgot-password", "/user/reset", "/oauth", "/oauth/github", "/register", "/guide/not-a-chapter", "/dashboard/not-a-section", "/usage-logs/removed", "/system-settings/site/unavailable", "/keys//", "/bad-address", "/pricing/:model", "/404"} {
		r := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(r)
		c.Request = httptest.NewRequest("GET", path, nil)
		servePrivateDocument(c, index)
		s := r.Body.String()
		if r.Code != 404 || !strings.Contains(s, "<h1>页面不存在</h1>") || !strings.Contains(s, "cx-failure") || r.Header().Get("X-Robots-Tag") != "noindex, nofollow" || strings.Contains(s, "GitHub") || strings.Contains(s, "id=\"root\"") {
			t.Errorf("unexpected response for %s (%d)", path, r.Code)
		}
	}
	for path, want := range map[string]string{"/wallet": "财务中心", "/wallet?view=invite": "邀请返利", "/wallet?show_history=true": "充值记录", "/profile?view=preferences": "通知偏好", "/keys": "API Keys", "/sign-in": "手机号登录", "/dashboard/models": "Token 用量", "/system-settings/site/system-info": "网站信息"} {
		r := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(r)
		c.Request = httptest.NewRequest("GET", path, nil)
		servePrivateDocument(c, index)
		s := r.Body.String()
		if r.Code != 200 || !strings.Contains(s, "<title>"+want) || !strings.Contains(s, "noindex") || strings.Contains(s, "rel=\"canonical\"") || strings.Contains(s, "data-cxy-public") || !strings.Contains(s, "id=\"root\"") {
			t.Errorf("incorrect metadata for %s (%d)", path, r.Code)
		}
	}
}

func TestPublicModelRatesAndDetails(t *testing.T) {
	m := model.Pricing{ModelRatio: 0.5, CompletionRatio: 2, EnableGroup: []string{"vip", "default"}}
	ratios := map[string]float64{"default": 1, "vip": 0.5, "private": 0.1}
	if price := publicPrice(m, ratios, 7.3); price != "输入 ¥7.3，输出 ¥14.6 / 百万 Token" {
		t.Fatalf("%q", price)
	}
	m.QuotaType = 1
	m.ModelPrice = 0.2
	if price := publicPrice(m, ratios, 7.3); price != "¥1.46 / 次" {
		t.Fatal(price)
	}
	m.EnableGroup = []string{"vip"}
	require.NotContains(t, publicPrice(m, ratios, 7.3), "¥")
	m.EnableGroup = []string{"all"}
	require.Equal(t, "¥1.46 / 次", publicPrice(m, ratios, 7.3))
	require.Empty(t, publicPrice(m, nil, 7.3))
	require.Equal(t, "¥0 / 次", publicPrice(m, map[string]float64{"default": 0}, 7.3))
	m.BillingMode = "tiered_expr"
	if price := publicPrice(m, ratios, 7.3); strings.Contains(price, "¥") {
		t.Fatal("misleading flat price")
	}
	site := publicSite{Name: "超信云", Origin: "https://cloud.example", Enabled: true, Pricing: true, Models: []string{"test"}, Catalog: map[string]modelListing{"test": {Vendor: "厂商", Price: "¥1.46 / 次", Summary: "<script>window.exposed=1</script>", Endpoints: "openai"}}}
	index, _ := os.ReadFile("../web/index.html")
	for _, path := range []string{"/pricing", "/pricing/test"} {
		page, _ := site.page(path)
		html, ok := page.render(index)
		require.NotContains(t, string(html), "最低倍率")
		if !ok || !strings.Contains(string(html), "¥1.46 / 次") || !strings.Contains(string(html), "厂商") || strings.Contains(string(html), "<script>window.exposed") {
			t.Fatalf("price/escaping error %s", path)
		}
	}
}

func TestPublicModelChannelRate(t *testing.T) {
	base := model.Pricing{EnableGroup: []string{"default"}, QuotaType: 1, ModelPrice: 1}
	offer := model.ChannelOffer{ChannelQuote: model.ChannelQuote{ChannelID: 1, Configured: true, Ratio: .42}, Price: base}
	base.Channels = []model.ChannelOffer{offer}
	if got := publicPrice(base, map[string]float64{"default": .8}, 10); got != "¥4.2 / 次" {
		t.Fatal(got)
	}
	offer.ChannelID = 2
	base.Channels = append(base.Channels, offer)
	if got := publicPrice(base, map[string]float64{"default": .8}, 10); got != "选择通道查看实付价" {
		t.Fatal(got)
	}
}

type mockUpstreamRoundTripper struct {
	handlers map[string]http.HandlerFunc
}

func (rt *mockUpstreamRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	handler, ok := rt.handlers[req.URL.Host]
	if !ok {
		return nil, fmt.Errorf("unexpected upstream host %q", req.URL.Host)
	}
	rec := httptest.NewRecorder()
	handler(rec, req)
	res := rec.Result()
	res.Request = req
	return res, nil
}

func TestEndToEndGatewayUserGroupPassageAndBillingClosedLoop(t *testing.T) {
	require.NoError(t, i18n.Init())
	gin.SetMode(gin.TestMode)

	// Snapshot and restore all global state cleanly.
	prevDB, prevLogDB := model.DB, model.LOG_DB
	prevMainType, prevLogType := common.MainDatabaseType(), common.LogDatabaseType()
	prevRedis, prevMemCache := common.RedisEnabled, common.MemoryCacheEnabled
	prevMaster, prevSetup := common.IsMasterNode, constant.Setup
	prevLogConsume, prevRetryTimes := common.LogConsumeEnabled, common.RetryTimes
	prevQuotaPerUnit := common.QuotaPerUnit
	prevExchangeRate := operation_setting.USDExchangeRate
	prevSelfUse := operation_setting.SelfUseModeEnabled
	prevSessionSecret := common.SessionSecret
	prevUsableGroups := setting.UserUsableGroups2JSONString()
	prevRestrictedGroups := setting.RestrictedGroups2JSONString()
	prevGroupRatios := ratio_setting.GroupRatio2JSONString()
	prevModelRatios := ratio_setting.ModelRatio2JSONString()
	prevCompRatios := ratio_setting.CompletionRatio2JSONString()
	prevModelPrices := ratio_setting.ModelPrice2JSONString()
	savedBillingCfg := map[string]string{}
	_ = config.GlobalConfig.SaveToDB(func(key, value string) error {
		if strings.HasPrefix(key, "billing_setting.") {
			savedBillingCfg[key] = value
		}
		return nil
	})

	common.OptionMapRWMutex.RLock()
	prevOptionMap := make(map[string]string, len(common.OptionMap))
	for k, v := range common.OptionMap {
		prevOptionMap[k] = v
	}
	common.OptionMapRWMutex.RUnlock()

	if service.GetHttpClient() == nil {
		service.InitHttpClient()
	}
	httpClient := service.GetHttpClient()
	prevTransport := httpClient.Transport

	dbPath := t.TempDir() + "/e2e_gateway.db?_pragma=busy_timeout(30000)&_pragma=journal_mode(WAL)&_txlock=immediate"
	db, err := gorm.Open(sqlite.Open(dbPath), &gorm.Config{
		Logger: gormlogger.Default.LogMode(gormlogger.Silent),
	})
	require.NoError(t, err)

	t.Cleanup(func() {
		httpClient.Transport = prevTransport
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(prevUsableGroups))
		require.NoError(t, setting.UpdateRestrictedGroupsByJSONString(prevRestrictedGroups))
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(prevGroupRatios))
		require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(prevModelRatios))
		require.NoError(t, ratio_setting.UpdateCompletionRatioByJSONString(prevCompRatios))
		require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(prevModelPrices))
		_ = config.GlobalConfig.LoadFromDB(savedBillingCfg)
		common.OptionMapRWMutex.Lock()
		common.OptionMap = prevOptionMap
		common.OptionMapRWMutex.Unlock()
		model.InvalidatePricingCache()
		common.QuotaPerUnit = prevQuotaPerUnit
		operation_setting.USDExchangeRate = prevExchangeRate
		operation_setting.SelfUseModeEnabled = prevSelfUse
		common.RedisEnabled, common.MemoryCacheEnabled = prevRedis, prevMemCache
		common.IsMasterNode, constant.Setup = prevMaster, prevSetup
		common.LogConsumeEnabled, common.RetryTimes = prevLogConsume, prevRetryTimes
		common.SessionSecret = prevSessionSecret
		common.SetDatabaseTypes(prevMainType, prevLogType)
		model.DB, model.LOG_DB = prevDB, prevLogDB
		if sqlDB, dbErr := db.DB(); dbErr == nil {
			_ = sqlDB.Close()
		}
	})

	require.NoError(t, db.AutoMigrate(
		&model.User{},
		&model.UserSession{},
		&model.UserAccessToken{},
		&model.Token{},
		&model.Channel{},
		&model.Ability{},
		&model.Model{},
		&model.Vendor{},
		&model.Option{},
		&model.Log{},
		&model.QuotaData{},
		&model.AuditLog{},
		&model.Setup{},
		&model.UserSubscription{},
		&model.SubscriptionPlan{},
		&model.SystemTask{},
		&model.AuthzRole{},
		&model.CasbinRule{},
	))

	model.DB, model.LOG_DB = db, db
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	t.Setenv("LOG_SQL_DSN", "")
	require.NoError(t, model.InitLogDB())
	common.RedisEnabled = false
	common.MemoryCacheEnabled = true
	common.IsMasterNode = true
	constant.Setup = true
	common.LogConsumeEnabled = true
	common.RetryTimes = 3
	common.QuotaPerUnit = 500000
	operation_setting.USDExchangeRate = 7.3
	operation_setting.SelfUseModeEnabled = false
	common.SessionSecret = "e2e-gateway-closed-loop-secret"
	require.NoError(t, authz.Init(db))
	require.NoError(t, model.EnsureLegacyAccessTokenRetireAt(time.Now().Unix()))

	// 1. Configure official canonical model prices (100% vendor original base prices)
	// and user groups:
	// - "default": global discount 0.85 (when a legacy channel has no passage pricing rule)
	// - "vip_dedicated": dedicated user group with global discount 0.65
	// - "corp_custom": dedicated user group WITHOUT global discount (1.0 -> inherits default when unconfigured!)
	// - "secret_vip": restricted whitelist-only customer group (RestrictedGroups = ["secret_vip"])
	common.OptionMapRWMutex.Lock()
	common.OptionMap = map[string]string{
		"HeaderNavModules": "",
	}
	common.OptionMapRWMutex.Unlock()

	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"默认用户组"}`))
	require.NoError(t, setting.UpdateRestrictedGroupsByJSONString(`["secret_vip"]`))
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":0.85,"vip_dedicated":0.65,"corp_custom":1,"secret_vip":1}`))
	// gpt-4o: ModelRatio=2.0, CompletionRatio=2.0 -> 1000 prompt + 500 completion = (1000 + 1000)*2.0 = 4000 base quota.
	// claude-sonnet-4-6: ModelRatio=3.0, CompletionRatio=5.0 -> 1000 prompt + 200 completion = (1000 + 1000)*3.0 = 6000 base quota.
	// qwen-plus: Fixed per-request ModelPrice=0.10 -> 0.10 * 500000 = 50000 base quota.
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(`{"gpt-4o":2.0,"claude-sonnet-4-6":3.0}`))
	require.NoError(t, ratio_setting.UpdateCompletionRatioByJSONString(`{"gpt-4o":2.0,"claude-sonnet-4-6":5.0}`))
	require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(`{"qwen-plus":0.10}`))

	// Create Vendor & Canonical Model Meta so SSR & /api/pricing include official descriptions.
	vendorOpenAI := &model.Vendor{Name: "OpenAI", Status: 1}
	require.NoError(t, db.Create(vendorOpenAI).Error)
	require.NoError(t, db.Create(&model.Model{
		ModelName:   "gpt-4o",
		Description: "旗舰多模态对话模型",
		VendorID:    vendorOpenAI.Id,
		Status:      1,
		NameRule:    model.NameRuleExact,
	}).Error)
	require.NoError(t, db.Create(&model.Model{
		ModelName:   "claude-sonnet-4-6",
		Description: "代码与推理主力模型",
		Status:      1,
		NameRule:    model.NameRuleExact,
	}).Error)
	require.NoError(t, db.Create(&model.Model{
		ModelName:   "qwen-plus",
		Description: "按次计费通用模型",
		Status:      1,
		NameRule:    model.NameRuleExact,
	}).Error)
	require.NoError(t, db.Create(&model.Model{
		ModelName:   "wan3-tiered",
		Description: "阶梯表达式计费模型",
		Status:      1,
		NameRule:    model.NameRuleExact,
	}).Error)
	require.NoError(t, config.GlobalConfig.LoadFromDB(map[string]string{
		"billing_setting.billing_mode": `{"wan3-tiered":"tiered_expr"}`,
		"billing_setting.billing_expr": `{"wan3-tiered":"v1:tier(\"base\", p * 4 + c * 8)"}`,
	}))

	// 2. Create 3 real upstream channels:
	// - chA & chB are aggregated into Passage #1 ("精品通道", channel_ids: [chA.Id, chB.Id]).
	// - chC is a standalone legacy channel ONLY bound to "default" group (chC.Group = "default"),
	//   proving dedicated user groups ("corp_custom", "vip_dedicated") automatically fall back
	//   to "default" routing and billing method when unconfigured!
	baseURLA := "https://upstream-a.local"
	baseURLB := "https://upstream-b.local"
	baseURLC := "https://upstream-c.local"
	prioHigh := int64(10)
	prioBackup := int64(5)
	weightOne := uint(1)

	chA := &model.Channel{
		Name:     "上游供应商A-主线路",
		Type:     constant.ChannelTypeOpenAI,
		Key:      "upstream-secret-a",
		Status:   common.ChannelStatusEnabled,
		BaseURL:  &baseURLA,
		Models:   "gpt-4o,claude-sonnet-4-6",
		Group:    "default,vip_dedicated,corp_custom,secret_vip",
		Priority: &prioHigh,
		Weight:   &weightOne,
	}
	require.NoError(t, db.Create(chA).Error)
	require.NoError(t, chA.AddAbilities(db))

	chB := &model.Channel{
		Name:     "上游供应商B-容灾备线",
		Type:     constant.ChannelTypeOpenAI,
		Key:      "upstream-secret-b",
		Status:   common.ChannelStatusEnabled,
		BaseURL:  &baseURLB,
		Models:   "gpt-4o,claude-sonnet-4-6",
		Group:    "default,vip_dedicated,corp_custom,secret_vip",
		Priority: &prioBackup,
		Weight:   &weightOne,
	}
	require.NoError(t, db.Create(chB).Error)
	require.NoError(t, chB.AddAbilities(db))

	chC := &model.Channel{
		Name:     "上游供应商C-默认组直连",
		Type:     constant.ChannelTypeOpenAI,
		Key:      "upstream-secret-c",
		Status:   common.ChannelStatusEnabled,
		BaseURL:  &baseURLC,
		Models:   "qwen-plus,wan3-tiered",
		Group:    "default",
		Priority: &prioHigh,
		Weight:   &weightOne,
	}
	require.NoError(t, db.Create(chC).Error)
	require.NoError(t, chC.AddAbilities(db))

	// Configure Passage #1 ("精品通道") aggregating [chA.Id, chB.Id]:
	// - DefaultScale: 0.90
	// - GroupRatios: {"default": 0.80, "vip_dedicated": 0.60}
	// - GroupModelRatios: {"corp_custom": {"gpt-4o": 0.50}, "secret_vip": {"gpt-4o": 0.40}}
	// - Capabilities on gpt-4o: Resolutions ["1080P", "2K"], Duration "5-10s"
	scale90 := 0.90
	rateDefault80 := 0.80
	rateVip60 := 0.60
	rateCorp50 := 0.50
	rateSecret40 := 0.40
	initialBook, err := model.ChannelPrices()
	require.NoError(t, err)
	require.NoError(t, model.UpdateChannelPricingRule(model.ChannelPricingRule{
		ChannelID:    chA.Id,
		ChannelIDs:   []int{chA.Id, chB.Id},
		Label:        "精品通道",
		DefaultScale: &scale90,
		GroupRatios: map[string]*float64{
			"default":       &rateDefault80,
			"vip_dedicated": &rateVip60,
		},
		GroupModelRatios: map[string]map[string]*float64{
			"corp_custom": {"gpt-4o": &rateCorp50},
			"secret_vip":  {"gpt-4o": &rateSecret40},
		},
		Capabilities: map[string]model.ChannelModelCapability{
			"gpt-4o": {
				Resolutions: []string{"1080P", "2K"},
				Formats:     []string{"mp4"},
				Ratios:      []string{"16:9"},
				Duration:    "5-10s",
			},
		},
	}, initialBook.Revision))

	model.InitChannelCache()
	model.InvalidatePricingCache()

	// 3. Wire 3 real HTTP upstream mock handlers into service.GetHttpClient().Transport.
	var failUpstreamA atomic.Bool
	var hitsA, hitsB, hitsC atomic.Int32
	writeChatCompletion := func(w http.ResponseWriter, req *http.Request, providerTag string) {
		bodyBytes, readErr := io.ReadAll(req.Body)
		if readErr != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		var payload map[string]any
		_ = common.Unmarshal(bodyBytes, &payload)
		reqModel, _ := payload["model"].(string)
		promptTokens, completionTokens := 1000, 500
		if reqModel == "claude-sonnet-4-6" {
			promptTokens, completionTokens = 1000, 200
		}
		respObj := map[string]any{
			"id":      "chatcmpl-" + providerTag,
			"object":  "chat.completion",
			"created": 1766000000,
			"model":   reqModel,
			"choices": []map[string]any{{
				"index":         0,
				"finish_reason": "stop",
				"message": map[string]any{
					"role":    "assistant",
					"content": "OK from " + providerTag,
				},
			}},
			"usage": map[string]any{
				"prompt_tokens":     promptTokens,
				"completion_tokens": completionTokens,
				"total_tokens":      promptTokens + completionTokens,
			},
		}
		encoded, _ := common.Marshal(respObj)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(encoded)
	}

	httpClient.Transport = &mockUpstreamRoundTripper{
		handlers: map[string]http.HandlerFunc{
			"upstream-a.local": func(w http.ResponseWriter, r *http.Request) {
				hitsA.Add(1)
				if failUpstreamA.Load() {
					w.Header().Set("Content-Type", "application/json")
					w.WriteHeader(http.StatusBadGateway)
					_, _ = w.Write([]byte(`{"error":{"message":"upstream A temporary outage","type":"server_error"}}`))
					return
				}
				writeChatCompletion(w, r, "upstream-A")
			},
			"upstream-b.local": func(w http.ResponseWriter, r *http.Request) {
				hitsB.Add(1)
				writeChatCompletion(w, r, "upstream-B")
			},
			"upstream-c.local": func(w http.ResponseWriter, r *http.Request) {
				hitsC.Add(1)
				writeChatCompletion(w, r, "upstream-C")
			},
		},
	}

	// 4. Mount the FULL production Gin router with real built web/dist/index.html (or web/index.html).
	indexHTML, err := os.ReadFile("../web/dist/index.html")
	if err != nil {
		indexHTML, err = os.ReadFile("../web/index.html")
	}
	require.NoError(t, err)
	engine := gin.New()
	engine.Use(middleware.RequestId())
	SetRouter(engine, WebAssets{IndexPage: indexHTML})

	doHTTP := func(method, path, bearer, body string, headers map[string]string) *httptest.ResponseRecorder {
		var reader io.Reader
		if body != "" {
			reader = bytes.NewBufferString(body)
		}
		req := httptest.NewRequest(method, path, reader)
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		if bearer != "" {
			req.Header.Set("Authorization", "Bearer "+bearer)
		}
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		req.RemoteAddr = "198.51.100.12:54321"
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		return rec
	}

	// Helper to create a real user, login session JWT, and API key token.
	const initialQuota = 500_000
	createActor := func(username string, role int, group string, keySuffix string) (*model.User, string, *model.Token) {
		pwHash, hashErr := common.Password2Hash("Password123!")
		require.NoError(t, hashErr)
		u := &model.User{
			Username:    username,
			DisplayName: username,
			Password:    pwHash,
			Role:        role,
			Status:      common.UserStatusEnabled,
			Group:       group,
			Quota:       initialQuota,
			AuthVersion: 1,
			AffCode:     "aff-" + username,
		}
		require.NoError(t, db.Create(u).Error)
		if group == "" {
			// GORM default tag may populate "default"; explicitly set empty "" in DB
			// to test legacy / unassigned group users ("未获得专有用户组").
			require.NoError(t, db.Model(u).Update("group", "").Error)
			u.Group = ""
		}
		require.NoError(t, model.PublishUserAuthCache(u.Id))
		bundle, sessErr := service.CreateLoginSession(u.Id, "password", "198.51.100.12", "e2e-browser")
		require.NoError(t, sessErr)

		tok := &model.Token{
			UserId:         u.Id,
			Key:            keySuffix,
			Status:         common.TokenStatusEnabled,
			Name:           "key-" + username,
			UnlimitedQuota: true,
			RemainQuota:    initialQuota,
			Group:          "",
		}
		require.NoError(t, db.Create(tok).Error)
		return u, bundle.AccessToken, tok
	}

	_, rootSession, rootTok := createActor("root_admin", common.RoleRootUser, "default", "e2ekeyroot00000000000000000000000000000000000001")
	emptyGroupUser, emptySession, emptyTok := createActor("legacy_unassigned", common.RoleCommonUser, "", "e2ekeyempty0000000000000000000000000000000000002")
	defaultUser, defaultSession, defaultTok := createActor("normal_default", common.RoleCommonUser, "default", "e2ekeydefault00000000000000000000000000000000003")
	vipUser, _, vipTok := createActor("vip_member", common.RoleCommonUser, "vip_dedicated", "e2ekeyvip000000000000000000000000000000000000004")
	corpUser, corpSession, corpTok := createActor("corp_enterprise", common.RoleCommonUser, "corp_custom", "e2ekeycorp00000000000000000000000000000000000005")
	secretUser, secretSession, secretTok := createActor("whitelist_only", common.RoleCommonUser, "secret_vip", "e2ekeysecret000000000000000000000000000000000006")

	readWalletQuota := func(userID int) int {
		var u model.User
		require.NoError(t, db.First(&u, userID).Error)
		return u.Quota
	}

	// =========================================================================
	// PHASE 1: Anonymous Visitor SSR Pages & Public Pricing API ("未登录默认用户组")
	// =========================================================================
	// Official gpt-4o: ModelRatio=2.0 -> 4 USD/1M input * 7.3 = ¥29.2/1M;
	// With "精品通道" default group 0.80 discount -> 29.2 * 0.80 = ¥23.36 / 1M input, ¥46.72 / 1M output.
	// Official qwen-plus: ModelPrice=0.10 -> 0.10 * 7.3 = ¥0.73 / 次;
	// With default group 0.85 discount -> 0.73 * 0.85 = ¥0.6205 / 次.
	for _, pubPath := range []string{"/", "/market", "/pricing", "/pricing/gpt-4o", "/pricing/qwen-plus"} {
		res := doHTTP(http.MethodGet, pubPath, "", "", nil)
		require.Equal(t, http.StatusOK, res.Code, "GET %s failed", pubPath)
		html := res.Body.String()
		if pubPath == "/market" {
			assert.Contains(t, html, "OpenAI · 已接入")
			assert.Contains(t, html, "Anthropic · 已接入")
			assert.Contains(t, html, "Qwen · 已接入")
		}
		if pubPath == "/pricing" || pubPath == "/pricing/gpt-4o" {
			assert.Contains(t, html, "输入 ¥23.36，输出 ¥46.72 / 百万 Token", "SSR %s must display default group's 80%% passage price", pubPath)
			assert.NotContains(t, html, "¥14.6", "SSR %s must never leak corp_custom 50%% price", pubPath)
		}
		if pubPath == "/pricing" || pubPath == "/pricing/qwen-plus" {
			assert.Contains(t, html, "¥0.6205 / 次", "SSR %s must display default group's 85%% per-request price", pubPath)
		}
	}

	anonPricingRes := doHTTP(http.MethodGet, "/api/pricing", "", "", nil)
	require.Equal(t, http.StatusOK, anonPricingRes.Code)
	var anonPayload struct {
		Success      bool               `json:"success"`
		PricingGroup string             `json:"pricing_group"`
		GroupRatio   map[string]float64 `json:"group_ratio"`
		UsableGroup  map[string]string  `json:"usable_group"`
		Data         []model.Pricing    `json:"data"`
	}
	require.NoError(t, common.Unmarshal(anonPricingRes.Body.Bytes(), &anonPayload))
	assert.True(t, anonPayload.Success)
	assert.Equal(t, "default", anonPayload.PricingGroup)
	assert.Equal(t, map[string]float64{"default": 0.85}, anonPayload.GroupRatio)
	assert.NotContains(t, anonPayload.UsableGroup, "corp_custom")
	assert.NotContains(t, anonPayload.UsableGroup, "secret_vip")

	findModel := func(rows []model.Pricing, name string) (model.Pricing, bool) {
		for _, r := range rows {
			if r.ModelName == name {
				return r, true
			}
		}
		return model.Pricing{}, false
	}
	anonGpt, ok := findModel(anonPayload.Data, "gpt-4o")
	require.True(t, ok)
	// chA and chB MUST be merged into ONE unified customer-facing Passage ("精品通道")!
	require.Len(t, anonGpt.Channels, 1, "multi-upstream passage [chA, chB] must appear as 1 unified passage")
	assert.Equal(t, chA.Id, anonGpt.Channels[0].ChannelID)
	assert.Equal(t, "精品通道", anonGpt.Channels[0].Label)
	assert.InDelta(t, 0.80, anonGpt.Channels[0].Ratio, 1e-9)

	// =========================================================================
	// PHASE 2: Unassigned-Group User ("") & Default User + Multi-Upstream Failover
	// =========================================================================
	selfRes := doHTTP(http.MethodGet, "/api/user/self", emptySession, "", nil)
	require.Equal(t, http.StatusOK, selfRes.Code, selfRes.Body.String())
	var selfBody struct {
		Success bool `json:"success"`
		Data    struct {
			Group string `json:"group"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(selfRes.Body.Bytes(), &selfBody))
	assert.Equal(t, "default", selfBody.Data.Group, "user with empty group must normalize to default")

	// Empty-group user calls gpt-4o (pinned to Passage #1 via header) -> charges exact 4000 * 0.80 = 3200.
	chatResEmpty := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+emptyTok.Key,
		`{"model":"gpt-4o","messages":[{"role":"user","content":"hi"}],"resolution":"1080P","duration":8}`,
		map[string]string{"X-New-Api-Channel-Id": fmt.Sprint(chA.Id)},
	)
	require.Equal(t, http.StatusOK, chatResEmpty.Code, chatResEmpty.Body.String())
	assert.Equal(t, initialQuota-3200, readWalletQuota(emptyGroupUser.Id), "empty-group user must settle at default 0.80 passage price (3200)")

	// Capability guard check: duration=15 exceeds "精品通道" capability "5-10s" -> HTTP 400 and 0 quota deducted!
	capRejectRes := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+defaultTok.Key,
		`{"model":"gpt-4o","messages":[{"role":"user","content":"hi"}],"duration":15}`,
		map[string]string{"X-New-Api-Channel-Id": fmt.Sprint(chA.Id)},
	)
	require.Equal(t, http.StatusBadRequest, capRejectRes.Code, capRejectRes.Body.String())
	assert.Equal(t, initialQuota, readWalletQuota(defaultUser.Id), "rejected spec must deduct 0 quota")

	// Multi-Upstream Passage Failover: force Upstream A (priority 10) to return 502!
	// Gateway must automatically fail over to Upstream B (priority 5) inside "精品通道"
	// AND charge the exact same unified Passage price (3200)!
	failUpstreamA.Store(true)
	beforeHitsA, beforeHitsB := hitsA.Load(), hitsB.Load()
	failoverRes := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+defaultTok.Key,
		`{"model":"gpt-4o","messages":[{"role":"user","content":"test failover"}]}`,
		map[string]string{"X-New-Api-Channel-Id": fmt.Sprint(chA.Id)},
	)
	failUpstreamA.Store(false)
	require.Equal(t, http.StatusOK, failoverRes.Code, failoverRes.Body.String())
	assert.Contains(t, failoverRes.Body.String(), "OK from upstream-B")
	assert.Greater(t, hitsA.Load(), beforeHitsA, "primary upstream A must have been attempted first")
	assert.Greater(t, hitsB.Load(), beforeHitsB, "backup upstream B in same passage must have served failover")
	assert.Equal(t, initialQuota-3200, readWalletQuota(defaultUser.Id), "failover to upstream B must charge unified passage price 3200")

	// Default user calls legacy per-request model qwen-plus on chC -> exact 50000 * 0.85 = 42500 (no double 0.85*0.85!).
	qwenDefaultRes := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+defaultTok.Key,
		`{"model":"qwen-plus","messages":[{"role":"user","content":"hi"}]}`,
		nil,
	)
	require.Equal(t, http.StatusOK, qwenDefaultRes.Code, qwenDefaultRes.Body.String())
	assert.Equal(t, initialQuota-3200-42500, readWalletQuota(defaultUser.Id), "legacy channel must apply 0.85 once (42500), never 0.85*0.85")

	// Verify /api/token/passages for defaultUser merges [chA, chB] into 1 unified passage.
	passagesRes := doHTTP(http.MethodGet, "/api/token/passages", defaultSession, "", nil)
	require.Equal(t, http.StatusOK, passagesRes.Code, passagesRes.Body.String())
	assert.Contains(t, passagesRes.Body.String(), `"精品通道"`)
	assert.NotContains(t, passagesRes.Body.String(), fmt.Sprintf(`"channel_id":%d`, chB.Id), "secondary member channel ID must not leak as a separate passage")

	// =========================================================================
	// PHASE 3: Dedicated User Group ("corp_custom") — Override vs Default Fallback
	// =========================================================================
	corpPricingRes := doHTTP(http.MethodGet, "/api/pricing", corpSession, "", nil)
	require.Equal(t, http.StatusOK, corpPricingRes.Code)
	var corpPricingPayload struct {
		PricingGroup string             `json:"pricing_group"`
		GroupRatio   map[string]float64 `json:"group_ratio"`
		Data         []model.Pricing    `json:"data"`
	}
	require.NoError(t, common.Unmarshal(corpPricingRes.Body.Bytes(), &corpPricingPayload))
	assert.Equal(t, "corp_custom", corpPricingPayload.PricingGroup)
	// Unconfigured global GroupRatio["corp_custom"]=1 inherits default 0.85!
	assert.InDelta(t, 0.85, corpPricingPayload.GroupRatio["corp_custom"], 1e-9)

	corpGpt, ok := findModel(corpPricingPayload.Data, "gpt-4o")
	require.True(t, ok)
	require.Len(t, corpGpt.Channels, 1)
	assert.InDelta(t, 0.50, corpGpt.Channels[0].Ratio, 1e-9, "configured model discount 0.50 overrides directly")

	corpClaude, ok := findModel(corpPricingPayload.Data, "claude-sonnet-4-6")
	require.True(t, ok)
	require.Len(t, corpClaude.Channels, 1)
	assert.InDelta(t, 0.80, corpClaude.Channels[0].Ratio, 1e-9, "unconfigured model on passage must inherit default group's 0.80 discount")

	corpQwen, ok := findModel(corpPricingPayload.Data, "qwen-plus")
	require.True(t, ok, "qwen-plus on default-only channel chC must be visible to corp_custom")
	assert.Contains(t, corpQwen.EnableGroup, "corp_custom")
	assert.Equal(t, 1, corpQwen.QuotaType, "must inherit default group's per-request billing method")
	assert.InDelta(t, 0.10, corpQwen.ModelPrice, 1e-9)

	// Verify /api/user/models (Playground model picker) & /v1/models & /v1/models/qwen-plus for corp_custom.
	userModelsRes := doHTTP(http.MethodGet, "/api/user/models?group=corp_custom", corpSession, "", nil)
	require.Equal(t, http.StatusOK, userModelsRes.Code, userModelsRes.Body.String())
	assert.Contains(t, userModelsRes.Body.String(), `"qwen-plus"`)
	assert.Contains(t, userModelsRes.Body.String(), `"gpt-4o"`)

	v1ModelsCorp := doHTTP(http.MethodGet, "/v1/models", "sk-"+corpTok.Key, "", nil)
	require.Equal(t, http.StatusOK, v1ModelsCorp.Code)
	assert.Contains(t, v1ModelsCorp.Body.String(), `"qwen-plus"`)
	v1RetrieveCorp := doHTTP(http.MethodGet, "/v1/models/qwen-plus", "sk-"+corpTok.Key, "", nil)
	require.Equal(t, http.StatusOK, v1RetrieveCorp.Code)

	// 3a. corp_custom calls gpt-4o (configured 0.50 override) -> exact 4000 * 0.50 = 2000 (NO stacking with 0.90/0.80/0.85!).
	corpQuotaExpected := initialQuota
	resCorpGpt := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+corpTok.Key,
		`{"model":"gpt-4o","messages":[{"role":"user","content":"hi"}]}`,
		map[string]string{"X-New-Api-Channel-Id": fmt.Sprint(chA.Id)},
	)
	require.Equal(t, http.StatusOK, resCorpGpt.Code, resCorpGpt.Body.String())
	corpQuotaExpected -= 2000
	assert.Equal(t, corpQuotaExpected, readWalletQuota(corpUser.Id), "corp_custom gpt-4o must charge exact 2000 (50%% off official 4000, zero stacking)")

	// 3b. corp_custom calls claude-sonnet-4-6 (unconfigured for corp_custom on "精品通道") -> inherits default 0.80 -> 6000 * 0.80 = 4800!
	resCorpClaude := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+corpTok.Key,
		`{"model":"claude-sonnet-4-6","messages":[{"role":"user","content":"hi"}]}`,
		map[string]string{"X-New-Api-Channel-Id": fmt.Sprint(chA.Id)},
	)
	require.Equal(t, http.StatusOK, resCorpClaude.Code, resCorpClaude.Body.String())
	corpQuotaExpected -= 4800
	assert.Equal(t, corpQuotaExpected, readWalletQuota(corpUser.Id), "corp_custom unconfigured model on passage must inherit default 0.80 price (4800)")

	// 3c. corp_custom calls qwen-plus (only on chC in "default" group, per-request billing) via API key AND via Playground!
	resCorpQwen := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+corpTok.Key,
		`{"model":"qwen-plus","messages":[{"role":"user","content":"hi"}]}`,
		nil,
	)
	require.Equal(t, http.StatusOK, resCorpQwen.Code, resCorpQwen.Body.String())
	corpQuotaExpected -= 42500
	assert.Equal(t, corpQuotaExpected, readWalletQuota(corpUser.Id), "corp_custom fallback to default chC must inherit per-request billing & 0.85 discount (42500)")

	resCorpPg := doHTTP(
		http.MethodPost,
		"/pg/chat/completions",
		corpSession,
		`{"model":"qwen-plus","group":"corp_custom","messages":[{"role":"user","content":"playground test"}]}`,
		nil,
	)
	require.Equal(t, http.StatusOK, resCorpPg.Code, resCorpPg.Body.String())
	corpQuotaExpected -= 42500
	assert.Equal(t, corpQuotaExpected, readWalletQuota(corpUser.Id), "Playground with dedicated group must also route via default fallback and charge 42500")

	// 3d. vip_dedicated (has global GroupRatio 0.65 and passage GroupRatios 0.60):
	// - On "精品通道" gpt-4o: passage discount 0.60 overrides global 0.65 directly -> 4000 * 0.60 = 2400 (NO 0.60 * 0.65!).
	// - On legacy chC qwen-plus: falls back to chC route and charges global 0.65 -> 50000 * 0.65 = 32500 (NO 0.85 * 0.65!).
	resVipGpt := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+vipTok.Key,
		`{"model":"gpt-4o","messages":[{"role":"user","content":"hi"}]}`,
		map[string]string{"X-New-Api-Channel-Id": fmt.Sprint(chA.Id)},
	)
	require.Equal(t, http.StatusOK, resVipGpt.Code, resVipGpt.Body.String())
	assert.Equal(t, initialQuota-2400, readWalletQuota(vipUser.Id), "vip_dedicated passage 0.60 must override global 0.65 without multiplying")

	resVipQwen := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+vipTok.Key,
		`{"model":"qwen-plus","messages":[{"role":"user","content":"hi"}]}`,
		nil,
	)
	require.Equal(t, http.StatusOK, resVipQwen.Code, resVipQwen.Body.String())
	assert.Equal(t, initialQuota-2400-32500, readWalletQuota(vipUser.Id), "vip_dedicated legacy fallback must charge exact 0.65 * 50000 = 32500")

	// =========================================================================
	// PHASE 4: Restricted Whitelist-Only Customer Group ("secret_vip") & Admin Guards
	// =========================================================================
	// secret_vip is ONLY whitelisted on "精品通道" for gpt-4o (0.40).
	// It must NOT see or route claude-sonnet-4-6 or qwen-plus!
	secretPricingRes := doHTTP(http.MethodGet, "/api/pricing", secretSession, "", nil)
	require.Equal(t, http.StatusOK, secretPricingRes.Code)
	assert.Contains(t, secretPricingRes.Body.String(), `"gpt-4o"`)
	assert.NotContains(t, secretPricingRes.Body.String(), `"claude-sonnet-4-6"`)
	assert.NotContains(t, secretPricingRes.Body.String(), `"qwen-plus"`)

	v1ModelsSecret := doHTTP(http.MethodGet, "/v1/models", "sk-"+secretTok.Key, "", nil)
	require.Equal(t, http.StatusOK, v1ModelsSecret.Code)
	assert.Contains(t, v1ModelsSecret.Body.String(), `"gpt-4o"`)
	assert.NotContains(t, v1ModelsSecret.Body.String(), `"claude-sonnet-4-6"`)
	assert.NotContains(t, v1ModelsSecret.Body.String(), `"qwen-plus"`)

	v1RetrieveSecretDenied := doHTTP(http.MethodGet, "/v1/models/qwen-plus", "sk-"+secretTok.Key, "", nil)
	assert.Equal(t, http.StatusNotFound, v1RetrieveSecretDenied.Code, "restricted group must get 404 on non-whitelisted model retrieval")

	deniedClaude := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+secretTok.Key,
		`{"model":"claude-sonnet-4-6","messages":[{"role":"user","content":"unauthorized"}]}`,
		map[string]string{"X-New-Api-Channel-Id": fmt.Sprint(chA.Id)},
	)
	assert.NotEqual(t, http.StatusOK, deniedClaude.Code)
	assert.Equal(t, initialQuota, readWalletQuota(secretUser.Id))

	deniedQwen := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+secretTok.Key,
		`{"model":"qwen-plus","messages":[{"role":"user","content":"unauthorized"}]}`,
		nil,
	)
	assert.NotEqual(t, http.StatusOK, deniedQwen.Code)
	assert.Equal(t, initialQuota, readWalletQuota(secretUser.Id))

	allowedSecretGpt := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+secretTok.Key,
		`{"model":"gpt-4o","messages":[{"role":"user","content":"authorized"}]}`,
		map[string]string{"X-New-Api-Channel-Id": fmt.Sprint(chA.Id)},
	)
	require.Equal(t, http.StatusOK, allowedSecretGpt.Code, allowedSecretGpt.Body.String())
	assert.Equal(t, initialQuota-1600, readWalletQuota(secretUser.Id), "whitelisted secret_vip must settle at exact 0.40 * 4000 = 1600")

	// Admin safety guard: attempting to delete "corp_custom" (referenced by users & passage pricing)
	// or "default" via PUT /api/option/ MUST be rejected with HTTP 400!
	delCorpRes := doHTTP(
		http.MethodPut,
		"/api/option/",
		rootSession,
		`{"key":"GroupRatio","value":"{\"default\":0.85,\"vip_dedicated\":0.65,\"secret_vip\":1}"}`,
		nil,
	)
	assert.Equal(t, http.StatusBadRequest, delCorpRes.Code, delCorpRes.Body.String())

	// Verify consume logs were accurately persisted in SQLite logs table!
	require.Eventually(t, func() bool {
		var count int64
		_ = db.Model(&model.Log{}).Where("type = ?", model.LogTypeConsume).Count(&count).Error
		return count >= 9
	}, 3*time.Second, 20*time.Millisecond, "expected all 9 successful relay settlements to write consume logs")

	var failoverLog model.Log
	require.NoError(t, db.Where("user_id = ? AND model_name = ?", defaultUser.Id, "gpt-4o").First(&failoverLog).Error)
	assert.Equal(t, chB.Id, failoverLog.ChannelId, "consume log must record actual failover upstream B")
	assert.Equal(t, 3200, failoverLog.Quota, "consume log must record unified passage quota 3200")

	// =========================================================================
	// PHASE 5: Tiered Expression Billing Inheritance & Token Passage Normalization
	// =========================================================================
	// 5a. wan3-tiered uses tiered_expr (v1:tier("base", p * 4 + c * 8) -> 4000 base quota for 1000p+500c) on default-only chC.
	// corp_custom (unconfigured discount) must inherit BOTH tiered_expr billing method AND 0.85 default discount -> 3400!
	corpTieredMeta, ok := findModel(corpPricingPayload.Data, "wan3-tiered")
	require.True(t, ok, "tiered_expr model on default channel must be visible to corp_custom")
	assert.Equal(t, "tiered_expr", corpTieredMeta.BillingMode)
	assert.Equal(t, `v1:tier("base", p * 4 + c * 8)`, corpTieredMeta.BillingExpr)

	beforeCorpTiered := readWalletQuota(corpUser.Id)
	resCorpTiered := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+corpTok.Key,
		`{"model":"wan3-tiered","messages":[{"role":"user","content":"tiered test"}]}`,
		nil,
	)
	require.Equal(t, http.StatusOK, resCorpTiered.Code, resCorpTiered.Body.String())
	assert.Equal(t, beforeCorpTiered-3400, readWalletQuota(corpUser.Id), "corp_custom must settle tiered_expr at default 0.85 discount (3400)")

	beforeVipTiered := readWalletQuota(vipUser.Id)
	resVipTiered := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+vipTok.Key,
		`{"model":"wan3-tiered","messages":[{"role":"user","content":"tiered test"}]}`,
		nil,
	)
	require.Equal(t, http.StatusOK, resVipTiered.Code, resVipTiered.Body.String())
	assert.Equal(t, beforeVipTiered-2600, readWalletQuota(vipUser.Id), "vip_dedicated must settle tiered_expr at dedicated 0.65 discount (2600)")

	// 5b. POST /api/token/ binding secondary member chB.Id must normalize to canonical PassageID chA.Id!
	addTokRes := doHTTP(
		http.MethodPost,
		"/api/token/",
		corpSession,
		fmt.Sprintf(`{"name":"corp-bound-passage","channel_id":%d,"unlimited_quota":true}`, chB.Id),
		nil,
	)
	require.Equal(t, http.StatusOK, addTokRes.Code, addTokRes.Body.String())
	var createdBoundTok model.Token
	require.NoError(t, db.Where("user_id = ? AND name = ?", corpUser.Id, "corp-bound-passage").First(&createdBoundTok).Error)
	assert.Equal(t, chA.Id, createdBoundTok.ChannelId, "token bound to secondary member chB must normalize to canonical passage ID chA")

	// Restricted group secret_vip attempting to bind non-whitelisted chC.Id must be rejected.
	forbiddenBindRes := doHTTP(
		http.MethodPost,
		"/api/token/",
		secretSession,
		fmt.Sprintf(`{"name":"secret-illegal-bind","channel_id":%d,"unlimited_quota":true}`, chC.Id),
		nil,
	)
	assert.Contains(t, forbiddenBindRes.Body.String(), `"success":false`)

	// =========================================================================
	// PHASE 6: Admin API Key Opt-In Upstream Header vs Regular User Zero-Leakage
	// =========================================================================
	assert.NotContains(t, failoverRes.Body.String(), `"cxy_upstream"`, "regular user failover response must never contain cxy_upstream")
	assert.Empty(t, failoverRes.Header().Get(middleware.HeaderAdminUpstreamCode), "regular user must never receive X-CXY-Upstream-* headers")
	assert.NotContains(t, qwenDefaultRes.Body.String(), `"cxy_upstream"`, "regular user chat response must never contain cxy_upstream")

	// Regular user EVEN WHEN explicitly passing X-CXY-Debug-Upstream: 1 and X-CXY-Debug-Group: 1 must see ZERO extra fields:
	regularWithDebugHdrRes := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+defaultTok.Key,
		`{"model":"qwen-plus","messages":[{"role":"user","content":"try debug header"}]}`,
		map[string]string{
			common.HeaderAdminDebugUpstream: "1",
			common.HeaderAdminDebugGroup:    "1",
		},
	)
	require.Equal(t, http.StatusOK, regularWithDebugHdrRes.Code, regularWithDebugHdrRes.Body.String())
	assert.NotContains(t, regularWithDebugHdrRes.Body.String(), `"cxy_upstream"`, "regular user with X-CXY-Debug-Upstream must NEVER see cxy_upstream")
	assert.NotContains(t, regularWithDebugHdrRes.Body.String(), `"cxy_user_group"`, "regular user with X-CXY-Debug-Group must NEVER see cxy_user_group")
	assert.Empty(t, regularWithDebugHdrRes.Header().Get(middleware.HeaderAdminUpstreamCode))
	assert.Empty(t, regularWithDebugHdrRes.Header().Get(middleware.HeaderAdminUserGroup))

	// Admin API key WITH ONLY X-CXY-Debug-Group: 1 -> returns cxy_user_group only (no cxy_upstream):
	adminGroupOnlyRes := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+rootTok.Key,
		`{"model":"qwen-plus","messages":[{"role":"user","content":"admin group check"}]}`,
		map[string]string{common.HeaderAdminDebugGroup: "1"},
	)
	require.Equal(t, http.StatusOK, adminGroupOnlyRes.Code, adminGroupOnlyRes.Body.String())
	assert.NotContains(t, adminGroupOnlyRes.Body.String(), `"cxy_upstream"`)
	assert.Contains(t, adminGroupOnlyRes.Body.String(), `"cxy_user_group"`)
	assert.Equal(t, "default", adminGroupOnlyRes.Header().Get(middleware.HeaderAdminUserGroup))
	assert.Equal(t, "default", adminGroupOnlyRes.Header().Get(middleware.HeaderAdminUsingGroup))

	// Admin API key WITHOUT X-CXY-Debug-Upstream header -> clean normal response (no cxy_upstream):
	adminNoHdrRes := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+rootTok.Key,
		`{"model":"qwen-plus","messages":[{"role":"user","content":"admin normal call"}]}`,
		nil,
	)
	require.Equal(t, http.StatusOK, adminNoHdrRes.Code, adminNoHdrRes.Body.String())
	assert.NotContains(t, adminNoHdrRes.Body.String(), `"cxy_upstream"`, "admin without X-CXY-Debug-Upstream must receive clean response")
	assert.Empty(t, adminNoHdrRes.Header().Get(middleware.HeaderAdminUpstreamCode))

	// Admin API key WITH X-CXY-Debug-Upstream: 1 during failover from chA (502) -> chB (200):
	failUpstreamA.Store(true)
	adminFailoverRes := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+rootTok.Key,
		`{"model":"gpt-4o","messages":[{"role":"user","content":"admin diagnostic failover"}]}`,
		map[string]string{
			"X-New-Api-Channel-Id":          fmt.Sprint(chA.Id),
			common.HeaderAdminDebugUpstream: "1",
		},
	)
	failUpstreamA.Store(false)
	require.Equal(t, http.StatusOK, adminFailoverRes.Code, adminFailoverRes.Body.String())
	assert.Equal(t, fmt.Sprintf("ch_%d", chB.Id), adminFailoverRes.Header().Get(middleware.HeaderAdminUpstreamCode))
	assert.Equal(t, fmt.Sprint(chB.Id), adminFailoverRes.Header().Get(middleware.HeaderAdminUpstreamChannelID))
	assert.Equal(t, fmt.Sprint(chA.Id), adminFailoverRes.Header().Get(middleware.HeaderAdminUpstreamPassageID))

	var adminChatPayload struct {
		ID          string                        `json:"id"`
		CXYUpstream common.AdminUpstreamDebugInfo `json:"cxy_upstream"`
	}
	require.NoError(t, common.Unmarshal(adminFailoverRes.Body.Bytes(), &adminChatPayload))
	assert.Equal(t, fmt.Sprintf("ch_%d", chB.Id), adminChatPayload.CXYUpstream.Code)
	assert.Equal(t, chB.Id, adminChatPayload.CXYUpstream.ChannelID)
	assert.Equal(t, chB.Name, adminChatPayload.CXYUpstream.ChannelName)
	assert.Equal(t, chA.Id, adminChatPayload.CXYUpstream.PassageID)
	assert.Equal(t, "gpt-4o", adminChatPayload.CXYUpstream.OriginModel)
	assert.Equal(t, []int{chA.Id, chB.Id}, adminChatPayload.CXYUpstream.TriedChannels)

	// Admin API key WITH X-CXY-Debug-Upstream: 1 on unrouted model error must include code="unrouted":
	adminUnroutedRes := doHTTP(
		http.MethodPost,
		"/v1/chat/completions",
		"sk-"+rootTok.Key,
		`{"model":"nonexistent-debug-model-999","messages":[{"role":"user","content":"probe"}]}`,
		map[string]string{common.HeaderAdminDebugUpstream: "1"},
	)
	require.True(t, adminUnroutedRes.Code >= 400)
	var adminErrPayload struct {
		CXYUpstream common.AdminUpstreamDebugInfo `json:"cxy_upstream"`
	}
	require.NoError(t, common.Unmarshal(adminUnroutedRes.Body.Bytes(), &adminErrPayload))
	assert.Equal(t, "unrouted", adminErrPayload.CXYUpstream.Code)
	assert.Equal(t, "nonexistent-debug-model-999", adminErrPayload.CXYUpstream.OriginModel)
}
