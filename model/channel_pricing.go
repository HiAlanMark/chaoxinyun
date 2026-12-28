package model

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const channelPricingOptionKey = "ChannelPricingRules"
const SelectedPriceKey = "selected_channel_pricing"

// Base prices belong to the passage (channel). A group overrides only the
// discount, never another group's base. Variable tariffs keep all provider dimensions.
type ChannelBase struct {
	Request *float64 `json:"request_cny,omitempty"`
	Input   *float64 `json:"input_cny,omitempty"`
	Output  *float64 `json:"output_cny,omitempty"`
	Scale   *float64 `json:"scale,omitempty"`
}

// ChannelModelCapability describes the supported specification boundaries and
// customer-facing capability notes of a model on a specific passage.
type ChannelModelCapability struct {
	Resolutions []string `json:"resolutions,omitempty"`
	Duration    string   `json:"duration,omitempty"`
	Formats     []string `json:"formats,omitempty"`
	Ratios      []string `json:"ratios,omitempty"`
	Note        string   `json:"note,omitempty"`
}

func (c ChannelModelCapability) IsEmpty() bool {
	return len(c.Resolutions) == 0 && c.Duration == "" && len(c.Formats) == 0 && len(c.Ratios) == 0 && c.Note == ""
}

type ChannelPricingRule struct {
	// DefaultScale sets the passage's default discount multiplier off the
	// official original model price for the default tier. Group or model-level
	// discounts directly override it and never stack/multiply on top of it.
	DefaultScale        *float64                          `json:"default_scale,omitempty"`
	ChannelID           int                               `json:"channel_id"`
	ChannelIDs          []int                             `json:"channel_ids,omitempty"`
	Label               string                            `json:"label,omitempty"`
	ClosedAllGroups     bool                              `json:"closed_all_groups,omitempty"`
	VisibleGroups       []string                          `json:"visible_groups,omitempty"`
	AllowedGroups       []string                          `json:"allowed_groups,omitempty"`
	ModelAllowedGroups  map[string][]string               `json:"model_allowed_groups,omitempty"`
	GroupDisabledModels map[string][]string               `json:"group_disabled_models,omitempty"`
	Capabilities        map[string]ChannelModelCapability `json:"capabilities,omitempty"`
	Bases               map[string]ChannelBase            `json:"bases,omitempty"`
	GroupRatios         map[string]*float64               `json:"group_ratios,omitempty"`
	GroupModelRatios    map[string]map[string]*float64    `json:"group_model_ratios,omitempty"`
}

// MemberChannelIDs returns the deduplicated list of upstream channel IDs
// aggregated under this passage, always starting with canonical ChannelID.
func (r ChannelPricingRule) MemberChannelIDs() []int {
	if r.ChannelID <= 0 {
		return nil
	}
	ids := make([]int, 0, 1+len(r.ChannelIDs))
	ids = append(ids, r.ChannelID)
	extras := make([]int, 0, len(r.ChannelIDs))
	for _, id := range r.ChannelIDs {
		if id > 0 && id != r.ChannelID && !slices.Contains(extras, id) {
			extras = append(extras, id)
		}
	}
	slices.Sort(extras)
	return append(ids, extras...)
}

// AuthorizedRoutingGroups returns the exact deduplicated list of customer user
// groups authorized to route to this passage. Passages are closed by default:
// when ClosedAllGroups is true or no groups are explicitly authorized, nil is returned.
func (r ChannelPricingRule) AuthorizedRoutingGroups() []string {
	if r.ClosedAllGroups {
		return nil
	}
	groups := make([]string, 0, len(r.AllowedGroups)+len(r.ModelAllowedGroups)+len(r.GroupRatios)+len(r.GroupModelRatios))
	groups = append(groups, r.AllowedGroups...)
	for _, gs := range r.ModelAllowedGroups {
		groups = append(groups, gs...)
	}
	for g, ratio := range r.GroupRatios {
		if ratio != nil && (setting.IsRestrictedGroup(g) || slices.Contains(r.AllowedGroups, g)) {
			groups = append(groups, g)
		}
	}
	for g, models := range r.GroupModelRatios {
		if len(models) > 0 && (setting.IsRestrictedGroup(g) || slices.Contains(r.AllowedGroups, g)) {
			groups = append(groups, g)
		}
	}
	cleaned := cleanRoutingGroupNames(groups)
	slices.Sort(cleaned)
	return cleaned
}

type ChannelQuote struct {
	ChannelID  int                     `json:"channel_id"`
	Label      string                  `json:"label,omitempty"`
	Ratio      float64                 `json:"ratio"`
	Source     string                  `json:"source"`
	Base       ChannelBase             `json:"base"`
	Configured bool                    `json:"configured,omitempty"`
	Capability *ChannelModelCapability `json:"capability,omitempty"`
}

