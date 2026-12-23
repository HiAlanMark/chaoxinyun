// Public HTML for the 超信云 distribution. The same document is returned to
// visitors and crawlers. It never includes a user-specific model or session.
package router

import (
	"bytes"
	_ "embed"
	"encoding/xml"
	"fmt"
	"github.com/QuantumNous/new-api/model"
	"html/template"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
)

//go:embed chaoxinyun.gohtml
var publicHTML string

var publicTemplates = template.Must(template.New("public").Funcs(template.FuncMap{
	"pathID":      url.PathEscape,
	"modelFormat": publicModelFormat,
}).Parse(publicHTML))

type publicSite struct {
	MediaRates                     model.MediaRates
	Name, Origin, Logo             string
	Enabled, Home, Pricing, Signup bool
	Models                         []string
	Catalog                        map[string]modelListing
}

func (s publicSite) StoragePrices() map[string]string {
	p := s.MediaRates
	if p.Storage == 0 {
		p = model.DefaultMediaRates()
	}
	unit := func(fen int64) string { return fmt.Sprintf("¥%d.%02d", fen/100, fen%100) }
	return map[string]string{"Storage": unit(p.Storage), "Month": unit(100 * p.Storage), "Year": unit(1200 * p.Storage), "OffPeak": unit(p.OffPeak), "Peak": unit(p.Peak)}
}

type publicPage struct {
	publicSite
	Chapter                                    *guideArticle
	Kind, Title, Description, Canonical, Model string
	Schema                                     map[string]any
}

// Preserve custom names and uploaded logos, including in pre-rendered pages.
func (s publicSite) HasWordmark() bool {
	if s.Name != "超信云" {
		return false
	}
	switch s.Logo {
	case "", "/logo.png", "/cxy/logo.png", "/cxy/mark.svg", "/cxy/mark.svg?v=2", "/cxy/brand.svg":
		return true
	default:
		return false
	}
}

func (s publicSite) ShareLogo() string {
	if s.Logo == "" || s.Origin == "" {
		return ""
	}
	base, err := url.Parse(s.Origin)
	if err != nil {
		return ""
	}
	logo, err := base.Parse(s.Logo)
	if err != nil || (logo.Scheme != "http" && logo.Scheme != "https") || logo.Hostname() == "" || logo.User != nil {
		return ""
	}
	return logo.String()
}

// Retain the upstream project icons in the source. When serving this site's
// identity, browsers probing the conventional root paths get its icons too.
func useSiteIcons(c *gin.Context) {
	switch c.Request.URL.Path {
	case "/favicon.ico", "/apple-touch-icon.png", "/logo.png":
		common.OptionMapRWMutex.RLock()
		site := publicSite{Name: common.SystemName, Logo: common.Logo}
		common.OptionMapRWMutex.RUnlock()
		if site.HasWordmark() {
			c.Request.URL.Path = "/cxy" + c.Request.URL.Path
		}
	}
}

// A configured site URL, never the request's Host or forwarding headers,
// determines the canonical site. Deployment is at the domain root.
func publicOrigin(address string) string {
	u, err := url.Parse(strings.TrimSpace(address))
	if err != nil || u == nil || u.Hostname() == "" || u.User != nil ||
		(u.Scheme != "https" && u.Scheme != "http") || u.RawQuery != "" ||
		u.Fragment != "" || (u.Path != "" && u.Path != "/") ||
		strings.ContainsAny(u.Host, "\"'<>\\\r\n\t ") {
		return ""
	}
	return u.Scheme + "://" + strings.ToLower(u.Host)
}

// Omit ambiguous path segments and oversized names from public permalinks.
// The existing API and logged-in catalog continue to support their full IDs.
func publicModelID(id string) bool {
	return id != "" && id != "." && id != ".." && len(id) <= 200 && utf8.ValidString(id) &&
		!strings.ContainsAny(id, "/\\?#%") && strings.IndexFunc(id, unicode.IsControl) == -1
}

// Namespaced model IDs are one URL component (the slash is encoded as %2F).
// Keep the stricter single-segment validation for plugin and auth routes.
func publicPricingID(id string) bool {
	if len(id) > 200 {
		return false
	}
	for _, part := range strings.Split(id, "/") {
		if !publicModelID(part) {
			return false
		}
	}
	return true
}

