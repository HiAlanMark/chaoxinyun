package router

import (
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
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
	if got := publicPrice(base, map[string]float64{"default": .8}, 10); got != "选择渠道查看实付价" {
		t.Fatal(got)
	}
}