func validChannelNumber(x *float64, max float64) bool {
	return x != nil && *x >= 0 && *x <= max && !math.IsNaN(*x) && (*x == 0 || *x >= 0.000000001)
}
func validPriceKey(k string) bool { return k != "" && strings.TrimSpace(k) == k && k != "*" }
func normalizeChannelPricingRules(rules []ChannelPricingRule) ([]ChannelPricingRule, error) {
	if rules == nil {
		return nil, errors.New("missing channel rules")
	}
	slices.SortFunc(rules, func(a, b ChannelPricingRule) int { return a.ChannelID - b.ChannelID })
	claimedChannels := make(map[int]int, len(rules))
	for i, r := range rules {
		if r.ChannelID <= 0 || (i > 0 && rules[i-1].ChannelID == r.ChannelID) || len([]rune(r.Label)) > 40 || strings.ContainsAny(r.Label, "\r\n<>") {
			return nil, errors.New("invalid channel or public label")
		}
		if len(r.ChannelIDs) > 128 {
			return nil, errors.New("too many passage member channels")
		}
		for _, cid := range r.ChannelIDs {
			if cid <= 0 {
				return nil, errors.New("invalid passage member channel")
			}
		}
		members := r.MemberChannelIDs()
		for _, cid := range members {
			if owner, taken := claimedChannels[cid]; taken && owner != r.ChannelID {
				return nil, errors.New("upstream channel already belongs to another passage")
			}
			claimedChannels[cid] = r.ChannelID
		}
		if len(members) > 1 {
			rules[i].ChannelIDs = members
		} else {
			rules[i].ChannelIDs = nil
		}
		if r.DefaultScale != nil && !validChannelNumber(r.DefaultScale, 100) {
			return nil, errors.New("invalid channel tariff multiplier")
		}
		if len(r.VisibleGroups) > 512 {
			return nil, errors.New("too many visible groups")
		}
		if len(r.VisibleGroups) > 0 {
			cleanVisible := make([]string, 0, len(r.VisibleGroups))
			for _, g := range r.VisibleGroups {
				if !validPriceKey(g) || g == "auto" || strings.ContainsAny(g, ",\r\n<>") {
					return nil, errors.New("invalid visible group")
				}
				if !slices.Contains(cleanVisible, g) {
					cleanVisible = append(cleanVisible, g)
				}
			}
			rules[i].VisibleGroups = cleanVisible
		}
		if len(r.AllowedGroups) > 512 {
			return nil, errors.New("too many allowed groups")
		}
		if len(r.AllowedGroups) > 0 {
			cleanGroups := make([]string, 0, len(r.AllowedGroups))
			for _, g := range r.AllowedGroups {
				if !validPriceKey(g) || g == "auto" || strings.ContainsAny(g, ",\r\n<>") {
					return nil, errors.New("invalid allowed group")
				}
				if !slices.Contains(cleanGroups, g) {
					cleanGroups = append(cleanGroups, g)
				}
			}
			slices.Sort(cleanGroups)
			rules[i].AllowedGroups = cleanGroups
		}
		if len(r.ModelAllowedGroups) > 0 {
			cleanModelAllowed := make(map[string][]string, len(r.ModelAllowedGroups))
			for name, groups := range r.ModelAllowedGroups {
				if !validPriceKey(name) || len(groups) > 512 {
					return nil, errors.New("invalid model allowed groups")
				}
				var cleanList []string
				for _, g := range groups {
					if !validPriceKey(g) || g == "auto" || strings.ContainsAny(g, ",\r\n<>") {
						return nil, errors.New("invalid model allowed group")
					}
					if !slices.Contains(cleanList, g) {
						cleanList = append(cleanList, g)
					}
				}
				if len(cleanList) > 0 {
					slices.Sort(cleanList)
					cleanModelAllowed[name] = cleanList
				}
			}
			if len(cleanModelAllowed) > 0 {
				rules[i].ModelAllowedGroups = cleanModelAllowed
			} else {
				rules[i].ModelAllowedGroups = nil
			}
		}
		if len(rules[i].AllowedGroups) > 0 || len(rules[i].ModelAllowedGroups) > 0 {
			rules[i].ClosedAllGroups = false
		}
		if len(r.GroupDisabledModels) > 0 {
			cleanGroupDisabled := make(map[string][]string, len(r.GroupDisabledModels))
			for g, models := range r.GroupDisabledModels {
				if !validPriceKey(g) || g == "auto" || strings.ContainsAny(g, ",\r\n<>") || len(models) > 512 {
					return nil, errors.New("invalid group disabled models")
				}
				var cleanList []string
				for _, name := range models {
					if !validPriceKey(name) {
						return nil, errors.New("invalid disabled model name")
					}
					if !slices.Contains(cleanList, name) {
						cleanList = append(cleanList, name)
					}
				}
				if len(cleanList) > 0 {
					slices.Sort(cleanList)
					cleanGroupDisabled[g] = cleanList
				}
			}
			if len(cleanGroupDisabled) > 0 {
				rules[i].GroupDisabledModels = cleanGroupDisabled
			} else {
				rules[i].GroupDisabledModels = nil
			}
		}
		if len(r.Capabilities) > 0 {
			cleanCaps := make(map[string]ChannelModelCapability, len(r.Capabilities))
			for name, capSpec := range r.Capabilities {
				if !validPriceKey(name) {
					return nil, errors.New("invalid capability model")
				}
				normalizedCap, capErr := normalizeChannelCapability(capSpec)
				if capErr != nil {
					return nil, capErr
				}
				if !normalizedCap.IsEmpty() {
					cleanCaps[name] = normalizedCap
				}
			}
			if len(cleanCaps) > 0 {
				rules[i].Capabilities = cleanCaps
			} else {
				rules[i].Capabilities = nil
			}
		}
		for name, b := range r.Bases {
			choices := 0
			if b.Request != nil && validChannelNumber(b.Request, 1e8) {
				choices++
			} else if b.Request != nil {
				return nil, errors.New("invalid request price")
			}
			if b.Input != nil || b.Output != nil {
				if !validChannelNumber(b.Input, 1e8) || *b.Input == 0 || !validChannelNumber(b.Output, 1e8) {
					return nil, errors.New("invalid token price")
				}
				choices++
			}
			if b.Scale != nil {
				if !validChannelNumber(b.Scale, 100) {
					return nil, errors.New("invalid tariff scale")
				}
				choices++
			}
			if !validPriceKey(name) || choices != 1 {
				return nil, errors.New("expected one channel base price")
			}
		}
		for g, v := range r.GroupRatios {
			if !validPriceKey(g) || !validChannelNumber(v, 10) {
				return nil, errors.New("invalid channel discount")
			}
		}
		for g, models := range r.GroupModelRatios {
			for name, v := range models {
				if !validPriceKey(g) || !validPriceKey(name) || !validChannelNumber(v, 10) {
					return nil, errors.New("invalid model discount")
				}
			}
		}
	}
	return rules, nil
}