func publicSiteFor(path string) publicSite {
	common.OptionMapRWMutex.RLock()
	site := publicSite{
		Name:    common.SystemName,
		Logo:    common.Logo,
		Origin:  publicOrigin(system_setting.ServerAddress),
		Enabled: constant.Setup && !operation_setting.SelfUseModeEnabled,
		Home:    strings.TrimSpace(common.OptionMap["HomePageContent"]) == "",
		Signup:  common.RegisterEnabled && common.PasswordRegisterEnabled,
	}
	common.OptionMapRWMutex.RUnlock()
	site.Pricing = site.Enabled && middleware.HeaderNavIsPublic("pricing")
	modelGuide := strings.HasPrefix(path, modelGuidePrefix)
	if site.Pricing && (path == "/" || path == "/pricing" || strings.HasPrefix(path, "/pricing/") || path == "/sitemap.xml" || path == "/market" || path == "/guide/models" || modelGuide) {
		public := controller.PublicPricing()
		for _, m := range public {
			name := m.ModelName
			if publicPricingID(name) {
				site.Models = append(site.Models, name)
			}
		}
		slices.Sort(site.Models)
		site.Models = slices.Compact(site.Models)
		if modelGuide {
			site.Catalog = modelGuideListing(public, strings.TrimPrefix(path, modelGuidePrefix))
		} else if path == "/market" || path == "/pricing" || strings.HasPrefix(path, "/pricing/") {
			site.Catalog = publicListings(public, path, site.Models[:min(len(site.Models), 120)])
		}
	}
	return site
}

func (s publicSite) page(path string) (publicPage, bool) {
	p := publicPage{publicSite: s}
	if !s.Enabled {
		return p, false
	}
	key := path
	switch {
	case path == "/" && s.Home:
		p.Kind = "home"
	case path == "/about" || path == "/servers" || path == "/cdn" || path == "/storage" || path == "/market":
		p.Kind = path[1:]
	case strings.HasPrefix(path, modelGuidePrefix) && s.Pricing:
		p.Model = strings.TrimPrefix(path, modelGuidePrefix)
		if _, ok := slices.BinarySearch(s.Models, p.Model); !ok || !publicPricingID(p.Model) || p.Model == ":model" {
			return p, false
		}
		path = modelGuidePrefix + url.PathEscape(p.Model)
		p.Chapter = modelGuideChapter(p.Model, s.Catalog[p.Model])
		p.Kind = "guide"
	case path == "/guide" || strings.HasPrefix(path, "/guide/"):
		p.Chapter = findChapter(path)
		if p.Chapter == nil {
			return p, false
		}
		p.Kind = "guide"
	case path == "/pricing" && s.Pricing:
		p.Kind = "pricing"
	case strings.HasPrefix(path, "/pricing/") && s.Pricing:
		p.Model = strings.TrimPrefix(path, "/pricing/")
		if _, ok := slices.BinarySearch(s.Models, p.Model); !ok {
			return p, false
		}
		path = "/pricing/" + url.PathEscape(p.Model)
		key = "/pricing/:model"
		p.Kind = "model"
	default:
		return p, false
	}
	details := publicDetails(key, s.Name, p.Model)
	if p.Chapter != nil && path != "/guide" {
		details = pageDetails{Title: p.Chapter.Title + " · API 文档 | " + s.Name, Description: p.Chapter.Summary, Type: "TechArticle"}
	}
	p.Title, p.Description = details.Title, details.Description
	kind := details.Type
	if s.Origin != "" {
		p.Canonical = s.Origin + path
		p.Schema = map[string]any{"@context": "https://schema.org", "@type": kind,
			"name": p.Title, "url": p.Canonical, "inLanguage": "zh-CN", "description": p.Description}
		if kind == "AboutPage" {
			p.Schema["mainEntity"] = map[string]string{"@type": "Organization", "name": "浙江超信云计算有限公司", "url": s.Origin + "/", "alternateName": s.Name}
		}
		if kind == "TechArticle" {
			p.Schema["headline"] = p.Chapter.Title
			p.Schema["articleSection"] = p.Chapter.Group
		}
		if kind == "WebSite" {
			p.Schema["name"] = s.Name
			if s.HasWordmark() {
				p.Schema["alternateName"] = "CHAO XIN YUN"
				p.Schema["image"] = s.Origin + "/cxy/og.png"
			}
		} else {
			p.Schema["isPartOf"] = map[string]string{"@type": "WebSite", "name": s.Name, "url": s.Origin + "/"}
		}
	}
	if p.Kind == "home" && len(p.Models) > 6 {
		p.Models = p.Models[:6]
	}
	if len(p.Models) > 120 {
		p.Models = p.Models[:120]
	}
	return p, true
}

