package router

import (
	"encoding/xml"
	"os"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pluginkit"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestHandbookMediaContractsFollowRegisteredRoutes(t *testing.T) {
	raw, err := os.ReadFile("../web/public/cxy/openapi.json")
	require.NoError(t, err)
	var spec struct {
		Paths map[string]map[string]struct {
			RequestBody struct {
				Content map[string]any `json:"content"`
			} `json:"requestBody"`
		} `json:"paths"`
	}
	require.NoError(t, common.Unmarshal(raw, &spec))
	for _, protocol := range pluginkit.HostProtocols() {
		for _, operation := range protocol.Operations {
			parts := strings.Split(operation.Path, "/")
			for i, part := range parts {
				if name, ok := strings.CutPrefix(part, ":"); ok {
					parts[i] = "{" + name + "}"
				}
			}
			path := strings.Join(parts, "/")
			for _, method := range operation.Methods {
				contract, ok := spec.Paths[path][strings.ToLower(method)]
				require.True(t, ok, "%s %s", method, path)
				var want, got []string
				for _, kind := range operation.BodyKinds {
					switch kind {
					case pluginkit.BodyJSON:
						want = append(want, "application/json")
					case pluginkit.BodyMultipart:
						want = append(want, "multipart/form-data")
					case pluginkit.BodyNone:
					default:
						t.Fatalf("undocumented request body %s on %s", kind, path)
					}
				}
				for mediaType := range contract.RequestBody.Content {
					got = append(got, mediaType)
				}
				assert.ElementsMatch(t, want, got, "%s %s", method, path)
			}
		}
	}
}

func TestHandbookParameterLinksAndAvailability(t *testing.T) {
	index, err := os.ReadFile("../web/index.html")
	require.NoError(t, err)
	site := publicSite{Name: "超信云", Origin: "https://cloud.example", Enabled: true}
	for _, tc := range []struct {
		path string
		want []string
	}{
		{"/guide/responses", []string{"/v1/responses", `id="video-reference"`, "video_url", "/guide/video-assets", "happywan", "https://cloud.example/v1", "/guide/get-response"}},
		{"/guide/assets", []string{"/v1/assets", `id="limits"`, "申请次数不设上限", "media_capacity", "10 分钟", "24 小时"}},
		{"/guide/asset-info", []string{"preview", "download", "temporary_limit", "grant_id"}},
		{"/guide/video-assets", []string{"/v1/video-assets", "X-Tos-Forbid-Overwrite", "X-Oss-Forbid-Overwrite", "vid_oss_", "happywan", "upload_url", "video-assets-python"}},
		{"/guide/video-asset-info", []string{"/v1/video-assets/", "duration", "expires_at"}},
		{"/guide/videos", []string{`id="fields-dynamic_range"`, `href="#fields-dynamic_range"`, "https://cloud.example/v1/videos"}},
		{"/guide/chat", []string{`id="functions-tools-function-name"`, "max_completion_tokens"}},
		{"/guide/artifact-content", []string{`id="params-artifact_key"`, "If-Range", "HEAD"}},
		{"/guide/video-content", []string{`id="headers-If-Range"`, `href="#headers-If-Range"`, "Content-Length"}},
		{"/guide/embeddings", []string{`data-conditional="true"`, "兼容参考"}},
	} {
		t.Run(tc.path, func(t *testing.T) {
			page, ok := site.page(tc.path)
			require.True(t, ok)
			body, ok := page.render(index)
			require.True(t, ok)
			for _, want := range tc.want {
				assert.Contains(t, string(body), want)
			}
		})
	}
	page, ok := site.page("/guide/api")
	require.True(t, ok)
	body, ok := page.render(index)
	require.True(t, ok)
	_, article, ok := strings.Cut(string(body), `<section id="catalog">`)
	require.True(t, ok)
	core, other, ok := strings.Cut(article, `<section id="optional">`)
	require.True(t, ok)
	assert.Contains(t, core, "/v1/videos")
	assert.NotContains(t, core, "/v1/embeddings")
	assert.Contains(t, other, "/v1/embeddings")
}