// Quote computes the single winning direct discount multiplier off the official
// original model price (or explicit fixed-CNY base) for (group, name).
// Higher-priority user-group discounts override the passage's default discount
// directly and never multiply/stack two discounts together.
func (r ChannelPricingRule) Quote(group, name string, accountRate float64) ChannelQuote {
	if group == "" || group == "auto" {
		group = "default"
	}
	fallbackRate := accountRate
	if group != "default" && accountRate == 1 {
		fallbackRate = ratio_setting.GetDefaultGroupRatio()
	}
	q := ChannelQuote{ChannelID: r.ChannelID, Label: r.Label, Ratio: fallbackRate, Source: "legacy"}
	var defaultScale *float64
	if r.DefaultScale != nil {
		defaultScale = r.DefaultScale
		q.Base.Scale = r.DefaultScale
		q.Configured = true
	}
	if b, ok := r.Bases[name]; ok {
		q.Base = b
		if b.Scale != nil {
			defaultScale = b.Scale
		}
		q.Configured = true
	}
	if capSpec, ok := r.Capabilities[name]; ok && !capSpec.IsEmpty() {
		copied := capSpec
		q.Capability = &copied
	}

	if v := r.GroupModelRatios[group][name]; v != nil {
		q.Ratio = *v
		q.Source = "model"
		q.Configured = true
	} else if v := r.GroupRatios[group]; v != nil {
		q.Ratio = *v
		q.Source = "channel"
		q.Configured = true
	} else if group != "default" && accountRate != 1 {
		q.Ratio = accountRate
		q.Source = "group"
	} else if v := r.GroupModelRatios["default"][name]; v != nil {
		q.Ratio = *v
		q.Source = "default"
		q.Configured = true
	} else if v := r.GroupRatios["default"]; v != nil {
		q.Ratio = *v
		q.Source = "default"
		q.Configured = true
	} else if b, ok := r.Bases[name]; ok && b.Scale != nil {
		q.Ratio = *b.Scale
		q.Source = "default"
		q.Configured = true
	} else if defaultScale != nil {
		q.Ratio = *defaultScale
		q.Source = "default"
		q.Configured = true
	}
	return q
}
func (b ChannelBase) TokenRates() (float64, float64) {
	return *b.Input / (2 * operation_setting.USDExchangeRate), *b.Output / *b.Input
}
func (b ChannelBase) RequestRate() float64 { return *b.Request / operation_setting.USDExchangeRate }

// Snapshots are immutable. Avoid decoding the entire catalog per request.
type ChannelPriceBook struct {
	Rules              []ChannelPricingRule `json:"rules"`
	Revision           string               `json:"revision"`
	byID               map[int]ChannelPricingRule
	raw                string
	legacyUnconfigured bool
}

var channelPriceMu sync.Mutex
var cachedChannelPrices *ChannelPriceBook

