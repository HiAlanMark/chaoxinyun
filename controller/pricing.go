package controller

import (
	"cmp"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/gin-gonic/gin"
)

func filterPricingByUsableGroups(pricing []model.Pricing, usableGroup map[string]string) []model.Pricing {
	if len(pricing) == 0 {
		return pricing
	}
	if len(usableGroup) == 0 {
		return []model.Pricing{}
	}

	filtered := make([]model.Pricing, 0, len(pricing))
	for _, item := range pricing {
		// The pricing cache is shared by all viewers.
		groups := make([]string, 0, len(item.EnableGroup))
		for _, group := range item.EnableGroup {
			if _, ok := usableGroup[group]; ok || group == "all" {
				groups = append(groups, group)
			}
		}
		if len(groups) > 0 {
			item.EnableGroup = groups
			filtered = append(filtered, item)
		}
	}
	return filtered
}

func servesTaskGroup(p model.Pricing, provider, group string) bool {
	return slices.Contains(p.TaskProviders[group], provider) || slices.Contains(p.TaskProviders["all"], provider)
}

// Provider-specific task rates are valid without a model-wide price. Only
// include an override in /v1/models if an enabled channel can actually use it.
func pricedTaskModels(rows []model.Pricing, groups []string) map[string]bool {
	result := make(map[string]bool)
	for _, p := range rows {
		for _, v := range p.BillingPluginVariants {
			if v.BillingExpr != "" && slices.ContainsFunc(groups, func(g string) bool {
				return servesTaskGroup(p, v.PluginKey, g)
			}) {
				result[p.ModelName] = true
				break
			}
		}
	}
	return result
}

// The registry can contain many implementations of the same model. Show a
// viewer only the implementations actually routed for their account. The
// administration view keeps the complete registry via model.GetPricing.
func customerPricing(pricing []model.Pricing, usable map[string]string, viewer string) []model.Pricing {
	viewer = strings.TrimSpace(viewer)
	if viewer == "" || viewer == "auto" {
		viewer = "default"
	}
	_, viewerUsable := usable[viewer]
	_, defaultUsable := usable["default"]
	canInheritDefault := viewer != "default" && viewerUsable && defaultUsable && !setting.IsRestrictedGroup(viewer)

	book, _ := model.ChannelPrices()
	rows := filterPricingByUsableGroups(pricing, usable)
	if book != nil && len(book.Rules) > 0 {
		visible := make([]model.Pricing, 0, len(rows))
		for _, row := range rows {
			if len(row.Bindings) == 0 || slices.ContainsFunc(row.Bindings, func(b model.PricingBinding) bool {
				_, ok := usable[b.Group]
				return (ok || b.Group == "all") && book.AllowsGroupModel(b.ID, viewer, row.ModelName)
			}) {
				visible = append(visible, row)
			}
		}
		rows = visible
	}
	for i := range rows {
		p := &rows[i]
		if viewerUsable && !slices.Contains(p.EnableGroup, viewer) && !slices.Contains(p.EnableGroup, "all") {
			if canInheritDefault || slices.Contains(p.EnableGroup, viewer) {
				p.EnableGroup = append(slices.Clone(p.EnableGroup), viewer)
			}
		}
		if len(p.TaskProviders) == 0 || len(p.BillingPluginVariants) == 0 {
			continue
		}
		active := make([]model.PricingPluginVariant, 0, len(p.BillingPluginVariants))
		for _, variant := range p.BillingPluginVariants {
			if servesTaskGroup(*p, variant.PluginKey, viewer) {
				active = append(active, variant)
			}
		}
		inheritedDefaultRoute := false
		if len(active) == 0 && canInheritDefault {
			for _, variant := range p.BillingPluginVariants {
				if servesTaskGroup(*p, variant.PluginKey, "default") {
					active = append(active, variant)
				}
			}
			inheritedDefaultRoute = len(active) > 0
		}
		ordinaryAllowed := p.OrdinaryGroups[viewer] || p.OrdinaryGroups["all"] ||
			(canInheritDefault && (inheritedDefaultRoute || len(p.TaskProviders[viewer]) == 0) && p.OrdinaryGroups["default"])
		p.OrdinaryPricing = p.OrdinaryPricing && ordinaryAllowed
		if p.OrdinaryPricing {
			p.BillingPluginVariants = active
			continue
		}
		if len(active) == 0 {
			p.BillingPluginVariants = nil
			p.BillingMode, p.BillingExpr = "tiered_expr", ""
			p.BillingUsageSchema, p.BillingUsageExamples = nil, nil
			continue
		}
		// A failover route with exactly the same formula is not an
		// additional customer price. Leave differing variants distinct.
		if len(active) == 1 || (active[0].BillingExpr != "" && !slices.ContainsFunc(active[1:], func(other model.PricingPluginVariant) bool {
			return other.BillingMode != active[0].BillingMode || other.BillingExpr != active[0].BillingExpr
		})) {
			v := active[0]
			p.BillingMode, p.BillingExpr = v.BillingMode, v.BillingExpr
			p.BillingUsageSchema, p.BillingUsageExamples = v.BillingUsageSchema, v.BillingUsageExamples
			p.BillingPluginVariants = nil
		} else {
			p.BillingPluginVariants = active
		}
	}
	return rows
}