func TestPublicPagesServeDistinctAnonymousHTML(t *testing.T) {
	index, err := os.ReadFile("../web/index.html")
	if err != nil {
		t.Fatal(err)
	}
	site := publicSite{Name: "超信云", Origin: "https://cloud.example", Enabled: true, Home: true, Pricing: true, Signup: true, Logo: "/cxy/mark.svg", Models: []string{"a&b", "qwen3-0.6b-local"}}
	titles := map[string]bool{}
	paths := []string{"/", "/market", "/about", "/servers", "/cdn", "/storage", "/pricing", "/pricing/qwen3-0.6b-local"}
	for _, chapter := range guideArticles {
		paths = append(paths, chapter.URL())
	}
	for _, path := range paths {
		page, ok := site.page(path)
		if !ok || page.Title == "" || titles[page.Title] {
			t.Fatalf("not a distinct page: %s", path)
		}
		titles[page.Title] = true
		body, ok := page.render(index)
		for _, want := range []string{"浙江超信云计算有限公司专注于边缘计算", "友情链接", "https://www.ip138.com/idc/", "https://gfw.net", "https://yyss.cn", "https://www.duanjulab.com"} {
			require.Contains(t, string(body), want, path)
		}
		if !ok {
			t.Fatalf("render failed: %s", path)
		}
		html := string(body)
		if strings.Count(html, `src="/cxy/brand.svg" alt="超信云"`) != 2 ||
			!strings.Contains(html, `property="og:image" content="https://cloud.example/cxy/og.png"`) {
			t.Fatalf("incorrect public branding on %s", path)
		}
		if path == "/" && (!strings.Contains(html, "cx-horizon") || !strings.Contains(html, "cx-columns") || strings.Contains(html, "cx-card-top")) {
			t.Fatal("incorrect public home content")
		}
		if !strings.Contains(html, `class="cx-nav-link" href="/"`) || !strings.Contains(html, ">首页</a>") || (path == "/") != strings.Contains(html, `href="/" aria-current="page">首页</a>`) {
			t.Fatalf("public home link missing or inactive on %s", path)
		}
		if path == "/" {
			assert.Contains(t, html, "/cxy/edge-earth.svg")
			assert.Contains(t, html, "/guide/quickstart")
			assert.NotContains(t, html, "三步接入超信云 API")
			assert.NotContains(t, html, "cx-quick-grid")
		}
		if path == "/storage" {
			for _, want := range []string{"/media-library", "/guide/assets", "¥0.15 / GB / 月", "100 GB", "¥180", "¥0.25 / GB", "¥0.50 / GB", "7 天"} {
				require.Contains(t, html, want)
			}
		}
		if path == "/about" {
			for _, removed := range []string{"cx-company-scenes", "办公与数据中心场景示意", "/cxy/company/entry.webp", "/cxy/company/campus.webp", "北京、天津、大连", "全国业务范围"} {
				if strings.Contains(html, removed) {
					t.Fatalf("obsolete company detail %q", removed)
				}
			}
			for _, want := range []string{"cx-business cx-company-profile", "嘉兴", "2022", "150<span>+</span>", "10 <small>Tbps</small>", "100<span>+</span>", "70%", "/cxy/company/reception.webp", "/cxy/company/operations.webp", "B1-20233024", "2028", "公司简介", "/cxy/company/telecom-permit.jpg"} {
				if !strings.Contains(html, want) {
					t.Fatalf("missing company profile content %q in public HTML", want)
				}
			}
		}
		if strings.Contains(html, "下载 OpenAPI JSON") && (!strings.Contains(html, "Frontend design and development by") || !strings.Contains(html, "/cxy/source.zip") || !strings.Contains(html, "AGPL-3.0")) {
			t.Fatal("missing open-source notice")
		}
		_, footer, found := strings.Cut(html, "<footer")
		if !found || strings.Contains(footer, "Frontend design") || strings.Contains(footer, "AGPL-3.0") || strings.Contains(html, "模型广场") || strings.Contains(html, "报价参考日期") || strings.Contains(html, "/guide/open-source") {
			t.Fatalf("legacy content rendered on %s", path)
		}
		for _, want := range []string{"<title>" + page.Title + "</title>", `rel="canonical" href="https://cloud.example` + path + `"`, "data-cxy-public", `id="root"`, "2022-2027 浙江超信云计算有限公司 版权所有", "浙ICP备2022008730号", "B1-20233024", "https://beian.miit.gov.cn/", "浙公网安备33040202001131号", "https://beian.mps.gov.cn/#/query/webSearch?code=33040202001131", "<h1"} {
			if !strings.Contains(html, want) {
				t.Fatalf("missing %q on %s", want, path)
			}
		}
		if strings.Count(html, "<h1") != 1 || strings.Count(html, "<title>") != 1 || strings.Contains(html, "#ZgotmplZ") {
			t.Fatalf("invalid HTML on %s", path)
		}
		_, rest, ok := strings.Cut(html, `<script type="application/ld+json">`)
		schema, _, closed := strings.Cut(rest, "</script>")
		var structured map[string]any
		if !ok || !closed || common.UnmarshalJsonStr(schema, &structured) != nil || structured["url"] != page.Canonical {
			t.Fatalf("invalid structured data on %s", path)
		}
		if path == "/" && (structured["alternateName"] != "CHAO XIN YUN" || structured["image"] != "https://cloud.example/cxy/og.png") {
			t.Fatal("missing website identity in structured data")
		}
	}
	for _, path := range []string{"/guide/open-source", "/guide/unknown", "/guide/api/missing", "/dashboard", "/security", "/keys", "/sign-in", "/pricing/hidden", "/pricing/", "/setup", "/api/status", "/v1/models", "/404"} {
		if _, ok := site.page(path); ok {
			t.Fatalf("unexpected public page: %s", path)
		}
	}
	var result struct {
		URLs []sitemapURL `xml:"url"`
	}
	if err = xml.Unmarshal(site.sitemap(), &result); err != nil || len(result.URLs) != 7+2*len(site.Models)+len(guideArticles) {
		t.Fatalf("invalid sitemap: %v", err)
	}
	assert.Contains(t, result.URLs, sitemapURL{Location: "https://cloud.example/storage"})
	assert.Contains(t, result.URLs, sitemapURL{Location: "https://cloud.example/pricing/a&b"})
	assert.Contains(t, result.URLs, sitemapURL{Location: "https://cloud.example/guide/models/a&b"})
	site.Pricing = false
	if _, ok := site.page("/pricing"); ok || strings.Contains(string(site.sitemap()), "/pricing") {
		t.Fatal("login-only prices indexed")
	}
	site.Home = false
	if _, ok := site.page("/"); ok {
		t.Fatal("custom home was replaced")
	}
	site.Enabled = false
	if _, ok := site.page("/guide"); ok || strings.Contains(string(site.sitemap()), "<loc>") {
		t.Fatal("uninitialized or private site was indexed")
	}
}