func priceRevision(raw string) string {
	if raw == "" {
		raw = "[]"
	}
	return fmt.Sprintf("%x", sha256.Sum256([]byte(raw)))
}
func ChannelPrices() (*ChannelPriceBook, error) {
	channelPriceMu.Lock()
	defer channelPriceMu.Unlock()
	common.OptionMapRWMutex.RLock()
	raw, hasOptionKey := common.OptionMap[channelPricingOptionKey]
	common.OptionMapRWMutex.RUnlock()
	legacyUnconfigured := !hasOptionKey
	if raw == "" {
		raw = "[]"
	}
	if cachedChannelPrices != nil && cachedChannelPrices.raw == raw && cachedChannelPrices.legacyUnconfigured == legacyUnconfigured {
		return cachedChannelPrices, nil
	}
	book := &ChannelPriceBook{
		raw:                raw,
		Revision:           priceRevision(raw),
		byID:               map[int]ChannelPricingRule{},
		legacyUnconfigured: legacyUnconfigured,
	}
	if err := common.Unmarshal([]byte(raw), &book.Rules); err != nil {
		return nil, err
	}
	normalized, err := normalizeChannelPricingRules(book.Rules)
	if err != nil {
		return nil, err
	}
	book.Rules = normalized
	for _, r := range book.Rules {
		for _, cid := range r.MemberChannelIDs() {
			book.byID[cid] = r
		}
	}
	cachedChannelPrices = book
	return book, nil
}
func (b *ChannelPriceBook) Rule(id int) ChannelPricingRule {
	if b == nil {
		return ChannelPricingRule{ChannelID: id}
	}
	if r, ok := b.byID[id]; ok && r.ChannelID > 0 {
		return r
	}
	return ChannelPricingRule{ChannelID: id}
}

// PassageID resolves any upstream channel ID to its canonical Passage ChannelID.
func (b *ChannelPriceBook) PassageID(channelID int) int {
	if b == nil || channelID <= 0 {
		return channelID
	}
	if r, ok := b.byID[channelID]; ok && r.ChannelID > 0 {
		return r.ChannelID
	}
	return channelID
}

// PassageMemberIDs returns all upstream channel IDs aggregated under the
// passage identified by channelOrPassageID.
func (b *ChannelPriceBook) PassageMemberIDs(channelOrPassageID int) []int {
	if channelOrPassageID <= 0 {
		return nil
	}
	if b == nil {
		return []int{channelOrPassageID}
	}
	if r, ok := b.byID[channelOrPassageID]; ok && r.ChannelID > 0 {
		return r.MemberChannelIDs()
	}
	return []int{channelOrPassageID}
}

// ReferencesGroup reports whether any passage pricing or access rule currently
// references groupName.
func (b *ChannelPriceBook) ReferencesGroup(groupName string) bool {
	if b == nil || groupName == "" {
		return false
	}
	for _, r := range b.Rules {
		if slices.Contains(r.AllowedGroups, groupName) {
			return true
		}
		for _, allowed := range r.ModelAllowedGroups {
			if slices.Contains(allowed, groupName) {
				return true
			}
		}
		if len(r.GroupDisabledModels[groupName]) > 0 {
			return true
		}
		if r.GroupRatios[groupName] != nil {
			return true
		}
		for _, v := range r.GroupModelRatios[groupName] {
			if v != nil {
				return true
			}
		}
	}
	return false
}

func normalizeChannelCapability(c ChannelModelCapability) (ChannelModelCapability, error) {
	cleanList := func(items []string, maxCount, maxRunes int, upper bool) ([]string, error) {
		if len(items) > maxCount {
			return nil, errors.New("too many capability entries")
		}
		var out []string
		for _, item := range items {
			trimmed := strings.TrimSpace(item)
			if trimmed == "" {
				continue
			}
			if len([]rune(trimmed)) > maxRunes || strings.ContainsAny(trimmed, "\r\n<>") {
				return nil, errors.New("invalid capability item")
			}
			if upper {
				trimmed = strings.ToUpper(trimmed)
			}
			if !slices.ContainsFunc(out, func(existing string) bool { return strings.EqualFold(existing, trimmed) }) {
				out = append(out, trimmed)
			}
		}
		return out, nil
	}
	var err error
	if c.Resolutions, err = cleanList(c.Resolutions, 12, 24, true); err != nil {
		return ChannelModelCapability{}, err
	}
	if c.Formats, err = cleanList(c.Formats, 8, 16, true); err != nil {
		return ChannelModelCapability{}, err
	}
	if c.Ratios, err = cleanList(c.Ratios, 16, 24, false); err != nil {
		return ChannelModelCapability{}, err
	}
	c.Duration = strings.TrimSpace(c.Duration)
	if len([]rune(c.Duration)) > 40 || strings.ContainsAny(c.Duration, "\r\n<>") {
		return ChannelModelCapability{}, errors.New("invalid capability duration")
	}
	c.Note = strings.TrimSpace(c.Note)
	if len([]rune(c.Note)) > 200 || strings.ContainsAny(c.Note, "\r\n<>") {
		return ChannelModelCapability{}, errors.New("invalid capability note")
	}
	return c, nil
}

func ruleExplicitlyAuthorizesGroup(rule ChannelPricingRule, userGroup string) bool {
	if slices.Contains(rule.AllowedGroups, userGroup) {
		return true
	}
	if rule.GroupRatios[userGroup] != nil {
		return true
	}
	for _, allowed := range rule.ModelAllowedGroups {
		if slices.Contains(allowed, userGroup) {
			return true
		}
	}
	for _, v := range rule.GroupModelRatios[userGroup] {
		if v != nil {
			return true
		}
	}
	return false
}

