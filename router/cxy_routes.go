package router

import (
	"bytes"
	_ "embed"
	"net/http"
	"net/url"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/gin-gonic/gin"
)

// The browser imports the same page registry. Only explicitly listed paths can
// reach the application shell. Authentication is still enforced by each API.
//
//go:embed cxy_routes.json
var routeData []byte

type pageDetails struct {
	Title, Description, Type string
}

var pages = func() (r struct {
	Public     map[string]pageDetails
	App, Views map[string]string
}) {
	if err := common.Unmarshal(routeData, &r); err != nil {
		panic(err)
	}
	return
}()

func publicDetails(key, site, id string) pageDetails {
	details := pages.Public[key]
	replace := strings.NewReplacer("{site}", site, "{model}", id)
	details.Title = replace.Replace(details.Title)
	details.Description = replace.Replace(details.Description)
	return details
}

func documentPath(path string) string {
	if path == "/" {
		return path
	}
	if strings.Contains(path, "//") || strings.ContainsAny(path, "\\\x00") {
		return ""
	}
	return strings.TrimSuffix(path, "/")
}

func privateTitle(path string, query url.Values) string {
	switch path {
	case "/wallet":
		if query.Get("view") == "invite" {
			return pages.Views["/wallet?view=invite"]
		}
		if query.Get("show_history") == "true" {
			return pages.Views["/wallet?show_history=true"]
		}
	case "/profile":
		if query.Get("view") == "preferences" {
			return pages.Views["/profile?view=preferences"]
		}
	case "/setup":
		if constant.Setup {
			return ""
		}
	}
	if key, ok := strings.CutPrefix(path, "/oauth/plugin/"); ok {
		if id, ok := strings.CutSuffix(key, "/callback"); ok && publicModelID(id) {
			return "插件授权"
		}
	}
	return pages.App[path]
}

// Known non-indexable pages get their own title immediately. Unknown and
// retired URLs return a standalone error document, never the SPA fallback.
func servePrivateDocument(c *gin.Context, index []byte) {
	c.Header("X-Robots-Tag", "noindex, nofollow")
	c.Header("Cache-Control", "private, no-store")
	c.Header("Content-Language", "zh-CN")
	path := documentPath(c.Request.URL.Path)
	title := privateTitle(path, c.Request.URL.Query())
	status := http.StatusOK
	switch path {
	case "/401":
		status = http.StatusUnauthorized
	case "/403":
		status = http.StatusForbidden
	case "/404":
		status = http.StatusNotFound
	case "/500":
		status = http.StatusInternalServerError
	case "/503":
		status = http.StatusServiceUnavailable
	}
	var data bytes.Buffer
	site := publicSiteFor("")
	if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		c.Header("Allow", "GET, HEAD")
		status = http.StatusMethodNotAllowed
		title = "请求方式不支持"
	} else if title == "" {
		// Setup, custom home content and authenticated-only catalogs must
		// never turn into indexable public pages during deployment.
		if d, ok := pages.Public[path]; ok && path != "/pricing/:model" &&
			(!site.Enabled || (path == "/" && !site.Home) || (path == "/pricing" && middleware.HeaderNavEnabled("pricing") && !site.Pricing)) {
			title = strings.Split(strings.Split(d.Title, " · ")[0], " | ")[0]
			title = strings.ReplaceAll(title, "{site}", site.Name)
		} else if strings.HasPrefix(path, "/guide/") && !site.Enabled && findChapter(path) != nil {
			title = findChapter(path).Title
		} else if id, ok := strings.CutPrefix(path, modelGuidePrefix); ok && id != ":model" && publicPricingID(id) && !site.Pricing && middleware.HeaderNavEnabled("pricing") {
			title = "模型文档"
		} else if id, ok := strings.CutPrefix(path, "/pricing/"); ok && id != ":model" && publicPricingID(id) && !site.Pricing && middleware.HeaderNavEnabled("pricing") {
			title = "模型详情"
		} else {
			status = http.StatusNotFound
			title = pages.App["/404"]
		}
	}
	if status == http.StatusNotFound || status == http.StatusMethodNotAllowed {
		err := publicTemplates.ExecuteTemplate(&data, "missing", struct {
			publicSite
			Title  string
			Status int
		}{site, title, status})
		if err != nil {
			c.String(status, "%s", title)
			return
		}
		c.Data(status, "text/html; charset=utf-8", data.Bytes())
		return
	}
	p := publicPage{publicSite: site, Title: title + " | " + site.Name, Description: site.Name + " · " + title, Kind: "private"}
	body, ok := p.render(index)
	if !ok {
		c.String(http.StatusServiceUnavailable, "%s", pages.App["/503"])
		return
	}
	c.Data(status, "text/html; charset=utf-8", body)
}