func TestPublicProviderModelLinks(t *testing.T) {
	const name = "moonshotai/kimi-k3.1-pro"
	const href = "https://cloud.example/pricing/moonshotai%2Fkimi-k3.1-pro"
	if !publicPricingID(name) || publicModelID(name) {
		t.Fatal("only model links may contain a provider prefix")
	}
	for _, invalid := range []string{"/chat", "a/", "a//b", "a/./b", "a/../b", "a/%2f", "a/b#link", "a/b?search", "a\\b", strings.Repeat("a", 200) + "/b"} {
		if publicPricingID(invalid) {
			t.Errorf("accepted invalid public model: %q", invalid)
		}
	}
	site := publicSite{Name: "超信云", Enabled: true, Pricing: true, Origin: "https://cloud.example", Models: []string{name}}
	page, ok := site.page("/pricing/" + name)
	if !ok || page.Canonical != href || !strings.Contains(string(site.sitemap()), href) {
		t.Fatal("provider-scoped model must keep one encoded path segment")
	}
	if _, ok := site.page("/pricing/moonshotai/unlisted"); ok {
		t.Fatal("unlisted models must remain unavailable")
	}
}

func TestPublicMetadataEscaping(t *testing.T) {
	for _, origin := range []string{"", "javascript:alert(1)", "https://user:secret@host", "https://cloud.example/?arg=x", "https://cloud.example/subpath", "//evil", "https://cloud.example/#anchor", "https://cloud.example/\nfoo"} {
		if publicOrigin(origin) != "" {
			t.Errorf("accepted invalid origin")
		}
	}
	if publicOrigin(" https://CLOUD.example/ ") != "https://cloud.example" {
		t.Fatal("normalization failed")
	}
	for _, name := range []string{"", ".", "..", "other/model", "a?b", "a#b", "a%2fb", "list\nnext", strings.Repeat("n", 201)} {
		if publicModelID(name) {
			t.Errorf("ambiguous model path accepted")
		}
	}
	index, err := os.ReadFile("../web/index.html")
	if err != nil {
		t.Fatal(err)
	}
	name := `</script><script>alert("name")</script>`
	site := publicSite{Name: name, Origin: "https://cloud.example", Enabled: true, Home: true, Pricing: true, Models: []string{`<img src=x onerror="test">`}}
	page, _ := site.page("/")
	body, ok := page.render(index)
	if !ok || strings.Contains(string(body), name) || strings.Contains(string(body), site.Models[0]) {
		t.Fatal("unescaped site or model data")
	}
	if _, ok = page.render([]byte("legacy template")); ok {
		t.Fatal("should keep fallback with a different web build")
	}
}