// AllowsGroup reports whether userGroup is permitted to see and route to
// passage channelID. Passages are closed to all user groups by default until
// user groups are explicitly added in ChannelPricingRules.
func (b *ChannelPriceBook) AllowsGroup(channelID int, userGroup string) bool {
	if userGroup == "" {
		userGroup = "default"
	}
	restricted := setting.IsRestrictedGroup(userGroup)
	if b == nil || channelID <= 0 {
		return !restricted
	}
	if b.legacyUnconfigured && len(b.byID) == 0 {
		return !restricted
	}
	rule, exists := b.byID[channelID]
	if !exists || rule.ClosedAllGroups {
		return false
	}
	if restricted {
		return ruleExplicitlyAuthorizesGroup(rule, userGroup)
	}
	if len(rule.AllowedGroups) > 0 {
		return slices.Contains(rule.AllowedGroups, userGroup)
	}
	for _, allowed := range rule.ModelAllowedGroups {
		if slices.Contains(allowed, userGroup) {
			return true
		}
	}
	return false
}

func pricingModelCandidates(modelName string) []string {
	if modelName == "" {
		return nil
	}
	out := []string{modelName}
	if normalized := ratio_setting.RoutingMatchModelName(modelName); normalized != "" && !slices.Contains(out, normalized) {
		out = append(out, normalized)
	}
	if canonical := CanonicalPublicModelID(modelName, false); canonical != "" && !slices.Contains(out, canonical) {
		out = append(out, canonical)
	}
	return out
}

// AllowsGroupModel reports whether userGroup is permitted to see and route to
// modelName on passage channelID, checking passage-level AllowedGroups,
// model-level ModelAllowedGroups, per-group GroupDisabledModels, and restricted
// whitelist-only customer group isolation.
func (b *ChannelPriceBook) AllowsGroupModel(channelID int, userGroup, modelName string) bool {
	if !b.AllowsGroup(channelID, userGroup) {
		return false
	}
	if b == nil || channelID <= 0 || modelName == "" {
		return true
	}
	if userGroup == "" {
		userGroup = "default"
	}
	rule, exists := b.byID[channelID]
	if !exists {
		return !setting.IsRestrictedGroup(userGroup)
	}
	candidates := pricingModelCandidates(modelName)
	if !setting.IsRestrictedGroup(userGroup) && len(rule.AllowedGroups) == 0 {
		matchedModelWhitelist := false
		for _, cand := range candidates {
			if slices.Contains(rule.ModelAllowedGroups[cand], userGroup) {
				matchedModelWhitelist = true
				break
			}
		}
		if !matchedModelWhitelist {
			return false
		}
	}
	if len(rule.ModelAllowedGroups) > 0 {
		for _, cand := range candidates {
			if allowedList := rule.ModelAllowedGroups[cand]; len(allowedList) > 0 {
				if !slices.Contains(allowedList, userGroup) {
					return false
				}
				break
			}
		}
	}
	if disabled := rule.GroupDisabledModels[userGroup]; len(disabled) > 0 {
		for _, cand := range candidates {
			if slices.Contains(disabled, cand) {
				return false
			}
		}
	}
	if setting.IsRestrictedGroup(userGroup) {
		if slices.Contains(rule.AllowedGroups, userGroup) || rule.GroupRatios[userGroup] != nil {
			return true
		}
		for _, cand := range candidates {
			if slices.Contains(rule.ModelAllowedGroups[cand], userGroup) || rule.GroupModelRatios[userGroup][cand] != nil {
				return true
			}
		}
		return false
	}
	return true
}

// PublicLabel returns the customer-safe passage label without leaking internal
// upstream vendor remarks.
func (b *ChannelPriceBook) PublicLabel(channelID int) string {
	passageID := b.PassageID(channelID)
	if b != nil {
		if label := strings.TrimSpace(b.byID[channelID].Label); label != "" {
			return label
		}
	}
	return fmt.Sprintf("Passage #%d", passageID)
}

func (b *ChannelPriceBook) CapabilityForModel(channelID int, modelName string) *ChannelModelCapability {
	if b == nil || channelID <= 0 || modelName == "" {
		return nil
	}
	rule, exists := b.byID[channelID]
	if !exists || len(rule.Capabilities) == 0 {
		return nil
	}
	for _, cand := range pricingModelCandidates(modelName) {
		if capSpec, ok := rule.Capabilities[cand]; ok && !capSpec.IsEmpty() {
			copied := capSpec
			return &copied
		}
	}
	return nil
}