type sitemapURL struct {
	Location string `xml:"loc"`
}

func (s publicSite) sitemap() []byte {
	var doc bytes.Buffer
	doc.WriteString(xml.Header)
	doc.WriteString(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`)
	add := func(path string) {
		loc := s.Origin + path
		if len(loc) > 2048 {
			return
		}
		enc := xml.NewEncoder(&doc)
		_ = enc.EncodeElement(sitemapURL{loc}, xml.StartElement{Name: xml.Name{Local: "url"}})
	}
	if s.Enabled && s.Origin != "" {
		if s.Home {
			add("/")
		}
		add("/market")
		add("/about")
		add("/servers")
		add("/cdn")
		add("/storage")
		for _, article := range guideArticles {
			add(article.URL())
		}
		if s.Pricing {
			add("/pricing")
			for i, name := range s.Models {
				if 2*i+2 > 50000-7-len(guideArticles) || doc.Len() > 48<<20 {
					break
				}
				add("/pricing/" + url.PathEscape(name))
				if publicPricingID(name) && name != ":model" {
					add(modelGuidePrefix + url.PathEscape(name))
				}
			}
		}
	}
	doc.WriteString("</urlset>")
	return doc.Bytes()
}

func (p publicPage) render(index []byte) ([]byte, bool) {
	start := []byte("<!--cxy-head-start-->")
	end := []byte("<!--cxy-head-end-->")
	root := []byte(`<div id="root" translate="no" class="notranslate">`)
	before, rest, ok := bytes.Cut(index, start)
	if !ok {
		return nil, false
	}
	_, rest, ok = bytes.Cut(rest, end)
	if !ok {
		return nil, false
	}
	middle, after, ok := bytes.Cut(rest, root)
	if !ok {
		return nil, false
	}
	var b bytes.Buffer
	b.Grow(len(index) + 7500)
	b.Write(before)
	b.Write(start)
	if err := publicTemplates.ExecuteTemplate(&b, "head", p); err != nil {
		return nil, false
	}
	b.Write(end)
	b.Write(middle)
	b.Write(root)
	if p.Kind != "private" {
		b.WriteString("<!--cxy-body-start-->")
		if err := publicTemplates.ExecuteTemplate(&b, "body", p); err != nil {
			return nil, false
		}
		b.WriteString("<!--cxy-body-end-->")
	}
	b.Write(after)
	return b.Bytes(), true
}

func servePublicDocument(c *gin.Context, index []byte) bool {
	if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		return false
	}
	path := documentPath(c.Request.URL.Path)
	switch path {
	case "/", "/market", "/about", "/cdn", "/storage", "/servers", "/guide", "/pricing", "/robots.txt", "/sitemap.xml":
	default:
		if !strings.HasPrefix(path, "/pricing/") && !strings.HasPrefix(path, "/guide/") {
			return false
		}
	}
	site := publicSiteFor(path)
	if path == "/storage" && site.Enabled {
		prices, err := model.MediaPrices(model.DB)
		if err != nil {
			c.Header("Cache-Control", "no-store")
			c.String(http.StatusServiceUnavailable, "%s", pages.App["/503"])
			return true
		}
		site.MediaRates = prices
	}
	switch path {
	case "/robots.txt":
		body := "User-agent: *\nAllow: /\n"
		if site.Enabled && site.Origin != "" {
			body += "Sitemap: " + site.Origin + "/sitemap.xml\n"
		}
		c.Data(http.StatusOK, "text/plain; charset=utf-8", []byte(body))
	case "/sitemap.xml":
		c.Data(http.StatusOK, "application/xml; charset=utf-8", site.sitemap())
	default:
		page, ok := site.page(path)
		if !ok {
			return false
		}
		document, ok := anonymousPages.document(path, page, index)
		if !ok {
			c.Header("X-Robots-Tag", "noindex, nofollow")
			c.String(http.StatusServiceUnavailable, "%s", pages.App["/503"])
			return true
		}
		document.serve(c)
	}
	return true
}
