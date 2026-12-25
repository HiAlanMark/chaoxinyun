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
	if notes := publicChannelNotes(id); len(notes) > 0 {
		chapter.Sections = append(chapter.Sections, guideSection{
			ID:    "channel-notes",
			Title: "通道能力与参数差异",
			Body:  "模型 ID 与通道相互独立。推荐在控制台创建 API Key 时直接绑定目标通道，业务代码即可零改动使用厂商官方最新 SDK 与标准模型 ID（不绑定单通道时网关将根据请求规格在您可见的通道中自动匹配）。",
			Table: append([][]string{{"通道", "支持规格与限制", "API Key 绑定与调用建议"}}, notes...),
		})
	}
	if len(params.Links) > 0 {
		chapter.Sections = append(chapter.Sections, params)
		if len(results.Links) > 0 {
			chapter.Sections = append(chapter.Sections, results)
		}
	}
	return chapter
}

func publicChannelNotes(id string) [][]string {
	lower := strings.ToLower(strings.TrimSpace(id))
	switch {
	case lower == "wan3.0-video" || lower == "wan3.0-video-prime" || lower == "wan3.0":
		rows := [][]string{
			{"通道 #3（高速优选通道）", "支持 480P / 720P / 1080P、4–30 秒及 16:9、9:16、4:3、3:4、1:1、adaptive 画幅，支持 data:image Base64 内联图与 HTTPS callback_url；不支持 21:9 画幅。", "常规画幅可将 API Key 绑定通道 #3 或使用自动匹配。"},
			{"通道 #8（超宽画幅通道）", "支持 480P / 720P / 1080P，额外支持 21:9 超宽画幅与最多 20 个多模态参考（10 图、5 视频、5 音频）。", "需要 21:9 画幅时可将 API Key 绑定通道 #8（自动匹配 Key 在请求 21:9 时也会自动命中 #8）。"},
		}
		if lower != "wan3.0-video-prime" {
			rows = append(rows, []string{"通道 #10（标准扩展通道）", "支持 480P / 720P / 1080P、2–30 秒、21:9 与 adaptive 画幅。", "可在控制台将 API Key 绑定通道 #10 锁定使用。"})
		}
		return rows
	case lower == "wan2.7" || lower == "wan2.7-t2v" || lower == "wan2.7-i2v" || strings.HasPrefix(lower, "happyhorse-"):
		return [][]string{
			{"通道 #3（高速优选通道）", "完整兼容百炼官方 /api/v1/services/aigc/video-generation/video-synthesis 与 image2video/video-synthesis（文生 wan2.7-t2v、图生 wan2.7-i2v），支持 720P / 1080P、4–15 秒、data:image Base64 内联图与 HTTPS callback_url。", "直接将百炼 dashscope SDK 的 base_http_api_url 指向 https://chaoxinyun.com/api/v1 免改代码调用。"},
		}
	case lower == "doubao-seedance-2.0-lite" || lower == "seedance-2.0-lite":
		return [][]string{
			{"通道 #3（高速优选通道）", "完整支持火山方舟官方 POST /api/v3/contents/generations/tasks，分辨率 480P / 720P / 1080P，时长 4–15 秒，支持 data:image Base64 内联图、vid_oss_ 素材编号与 HTTPS callback_url。", "直接使用火山方舟官方 SDK（base_url 指向 /api/v3）与模型 ID doubao-seedance-2.0-lite 调用。"},
		}
	case lower == "doubao-seedance-2.5" || lower == "doubao-seedance-2-5-260628" || lower == "seedance-2-5" || lower == "tcs-seedance-2.5":
		return [][]string{
			{"通道 #11（官方全规格通道）", "原生方舟 v3 链路，支持 480P / 720P / 1080P / 4K、4–30 秒（含自动时长 -1）、MP4 / MOV 输出、ratio: adaptive、return_last_frame、camera_fixed、data:image Base64 内联图与 HTTPS callback_url。", "使用 4K / MOV / adaptive / 首尾帧全规格时，将 API Key 绑定通道 #11。"},
			{"通道 #9（标准视频通道）", "支持 480P / 720P / 1080P / 4K、4–30 秒、固定画幅比例（16:9、9:16 等）与 MP4 输出；不支持 ratio: adaptive、MOV 与 return_last_frame。", "常规固定画幅 MP4 生成可将 API Key 绑定通道 #9；误传不支持参数时网关在预扣费前拦截提示。"},
			{"通道 #6（专线兼容通道）", "支持 480P / 720P / 1080P / 4K、5–30 秒与 MP4 输出；不支持 4 秒时长、自动时长 -1 与 MOV 输出。", "跑 5–30 秒标准 MP4 任务时可将 API Key 绑定通道 #6。"},
		}
	case strings.Contains(lower, "seedance"):
		rows := [][]string{
			{"通道 #11（官方全规格通道）", "原生方舟 v3 链路，完整支持 ratio: adaptive、return_last_frame、camera_fixed、frames_per_second、data:image Base64 内联图与 HTTPS callback_url。", "推荐在控制台将 API Key 绑定通道 #11。"},
		}
		if lower == "doubao-seedance-2.0" || lower == "doubao-seedance-2-0-260128" || lower == "seedance-2-0" {
			rows = append(rows, []string{"通道 #9（标准视频通道）", "支持 480P / 720P / 1080P / 4K、4–15 秒、固定画幅与 MP4 输出；不支持 adaptive 与 return_last_frame。", "固定画幅 MP4 生成可将 API Key 绑定通道 #9。"})
		}
		return rows
	case lower == "minimax-h3" || lower == "minimax-h3-fast":
		return [][]string{
			{"通道 #5（标准视频通道）", "完整兼容 MiniMax 官方 /v2/video_generation 与 /v1/video_generation（含 data:image Base64 内联参考图与 HTTPS callback_url）；当前开放 768P 分辨率与 5–15 秒时长，暂不支持 2K 分辨率与 4 秒时长（MiniMax-H3-Fast 支持 16:9 / 9:16 与 seed，15 秒按 14 秒优惠计费）；参考图前 5 张免输入费（第 6–9 张按张计费），参考视频按秒计入输入时长。", "传入不支持规格会在预扣费前直接拒绝（HTTP 400，零扣费）；传参考视频建议优先使用素材编号以按实测秒数预扣。"},
		}
	case lower == "qwen-image-3.0" || lower == "qwen-image-2.0-pro" || lower == "qwen-image-2.0" || lower == "wan2.7-image":
		return [][]string{
			{"通道 #3（高速优选通道）", "支持百炼官方同步接口 /api/v1/services/aigc/multimodal-generation/generation（wan2.7-image 另支持异步接口与 callback_url），分辨率 1K / 2K / 4K，单次 n=1–4 张；参考图支持 HTTPS URL、data:image Base64 内联（≤10 MiB）与 img_oss_ 素材编号。", "直接使用百炼官方 dashscope SDK 或 HTTP POST 调用。"},
		}
	case lower == "happywan" || lower == "happywan-prime":
		return [][]string{
			{"通道 #2（官方原生通道）", "原生百炼视频链路，支持 2–45 秒、data:image Base64 内联图、HTTPS callback_url 及编辑模式（duration: -1、ratio: adaptive）；happywan-prime 额外支持 4K 与 4K HDR（4K 仅支持 MP4）。", "直接使用百炼官方 dashscope SDK（base_http_api_url 指向 /api/v1）调用。"},
		}
	default:
		return nil
	}
}