func capabilityAllowsDuration(spec string, requestedSec int) bool {
	if requestedSec <= 0 || strings.TrimSpace(spec) == "" {
		return true
	}
	normalized := strings.ToLower(strings.TrimSpace(spec))
	for _, sep := range []string{"~", "–", "—", "至", " to "} {
		normalized = strings.ReplaceAll(normalized, sep, "-")
	}
	extractInts := func(part string) []int {
		var nums []int
		cur := 0
		inNum := false
		for _, r := range part {
			if r >= '0' && r <= '9' {
				cur = cur*10 + int(r-'0')
				inNum = true
			} else if inNum {
				if cur > 0 {
					nums = append(nums, cur)
				}
				cur = 0
				inNum = false
			}
		}
		if inNum && cur > 0 {
			nums = append(nums, cur)
		}
		return nums
	}
	hasUpperPrefix := strings.Contains(normalized, "<=") || strings.Contains(normalized, "≤") ||
		strings.Contains(normalized, "max") || strings.Contains(normalized, "最长") || strings.Contains(normalized, "至多")
	if strings.Contains(normalized, "-") && !strings.ContainsAny(normalized, "/,、") {
		nums := extractInts(normalized)
		if len(nums) == 2 && nums[0] <= nums[1] {
			return requestedSec >= nums[0] && requestedSec <= nums[1]
		}
	}
	if hasUpperPrefix {
		nums := extractInts(normalized)
		if len(nums) == 1 {
			return requestedSec >= 1 && requestedSec <= nums[0]
		}
	}
	parts := strings.FieldsFunc(normalized, func(r rune) bool {
		return r == '/' || r == ',' || r == '、' || r == '|'
	})
	if len(parts) > 0 {
		checkedAny := false
		for _, part := range parts {
			part = strings.TrimSpace(part)
			if strings.Contains(part, "-") {
				nums := extractInts(part)
				if len(nums) == 2 && nums[0] <= nums[1] {
					checkedAny = true
					if requestedSec >= nums[0] && requestedSec <= nums[1] {
						return true
					}
				}
				continue
			}
			nums := extractInts(part)
			if len(nums) == 1 {
				checkedAny = true
				if requestedSec == nums[0] {
					return true
				}
			}
		}
		if checkedAny {
			return false
		}
	}
	return true
}

// SupportsRequestSpec checks whether passage channelID supports the requested
// resolution, output format, and aspect ratio on modelName.
func (b *ChannelPriceBook) SupportsRequestSpec(channelID int, modelName, resolution, outputFormat, aspectRatio string) (ok bool, dimension string, requested string, supported string) {
	return b.SupportsRequestSpecWithDuration(channelID, modelName, resolution, outputFormat, aspectRatio, 0)
}

// SupportsRequestSpecWithDuration checks whether passage channelID supports the
// requested resolution, output format, aspect ratio, and positive duration (in
// seconds) on modelName.
func (b *ChannelPriceBook) SupportsRequestSpecWithDuration(channelID int, modelName, resolution, outputFormat, aspectRatio string, durationSec int) (ok bool, dimension string, requested string, supported string) {
	capSpec := b.CapabilityForModel(channelID, modelName)
	if capSpec == nil {
		return true, "", "", ""
	}
	if resolution != "" && len(capSpec.Resolutions) > 0 {
		matched := slices.ContainsFunc(capSpec.Resolutions, func(allowed string) bool {
			return strings.EqualFold(allowed, resolution)
		})
		if !matched {
			return false, "resolution", resolution, strings.Join(capSpec.Resolutions, " / ")
		}
	}
	if outputFormat != "" && len(capSpec.Formats) > 0 {
		matched := slices.ContainsFunc(capSpec.Formats, func(allowed string) bool {
			return strings.EqualFold(allowed, outputFormat)
		})
		if !matched {
			return false, "output_format", outputFormat, strings.Join(capSpec.Formats, " / ")
		}
	}
	if aspectRatio != "" && len(capSpec.Ratios) > 0 {
		matched := slices.ContainsFunc(capSpec.Ratios, func(allowed string) bool {
			return strings.EqualFold(allowed, aspectRatio)
		})
		if !matched {
			return false, "ratio", aspectRatio, strings.Join(capSpec.Ratios, " / ")
		}
	}
	if durationSec > 0 && strings.TrimSpace(capSpec.Duration) != "" {
		if !capabilityAllowsDuration(capSpec.Duration, durationSec) {
			return false, "duration", strconv.Itoa(durationSec) + "s", capSpec.Duration
		}
	}
	return true, "", "", ""
}

func SelectedChannelPrice(id int, group, name string) (ChannelQuote, error) {
	book, err := ChannelPrices()
	if err != nil {
		return ChannelQuote{}, err
	}
	account := strings.TrimSpace(group)
	if account == "" || account == "auto" {
		account = "default"
	}
	accountRate := 1.0
	if account == "default" {
		accountRate = ratio_setting.GetDefaultGroupRatio()
	} else if dedicated, ok := ratio_setting.HasDedicatedGroupRatio(account); ok {
		accountRate = dedicated
	}
	return book.quoteForRequest(id, account, name, accountRate), nil
}

