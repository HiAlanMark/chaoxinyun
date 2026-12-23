package router

import (
	_ "embed"
	"net/url"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
)

const modelGuidePrefix = "/guide/models/"

//go:embed cxy_model_guides.json
var guideFlowData []byte

type guideFlow struct {
	Summary string     `json:"summary"`
	Fields  []string   `json:"fields"`
	Links   [][]string `json:"links"`
}

var modelGuideFlows = func() map[string]guideFlow {
	var flows map[string]guideFlow
	if err := common.Unmarshal(guideFlowData, &flows); err != nil {
		panic(err)
	}
	return flows
}()

// Only publish endpoints whose method and path match a documented operation.
// Never place raw channel overrides or a user's session data in cached HTML.
func modelGuideAPIs(item model.Pricing, endpoints map[string]common.EndpointInfo) []string {
	var slugs []string
	for _, kind := range item.SupportedEndpointTypes {
		ep, ok := endpoints[string(kind)]
		if !ok || ep.Method != "" && ep.Method != "POST" {
			continue
		}
		for _, doc := range guideArticles {
			if doc.Method == "POST" && ep.Path == doc.Path && !slices.Contains(slugs, doc.Slug) {
				slugs = append(slugs, doc.Slug)
				break
			}
		}
	}
	if i := slices.Index(slugs, "responses"); i >= 0 && i < len(slugs)-1 {
		slugs = append(slices.Delete(slugs, i, i+1), "responses")
	}
	return slugs
}

func modelGuideListing(items []model.Pricing, id string) map[string]modelListing {
	if !publicPricingID(id) {
		return nil
	}
	for _, item := range items {
		if item.ModelName == id {
			return map[string]modelListing{id: {GuideAPIs: modelGuideAPIs(item, model.GetSupportedEndpointMap())}}
		}
	}
	return nil
}

func modelGuideChapter(id string, listing modelListing) *guideArticle {
	encoded := url.PathEscape(id)
	chapter := &guideArticle{Title: id + " 接入指南", Group: "模型文档", Slug: "models/" + encoded,
		Summary: "查看 " + id + " 的可用接口、请求参数、调用示例和结果获取方式。"}
	endpoints := guideSection{ID: "endpoints", Title: "可用接口", Body: "模型 ID 为 " + id + "。请在服务端设置 OPENAI_API_KEY，使用同一把密钥核对模型权限。",
		Links: [][]string{{"按模型查 API", "/guide/models"}, {"详情与定价", "/pricing/" + encoded}, {"查询可用模型", "/guide/list-models"}}}
	if summary := publicModelFormat(id); summary != "" {
		endpoints.Body += " 输出规格为 " + summary + "。"
	}
	params := guideSection{ID: "parameters", Title: "参数说明"}
	results := guideSection{ID: "results", Title: "获取结果"}
	for _, slug := range listing.GuideAPIs {
		api := findChapter("/guide/" + slug)
		if api == nil || api.Method != "POST" {
			continue
		}
		path := strings.ReplaceAll(api.Path, "{model}", encoded)
		endpoints.Links = append(endpoints.Links, []string{api.Method + " " + path + " · " + api.Title, api.URL()})
		params.Links = append(params.Links, []string{api.Title + "参数", api.URL() + "#fields"})
		flow := modelGuideFlows[slug]
		if flow.Summary != "" {
			results.Body += api.Title + "。" + flow.Summary + " "
		}
		for _, link := range flow.Links {
			// The shared Responses guide also serves text and image models.
			if slug == "responses" && (link[0] == "assets" || link[0] == "asset-info" || link[0] == "video-assets" || link[0] == "video-asset-info" || link[1] == "video-reference") {
				if !slices.Contains(listing.GuideAPIs, "videos") || link[1] != "video-reference" {
					continue
				}
			}
			href := "/guide/" + link[0]
			if link[1] != "" {
				href += "#" + link[1]
			}
			results.Links = append(results.Links, []string{link[2], href})
		}
	}
	chapter.Sections = []guideSection{endpoints}
	if len(params.Links) > 0 {
		chapter.Sections = append(chapter.Sections, params)
		if len(results.Links) > 0 {
			chapter.Sections = append(chapter.Sections, results)
		}
	}
	return chapter
}