func TestPublicMetadataCustomBrand(t *testing.T) {
	index, err := os.ReadFile("../web/index.html")
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range []struct{ name, logo, image string }{
		{"超信云", "/custom.svg", "https://cloud.example/custom.svg"},
		{"Custom site", "/cxy/mark.svg", "https://cloud.example/cxy/mark.svg"},
		{"Custom site", "https://cdn.example/custom.png", "https://cdn.example/custom.png"},
		{"Custom site", "javascript:alert(0)", ""},
	} {
		site := publicSite{Name: item.name, Origin: "https://cloud.example", Logo: item.logo, Enabled: true, Home: true}
		page, _ := site.page("/")
		body, ok := page.render(index)
		html := string(body)
		if !ok || strings.Contains(html, "/cxy/brand.svg") || strings.Contains(html, "/cxy/og.png") ||
			!strings.Contains(html, item.name) || strings.Contains(html, `property="og:image"`) != (item.image != "") ||
			(item.image != "" && !strings.Contains(html, `property="og:image" content="`+item.image+`"`)) {
			t.Errorf("custom identity not respected for %s %s", item.name, item.logo)
		}
	}
}

func TestHandbookMatchesOnlyAdvertisedPostPaths(t *testing.T) {
	item := model.Pricing{SupportedEndpointTypes: []constant.EndpointType{"async", "first", "second", "third", "fourth", "down"}}
	paths := map[string]common.EndpointInfo{
		"async":  {Path: "/v1/responses", Method: "POST"},
		"first":  {Path: "/v1/videos", Method: "POST"},
		"second": {Path: "/v1/videos", Method: "POST"},
		"third":  {Path: "/v1/images/edits", Method: "GET"},
		"fourth": {Path: "https://example.com/v1/chat/completions", Method: "POST"},
		"unused": {Path: "/v1/messages", Method: "POST"},
	}
	assert.Equal(t, []string{"videos", "responses"}, modelGuideAPIs(item, paths))
	for slug, flow := range modelGuideFlows {
		require.NotNil(t, findChapter("/guide/"+slug))
		for _, link := range flow.Links {
			require.Len(t, link, 3)
			doc := findChapter("/guide/" + link[0])
			require.NotNil(t, doc)
			if link[1] != "" {
				found := false
				for _, section := range doc.Sections {
					if section.ID == link[1] {
						found = true
					}
				}
				assert.True(t, found, link)
			}
		}
	}
}