func (book *ChannelPriceBook) quoteForRequest(id int, group, name string, accountRate float64) ChannelQuote {
	if group == "" {
		group = "default"
	}
	rule := book.Rule(id)
	candidates := pricingModelCandidates(name)
	if len(candidates) > 1 {
		// Resolve a model alias independently at each pricing layer.
		if _, exact := rule.Bases[name]; !exact {
			for _, cand := range candidates[1:] {
				if b, found := rule.Bases[cand]; found {
					mergedBases := make(map[string]ChannelBase, len(rule.Bases)+1)
					for k, v := range rule.Bases {
						mergedBases[k] = v
					}
					mergedBases[name] = b
					rule.Bases = mergedBases
					break
				}
			}
		}
		needsGroupAlias := rule.GroupModelRatios[group][name] == nil
		needsDefaultAlias := rule.GroupModelRatios["default"][name] == nil
		if needsGroupAlias || needsDefaultAlias {
			mergedGMR := make(map[string]map[string]*float64, len(rule.GroupModelRatios)+2)
			for g, m := range rule.GroupModelRatios {
				copied := make(map[string]*float64, len(m)+1)
				for k, v := range m {
					copied[k] = v
				}
				mergedGMR[g] = copied
			}
			if needsGroupAlias && len(mergedGMR[group]) > 0 {
				for _, cand := range candidates[1:] {
					if v := mergedGMR[group][cand]; v != nil {
						mergedGMR[group][name] = v
						break
					}
				}
			}
			if needsDefaultAlias && len(mergedGMR["default"]) > 0 {
				for _, cand := range candidates[1:] {
					if v := mergedGMR["default"][cand]; v != nil {
						mergedGMR["default"][name] = v
						break
					}
				}
			}
			rule.GroupModelRatios = mergedGMR
		}
		if _, exactCap := rule.Capabilities[name]; !exactCap {
			for _, cand := range candidates[1:] {
				if capSpec, found := rule.Capabilities[cand]; found {
					mergedCaps := make(map[string]ChannelModelCapability, len(rule.Capabilities)+1)
					for k, v := range rule.Capabilities {
						mergedCaps[k] = v
					}
					mergedCaps[name] = capSpec
					rule.Capabilities = mergedCaps
					break
				}
			}
		}
	}
	quote := rule.Quote(group, name, accountRate)
	// A model on a priced channel requires an explicit choice for all viewers.
	// Never expose another account's rate or use it to calculate this quote.
	if !quote.Configured {
		quote.Configured = len(rule.GroupRatios) > 0
		for _, models := range book.Rule(id).GroupModelRatios {
			for _, cand := range candidates {
				if models[cand] != nil {
					quote.Configured = true
					break
				}
			}
			if quote.Configured {
				break
			}
		}
	}
	return quote
}

// Selection is required for the entire model when any available route has
// a tariff or discount. Check before random routing, including aliases.
func (book *ChannelPriceBook) RequiresSelection(account, name string, routes []string) (bool, error) {
	trimmed := strings.TrimSpace(account)
	if trimmed == "" || trimmed == "auto" {
		trimmed = "default"
	}
	accountRate := 1.0
	if trimmed == "default" {
		accountRate = ratio_setting.GetDefaultGroupRatio()
	} else if dedicated, ok := ratio_setting.HasDedicatedGroupRatio(trimmed); ok {
		accountRate = dedicated
	}
	var candidates []int
	for _, rule := range book.Rules {
		if !book.AllowsGroupModel(rule.ChannelID, trimmed, name) {
			continue
		}
		if !book.quoteForRequest(rule.ChannelID, trimmed, name, accountRate).Configured {
			continue
		}
		members := rule.MemberChannelIDs()
		if !common.MemoryCacheEnabled {
			candidates = append(candidates, members...)
		} else if slices.ContainsFunc(members, func(cid int) bool {
			return IsChannelEnabledForAnyGroupModel(routes, name, cid)
		}) {
			return true, nil
		}
	}
	if len(candidates) == 0 || len(routes) == 0 {
		return false, nil
	}
	// Check all routes at once. A lookup error must never enable automatic billing.
	names := pricingModelCandidates(name)
	var count int64
	err := DB.Model(&Ability{}).Where(map[string]any{"group": routes, "model": names, "channel_id": candidates, "enabled": true}).Count(&count).Error
	return count > 0, err
}

var ErrChannelPricesChanged = errors.New("channel prices changed")

