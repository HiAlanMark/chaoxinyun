package router

import (
	_ "embed"
	"math"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/operation_setting"
)

type modelListing struct {
	Vendor, Summary, Endpoints, Price string
	GuideAPIs                         []string `json:",omitempty"`
}

// The interactive catalogue imports the same data. Only look up formats for
// an already visible model, never use this file as a list of enabled routes.
//
//go:embed cxy_formats.json
var publicFormatData []byte

func (m modelListing) CanChat() bool { return slices.Contains(m.GuideAPIs, "chat") }

var formatByModel = func() map[string]string {
	var groups []struct {
		Models     []string `json:"models"`
		Levels     []string `json:"levels"`
		Seconds    []int    `json:"seconds"`
		Formats    []string `json:"formats"`
		MaxOutputs int      `json:"maxOutputs"`
	}
	if err := common.Unmarshal(publicFormatData, &groups); err != nil {
		panic(err)
	}
	specs := make(map[string]string)
	for _, group := range groups {
		count := "1–" + strconv.Itoa(group.MaxOutputs) + " 张"
		if len(group.Seconds) == 2 {
			count = strconv.Itoa(group.Seconds[0]) + "–" + strconv.Itoa(group.Seconds[1]) + " 秒"
		}
		brief := strings.Join(group.Levels, "、") + " · " + count + " · " + strings.Join(group.Formats, " / ")
		for _, m := range group.Models {
			specs[strings.ToLower(m)] = brief
		}
	}
	return specs
}()

func publicModelFormat(id string) string {
	if s, ok := formatByModel[strings.ToLower(id)]; ok {
		return s
	}
	return formatByModel[strings.ToLower(model.CanonicalPublicModelID(id, false))]
}

// The shared HTML cache must never include a signed-in viewer’s price.
func publicPrice(m model.Pricing, ratios map[string]float64, rate float64) string {
	for _, offer := range m.Channels {
		if !offer.Configured {
			continue
		}
		if len(m.Channels) != 1 {
			return "选择通道查看实付价"
		}
		m = offer.Price
		ratios = map[string]float64{"default": offer.Ratio}
		break
	}
	if !slices.Contains(m.EnableGroup, "default") && !slices.Contains(m.EnableGroup, "all") {
		return ""
	}
	ratio, ok := ratios["default"]
	if !ok || ratio < 0 || math.IsNaN(ratio) || math.IsInf(ratio, 0) {
		return ""
	}
	if m.BillingExpr != "" || m.BillingMode == "tiered_expr" || m.BillingUsageSchema != nil || len(m.BillingPluginVariants) > 0 {
		return "按模型计费规则结算"
	}
	if rate <= 0 || math.IsNaN(rate) || math.IsInf(rate, 0) {
		return ""
	}
	money := func(v float64) string {
		n := v * ratio * rate
		if n > 0 && n < 0.000001 {
			return "低于 ¥0.000001"
		}
		return "¥" + strings.TrimRight(strings.TrimRight(strconv.FormatFloat(n, 'f', 6, 64), "0"), ".")
	}
	switch m.QuotaType {
	case 0:
		if m.ModelRatio >= 0 && m.CompletionRatio >= 0 {
			base := m.ModelRatio * 2
			return "输入 " + money(base) + "，输出 " + money(base*m.CompletionRatio) + " / 百万 Token"
		}
	case 1:
		if m.ModelPrice >= 0 {
			return money(m.ModelPrice) + " / 次"
		}
	}
	return ""
}

func inferPublicVendorName(modelName string) string {
	lower := strings.ToLower(strings.TrimSpace(modelName))
	switch {
	case strings.HasPrefix(lower, "wonder"):
		return "阿里云万镜一刻"
	case strings.HasPrefix(lower, "happywan"), strings.HasPrefix(lower, "happyhorse"), strings.HasPrefix(lower, "wan"):
		return "Alibaba Cloud"
	case strings.HasPrefix(lower, "minimax"), strings.HasPrefix(lower, "speech-"):
		return "MiniMax"
	case strings.Contains(lower, "seedance"), strings.Contains(lower, "doubao"):
		return "ByteDance"
	case strings.Contains(lower, "kling"):
		return "Kling AI"
	case strings.Contains(lower, "qwen"), strings.Contains(lower, "qwq"):
		return "Qwen"
	case strings.Contains(lower, "deepseek"):
		return "DeepSeek"
	case strings.Contains(lower, "claude"), strings.Contains(lower, "anthropic"):
		return "Anthropic"
	case strings.Contains(lower, "gemini"), strings.Contains(lower, "imagen"), strings.Contains(lower, "veo"), strings.Contains(lower, "nano-banana"):
		return "Google"
	case strings.Contains(lower, "kimi"), strings.Contains(lower, "moonshot"):
		return "Moonshot AI"
	case strings.HasPrefix(lower, "glm"), strings.HasPrefix(lower, "zai-org/glm"), strings.Contains(lower, "zhipu"):
		return "Z.ai"
	case strings.Contains(lower, "gpt"), strings.Contains(lower, "dall-e"), strings.Contains(lower, "whisper"), strings.HasPrefix(lower, "tts-"), strings.HasPrefix(lower, "text-embedding"), strings.HasPrefix(lower, "o1"), strings.HasPrefix(lower, "o3"), strings.HasPrefix(lower, "o4"):
		return "OpenAI"
	default:
		return ""
	}
}

func publicListings(entries []model.Pricing, path string, listed []string) map[string]modelListing {
	vendors := map[int]string{}
	for _, vendor := range model.GetVendors() {
		vendors[vendor.ID] = vendor.Name
	}
	_, ratios := service.PricingGroupRatios("", service.GetUserUsableGroups(""))
	common.OptionMapRWMutex.RLock()
	rate := operation_setting.USDExchangeRate
	common.OptionMapRWMutex.RUnlock()
	book, priceErr := model.ChannelPrices()
	data := make(map[string]modelListing)
	modelID, detail := strings.CutPrefix(path, "/pricing/")
	for _, m := range entries {
		if detail {
			if modelID != m.ModelName || !publicPricingID(modelID) {
				continue
			}
		} else if _, ok := slices.BinarySearch(listed, m.ModelName); !ok {
			continue
		}
		var endpoints []string
		for _, v := range m.SupportedEndpointTypes {
			endpoints = append(endpoints, string(v))
		}
		vendor := strings.TrimSpace(vendors[m.VendorID])
		if vendor == "" {
			vendor = inferPublicVendorName(m.ModelName)
		}
		summary := m.Description
		if len(summary) > 600 {
			summary = string([]rune(summary)[:min(200, len([]rune(summary)))]) + "…"
		}
		var guides []string
		if detail {
			guides = modelGuideAPIs(m, model.GetSupportedEndpointMap())
		}
		var price string
		if priceErr == nil {
			if _, ok := ratios["default"]; ok && len(book.Rules) > 0 {
				m.Channels = m.Offers(book, "default", ratios, ratios["default"])
			}
			price = publicPrice(m, ratios, rate)
		}
		data[m.ModelName] = modelListing{
			GuideAPIs: guides,
			Vendor:    vendor, Summary: summary, Endpoints: strings.Join(endpoints, "、"),
			Price: price,
		}
	}
	return data
}