func TestHandbookPerModelPermalinks(t *testing.T) {
	index, err := os.ReadFile("../web/index.html")
	require.NoError(t, err)
	site := publicSite{
		Name: "超信云", Origin: "https://cloud.example", Enabled: true, Pricing: true,
		Models:  []string{"MiniMax-H3", "vendor/chat"},
		Catalog: map[string]modelListing{"MiniMax-H3": {GuideAPIs: []string{"videos"}}, "vendor/chat": {GuideAPIs: []string{"chat"}}},
	}
	page, ok := site.page("/guide/models/MiniMax-H3")
	require.True(t, ok)
	require.Equal(t, "https://cloud.example/guide/models/MiniMax-H3", page.Canonical)
	assert.Contains(t, page.Title, "MiniMax-H3")
	assert.Equal(t, "TechArticle", page.Schema["@type"])
	body, rendered := page.render(index)
	require.True(t, rendered)
	assert.Contains(t, string(body), "768P")
	assert.Contains(t, string(body), "POST /v1/videos")
	assert.Contains(t, string(body), "/guide/video-status")
	assert.Contains(t, string(body), "/guide/assets")
	assert.Contains(t, string(body), "/guide/asset-info#management")
	assert.Contains(t, string(body), "/guide/video-assets")
	assert.Contains(t, string(body), "/guide/video-asset-info")
	assert.NotContains(t, string(body), "POST /v1/chat/completions")
	assert.Contains(t, string(body), "/pricing/MiniMax-H3")
	ns, ok := site.page("/guide/models/vendor/chat")
	require.True(t, ok)
	assert.Equal(t, "https://cloud.example/guide/models/vendor%2Fchat", ns.Canonical)
	assert.Contains(t, string(site.sitemap()), ns.Canonical)
	_, ok = site.page("/guide/models/disabled")
	assert.False(t, ok)
	site.Pricing = false
	_, ok = site.page("/guide/models/MiniMax-H3")
	assert.False(t, ok)
	assert.NotContains(t, string(site.sitemap()), "/guide/models/MiniMax-H3")
}

func TestHandbookPublicOnly(t *testing.T) {
	index, err := os.ReadFile("../web/index.html")
	if err != nil {
		t.Fatal(err)
	}
	site := publicSite{Name: "超信云", Origin: "https://cloud.example", Enabled: true}
	for _, doc := range guideArticles {
		page, ok := site.page(doc.URL())
		if !ok || page.Chapter == nil || page.Chapter.Slug != doc.Slug {
			t.Fatalf("bad page %s", doc.URL())
		}
		body, ok := page.render(index)
		if !ok || strings.Contains(string(body), "{{origin}}") || strings.Contains(string(body), "qwen3-0.6b-local") {
			t.Fatalf("private or unresolved data on %s", doc.URL())
		}
		if doc.Method != "" && (!strings.Contains(string(body), doc.Path) || !strings.Contains(string(body), "OPENAI_API_KEY")) {
			t.Fatalf("missing endpoint on %s", doc.URL())
		}
	}
}

func TestPublicPageBrandMetadata(t *testing.T) {
	for _, file := range []string{"../web/index.html", "chaoxinyun.gohtml", "../main.go"} {
		raw, err := os.ReadFile(file)
		require.NoError(t, err)
		text := strings.ToLower(string(raw))
		for _, vendor := range []string{"name=\"generator\"", "newapi:theme", "new_api_has_session", "umami quantumnous", "google analytics quantumnous"} {
			assert.False(t, strings.Contains(text, vendor), "%s includes %q", file, vendor)
		}
	}
}