func UpdateChannelPricingRule(rule ChannelPricingRule, revision string) error {
	book, err := ChannelPrices()
	if err != nil {
		return err
	}
	if revision != book.Revision {
		return ErrChannelPricesChanged
	}
	if rule.ChannelID <= 0 {
		return errors.New("invalid channel")
	}
	members := rule.MemberChannelIDs()
	rules := make([]ChannelPricingRule, 0, len(book.Rules)+1)
	for _, old := range book.Rules {
		if old.ChannelID == rule.ChannelID {
			continue
		}
		// Absorb a standalone single-channel rule cleanly when an admin merges
		// that upstream channel into this multi-upstream passage.
		if len(old.MemberChannelIDs()) == 1 && slices.Contains(members, old.ChannelID) {
			continue
		}
		rules = append(rules, old)
	}
	hasContent := rule.ClosedAllGroups || rule.DefaultScale != nil || rule.Label != "" || len(members) > 1 ||
		len(rule.VisibleGroups)+len(rule.AllowedGroups)+len(rule.ModelAllowedGroups)+
			len(rule.GroupDisabledModels)+len(rule.Capabilities)+len(rule.Bases)+
			len(rule.GroupRatios)+len(rule.GroupModelRatios) > 0
	if hasContent {
		rules = append(rules, rule)
	}
	normalized, err := normalizeChannelPricingRules(rules)
	if err != nil {
		return err
	}
	encoded, err := common.Marshal(normalized)
	if err != nil {
		return err
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		row := Option{Key: channelPricingOptionKey, Value: "[]"}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row).Error; err != nil {
			return err
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, &Option{Key: channelPricingOptionKey}).Error; err != nil {
			return err
		}
		if priceRevision(row.Value) != revision {
			return ErrChannelPricesChanged
		}
		return tx.Model(&row).Update("value", string(encoded)).Error
	})
	if err != nil {
		return err
	}
	if err = updateOptionMap(channelPricingOptionKey, string(encoded)); err != nil {
		return err
	}
	BumpSyncTopic(SyncTopicOptions)
	return nil
}

func splitChannelGroups(raw string) []string {
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed != "" && !slices.Contains(out, trimmed) {
			out = append(out, trimmed)
		}
	}
	return out
}

func cleanRoutingGroupNames(groups []string) []string {
	out := make([]string, 0, len(groups))
	for _, g := range groups {
		trimmed := strings.TrimSpace(g)
		if !validPriceKey(trimmed) || len([]rune(trimmed)) > 64 || trimmed == "auto" || strings.ContainsAny(trimmed, ",\r\n<>\x00") {
			continue
		}
		if !slices.Contains(out, trimmed) {
			out = append(out, trimmed)
		}
	}
	return out
}

// ReplaceChannelRoutingGroups sets channel.Group to the exact authorized
// routing groups (removing any deleted or unauthorized groups, and setting ""
// when no user groups are open) and rebuilds abilities for channelID.
func ReplaceChannelRoutingGroups(channelID int, exactGroups []string) error {
	if channelID <= 0 {
		return nil
	}
	cleanExact := cleanRoutingGroupNames(exactGroups)
	slices.Sort(cleanExact)
	targetGroupStr := strings.Join(cleanExact, ",")
	changed := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		var channel Channel
		if err := lockForUpdate(tx).Where("id = ?", channelID).First(&channel).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			return err
		}
		existing := splitChannelGroups(channel.Group)
		slices.Sort(existing)
		if slices.Equal(existing, cleanExact) && channel.Group == targetGroupStr {
			return nil
		}
		channel.Group = targetGroupStr
		if err := tx.Model(&Channel{}).Where("id = ?", channel.Id).Updates(map[string]any{"group": channel.Group}).Error; err != nil {
			return err
		}
		if err := channel.UpdateAbilities(tx); err != nil {
			return err
		}
		changed = true
		return nil
	})
	if err != nil {
		return err
	}
	if changed {
		InitChannelCache()
		InvalidatePricingCache()
		BumpSyncTopic(SyncTopicChannels)
	}
	return nil
}

// SyncChannelRoutingGroups reconciles channel.Group and abilities for channelID
// to exact explicitGroups.
func SyncChannelRoutingGroups(channelID int, explicitGroups []string, _ []string) error {
	return ReplaceChannelRoutingGroups(channelID, explicitGroups)
}

// SyncPublicChannelsForGroups is a no-op for unconfigured passages because
// passages default to closed for all customer groups until manually added.
func SyncPublicChannelsForGroups(_ []string) error {
	return nil
}

// SyncAllDefinedGroupsToPublicChannels reconciles every channel's routing
// groups and abilities against ChannelPricingRules so unconfigured passages
// remain closed to all user groups and deleted user groups stay removed.
func SyncAllDefinedGroupsToPublicChannels() error {
	book, err := ChannelPrices()
	if err != nil || book == nil || book.legacyUnconfigured {
		return err
	}
	changed := false
	err = DB.Transaction(func(tx *gorm.DB) error {
		var channels []Channel
		if err := lockForUpdate(tx).Order("id").Find(&channels).Error; err != nil {
			return err
		}
		for i := range channels {
			ch := &channels[i]
			var authorized []string
			if rule, ok := book.byID[ch.Id]; ok {
				authorized = rule.AuthorizedRoutingGroups()
			}
			targetGroupStr := strings.Join(authorized, ",")
			existing := splitChannelGroups(ch.Group)
			slices.Sort(existing)
			if slices.Equal(existing, authorized) && ch.Group == targetGroupStr {
				continue
			}
			ch.Group = targetGroupStr
			if err := tx.Model(&Channel{}).Where("id = ?", ch.Id).Updates(map[string]any{"group": ch.Group}).Error; err != nil {
				return err
			}
			if err := ch.UpdateAbilities(tx); err != nil {
				return err
			}
			changed = true
		}
		return nil
	})
	if err != nil {
		return err
	}
	if changed {
		InitChannelCache()
		InvalidatePricingCache()
		BumpSyncTopic(SyncTopicChannels)
	}
	return nil
}
