package router

import (
	"math"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
)

type modelListing struct {
	Vendor, Summary, Endpoints, Groups, Price string
}

// These are anonymous reference prices, calculated using the same cheapest
// published group as the pricing page. Never flatten tiered or plugin billing.
func publicPrice(m model.Pricing, ratios map[string]float64, rate float64) string {
	if m.BillingExpr != "" || m.BillingMode == "tiered_expr" || m.BillingUsageSchema != nil || len(m.BillingPluginVariants) > 0 {
		return "按模型计费规则结算"
	}
	if rate <= 0 || math.IsNaN(rate) || math.IsInf(rate, 0) {
		return ""
	}
	ratio := math.Inf(1)
	for _, g := range m.EnableGroup {
		if v, ok := ratios[g]; ok && v >= 0 && v < ratio {
			ratio = v
		}
	}
	if math.IsInf(ratio, 1) {
		ratio = 1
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

func publicListings(entries []model.Pricing, path string, listed []string) map[string]modelListing {
	vendors := map[int]string{}
	for _, vendor := range model.GetVendors() {
		vendors[vendor.ID] = vendor.Name
	}
	ratios := ratio_setting.GetGroupRatioCopy()
	common.OptionMapRWMutex.RLock()
	rate := operation_setting.USDExchangeRate
	common.OptionMapRWMutex.RUnlock()
	data := make(map[string]modelListing)
	modelID, detail := strings.CutPrefix(path, "/pricing/")
	for _, m := range entries {
		if detail {
			if modelID != m.ModelName || !publicModelID(modelID) {
				continue
			}
		} else if _, ok := slices.BinarySearch(listed, m.ModelName); !ok {
			continue
		}
		var endpoints []string
		for _, v := range m.SupportedEndpointTypes {
			endpoints = append(endpoints, string(v))
		}
		vendor := vendors[m.VendorID]
		summary := m.Description
		if m.ModelName == "qwen3-0.6b-local" {
			if vendor == "" {
				vendor = "阿里巴巴"
			}
			if summary == "" {
				summary = "轻量级对话模型，适合短文本问答、内容摘要和接口调试。"
			}
		}
		if len(summary) > 600 {
			summary = string([]rune(summary)[:min(200, len([]rune(summary)))]) + "…"
		}
		data[m.ModelName] = modelListing{
			Vendor: vendor, Summary: summary, Endpoints: strings.Join(endpoints, "、"),
			Groups: strings.Join(m.EnableGroup, "、"), Price: publicPrice(m, ratios, rate),
		}
	}
	return data
}