// PublicPricing is also the sole input to anonymous HTML. Keep the same
// usable-group filter as the anonymous pricing API and never read sessions.
func PublicPricing() []model.Pricing {
	return customerPricing(model.GetPricing(), service.GetUserUsableGroups(""), "default")
}

func GetPricing(c *gin.Context) {
	userGroup := common.GetContextKeyString(c, constant.ContextKeyUserGroup)
	usableGroup := service.GetUserUsableGroups(userGroup)
	pricingGroup, groupRatio := service.PricingGroupRatios(userGroup, usableGroup)
	source := model.GetPricing()
	pricing := customerPricing(source, usableGroup, pricingGroup)
	if _, ok := groupRatio[pricingGroup]; ok {
		book, err := model.ChannelPrices()
		if err != nil {
			common.ApiError(c, err)
			return
		}
		index := make(map[string]*model.Pricing, len(source))
		for i := range source {
			index[source[i].ModelName] = &source[i]
		}
		accountRate := 1.0
		if pricingGroup == "default" {
			accountRate = ratio_setting.GetDefaultGroupRatio()
		} else if dedicated, ok := ratio_setting.HasDedicatedGroupRatio(pricingGroup); ok {
			accountRate = dedicated
		}
		for i := range pricing {
			pricing[i].Channels = index[pricing[i].ModelName].Offers(book, pricingGroup, groupRatio, accountRate)
		}
	}
	c.Header("Cache-Control", "private, no-store")
	c.JSON(200, gin.H{
		"success":            true,
		"pricing_group":      pricingGroup,
		"data":               pricing,
		"vendors":            model.GetVendors(),
		"group_ratio":        groupRatio,
		"usable_group":       usableGroup,
		"supported_endpoint": model.GetSupportedEndpointMap(),
		"auto_groups":        service.GetUserAutoGroup(userGroup),
		"model_order":        service.BuildModelSquareOrder(pricing),
		"pricing_version":    "a42d372ccf0b5dd13ecf71203521f9d2",
	})
}

type modelSquareUsage struct {
	ModelName  string `json:"model_name"`
	Icon       string `json:"icon,omitempty"`
	VendorName string `json:"vendor_name,omitempty"`
	VendorIcon string `json:"vendor_icon,omitempty"`
	Requests   int64  `json:"requests"`
	Tokens     int64  `json:"tokens"`
}

// GetModelSquareUsage lists every model of the model square, whichever group
// can see it, with its usage for the order preview.
func GetModelSquareUsage(c *gin.Context) {
	days := c.DefaultQuery("days", "7")
	if err := operation_setting.ValidateModelSquareOption("model_square_setting.sort_days", days); err != nil {
		common.ApiErrorStatus(c, http.StatusBadRequest, err)
		return
	}
	dayCount, _ := strconv.Atoi(days)
	totals, err := service.GetModelUsageTotals(dayCount)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	usage := make(map[string]model.ModelUsageTotal, len(totals))
	for _, total := range totals {
		usage[total.ModelName] = total
	}
	pricing := model.GetPricing()
	vendors := make(map[int]model.PricingVendor)
	for _, vendor := range model.GetVendors() {
		vendors[vendor.ID] = vendor
	}
	rows := make([]modelSquareUsage, 0, len(pricing))
	for _, item := range pricing {
		vendor := vendors[item.VendorID]
		total := usage[item.ModelName]
		rows = append(rows, modelSquareUsage{
			ModelName:  item.ModelName,
			Icon:       item.Icon,
			VendorName: vendor.Name,
			VendorIcon: vendor.Icon,
			Requests:   total.Requests,
			Tokens:     total.Tokens,
		})
	}
	common.ApiSuccess(c, rows)
}

func ResetModelRatio(c *gin.Context) {
	defaultStr := ratio_setting.DefaultModelRatio2JSONString()
	err := model.UpdateOption("ModelRatio", defaultStr)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	err = ratio_setting.UpdateModelRatioByJSONString(defaultStr)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccessT(c, "Model ratios reset", nil)
}

// Intersect enabled routes with the current billing group's published catalog.
// Never sort the shared pricing cache or trim the full list used by counters.
func latestListedModels(enabled []string, prices []model.Pricing, group string) []string {
	group = strings.TrimSpace(group)
	if group == "" || group == "auto" {
		group = "default"
	}
	canInheritDefault := group != "default" && !setting.IsRestrictedGroup(group) && service.GroupInUserUsableGroups(group, "default")
	allowed := make(map[string]bool, len(enabled))
	for _, name := range enabled {
		allowed[name] = true
	}
	var ranked []*model.Pricing
	for i := range prices {
		p := &prices[i]
		groupMatched := slices.Contains(p.EnableGroup, group) || slices.Contains(p.EnableGroup, "all") ||
			(canInheritDefault && slices.Contains(p.EnableGroup, "default"))
		if allowed[p.ModelName] && groupMatched {
			ranked = append(ranked, p)
			delete(allowed, p.ModelName)
		}
	}
	slices.SortFunc(ranked, func(a, b *model.Pricing) int {
		return cmp.Or(cmp.Compare(b.ListedAt, a.ListedAt), cmp.Compare(b.ListingID, a.ListingID), cmp.Compare(a.ModelName, b.ModelName))
	})
	names := make([]string, min(5, len(ranked)))
	for i := range names {
		names[i] = ranked[i].ModelName
	}
	return names
}
