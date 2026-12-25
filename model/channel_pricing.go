package model

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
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
	// DefaultScale multiplies the model's configured tariff. A model-specific
	// rate or an existing absolute base replaces it, never multiplies it again.
	DefaultScale        *float64                          `json:"default_scale,omitempty"`
	ChannelID           int                               `json:"channel_id"`
	Label               string                            `json:"label,omitempty"`
	AllowedGroups       []string                          `json:"allowed_groups,omitempty"`
	ModelAllowedGroups  map[string][]string               `json:"model_allowed_groups,omitempty"`
	GroupDisabledModels map[string][]string               `json:"group_disabled_models,omitempty"`
	Capabilities        map[string]ChannelModelCapability `json:"capabilities,omitempty"`
	Bases               map[string]ChannelBase            `json:"bases,omitempty"`
	GroupRatios         map[string]*float64               `json:"group_ratios,omitempty"`
	GroupModelRatios    map[string]map[string]*float64    `json:"group_model_ratios,omitempty"`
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
	for i, r := range rules {
		if r.ChannelID <= 0 || (i > 0 && rules[i-1].ChannelID == r.ChannelID) || len([]rune(r.Label)) > 40 || strings.ContainsAny(r.Label, "\r\n<>") {
			return nil, errors.New("invalid channel or public label")
		}
		if r.DefaultScale != nil && !validChannelNumber(r.DefaultScale, 100) {
			return nil, errors.New("invalid channel tariff multiplier")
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
			if !validPriceKey(g) || !validChannelNumber(v, 1) {
				return nil, errors.New("invalid channel discount")
			}
		}
		for g, models := range r.GroupModelRatios {
			for name, v := range models {
				if !validPriceKey(g) || !validPriceKey(name) || !validChannelNumber(v, 1) {
					return nil, errors.New("invalid model discount")
				}
			}
		}
	}
	return rules, nil
}

func (r ChannelPricingRule) Quote(group, name string, legacy float64) ChannelQuote {
	if group == "" {
		group = "default"
	}
	q := ChannelQuote{ChannelID: r.ChannelID, Label: r.Label, Ratio: legacy, Source: "legacy"}
	if r.DefaultScale != nil {
		q.Base.Scale = r.DefaultScale
		q.Configured = true
	}
	if b, ok := r.Bases[name]; ok {
		q.Base = b
		q.Configured = true
	}
	if v := r.GroupRatios[group]; v != nil {
		q.Ratio = *v
		q.Source = "channel"
		q.Configured = true
	}
	if v := r.GroupModelRatios[group][name]; v != nil {
		q.Ratio = *v
		q.Source = "model"
		q.Configured = true
	}
	if capSpec, ok := r.Capabilities[name]; ok && !capSpec.IsEmpty() {
		copied := capSpec
		q.Capability = &copied
	}
	if q.Base.Scale != nil {
		q.Ratio *= *q.Base.Scale
	}
	return q
}
func (b ChannelBase) TokenRates() (float64, float64) {
	return *b.Input / (2 * operation_setting.USDExchangeRate), *b.Output / *b.Input
}
func (b ChannelBase) RequestRate() float64 { return *b.Request / operation_setting.USDExchangeRate }

// Snapshots are immutable. Avoid decoding the entire catalog per request.
type ChannelPriceBook struct {
	Rules    []ChannelPricingRule `json:"rules"`
	Revision string               `json:"revision"`
	byID     map[int]ChannelPricingRule
	raw      string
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
	raw := common.OptionMap[channelPricingOptionKey]
	common.OptionMapRWMutex.RUnlock()
	if raw == "" {
		raw = "[]"
	}
	if cachedChannelPrices != nil && cachedChannelPrices.raw == raw {
		return cachedChannelPrices, nil
	}
	book := &ChannelPriceBook{raw: raw, Revision: priceRevision(raw), byID: map[int]ChannelPricingRule{}}
	if err := common.Unmarshal([]byte(raw), &book.Rules); err != nil {
		return nil, err
	}
	if _, err := normalizeChannelPricingRules(book.Rules); err != nil {
		return nil, err
	}
	for _, r := range book.Rules {
		book.byID[r.ChannelID] = r
	}
	cachedChannelPrices = book
	return book, nil
}
func (b *ChannelPriceBook) Rule(id int) ChannelPricingRule {
	r := b.byID[id]
	r.ChannelID = id
	return r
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

// AllowsGroup reports whether userGroup is permitted to see and route to
// passage channelID. An empty AllowedGroups slice leaves visibility open to all
// groups connected to the underlying channel.
func (b *ChannelPriceBook) AllowsGroup(channelID int, userGroup string) bool {
	if b == nil || channelID <= 0 {
		return true
	}
	if userGroup == "" {
		userGroup = "default"
	}
	rule, exists := b.byID[channelID]
	if !exists || len(rule.AllowedGroups) == 0 {
		return true
	}
	return slices.Contains(rule.AllowedGroups, userGroup)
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
// model-level ModelAllowedGroups, and per-group GroupDisabledModels.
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
		return true
	}
	candidates := pricingModelCandidates(modelName)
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
	return true
}

// PublicLabel returns the customer-safe passage label without leaking internal
// upstream vendor remarks.
func (b *ChannelPriceBook) PublicLabel(channelID int) string {
	if b != nil {
		if label := strings.TrimSpace(b.byID[channelID].Label); label != "" {
			return label
		}
	}
	return fmt.Sprintf("Passage #%d", channelID)
}

func (b *ChannelPriceBook) CapabilityForModel(channelID int, modelName string) *ChannelModelCapability {
	if b == nil || channelID <= 0 || modelName == "" {
		return nil
	}
	rule, exists := b.byID[channelID]
	if !exists || len(rule.Capabilities) == 0 {
		return nil
	}
	if capSpec, ok := rule.Capabilities[modelName]; ok && !capSpec.IsEmpty() {
		copied := capSpec
		return &copied
	}
	if normalized := ratio_setting.RoutingMatchModelName(modelName); normalized != "" && normalized != modelName {
		if capSpec, ok := rule.Capabilities[normalized]; ok && !capSpec.IsEmpty() {
			copied := capSpec
			return &copied
		}
	}
	return nil
}

// SupportsRequestSpec checks whether passage channelID supports the requested
// resolution, output format, and aspect ratio on modelName. When unsupported,
// it returns false along with the mismatched dimension and allowed values.
func (b *ChannelPriceBook) SupportsRequestSpec(channelID int, modelName, resolution, outputFormat, aspectRatio string) (ok bool, dimension string, requested string, supported string) {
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
	return true, "", "", ""
}
func SelectedChannelPrice(id int, group, name string) (ChannelQuote, error) {
	book, err := ChannelPrices()
	if err != nil {
		return ChannelQuote{}, err
	}
	return book.quoteForRequest(id, group, name), nil
}

func (book *ChannelPriceBook) quoteForRequest(id int, group, name string) ChannelQuote {
	if group == "" {
		group = "default"
	}
	rule := book.Rule(id)
	if normalized := ratio_setting.RoutingMatchModelName(name); normalized != "" && normalized != name {
		// Resolve a model alias independently at each pricing layer.
		if _, exact := rule.Bases[name]; !exact {
			if b, found := rule.Bases[normalized]; found {
				rule.Bases = map[string]ChannelBase{name: b}
			}
		}
		if rules := rule.GroupModelRatios[group]; rules[name] == nil && rules[normalized] != nil {
			rule.GroupModelRatios = map[string]map[string]*float64{group: {name: rules[normalized]}}
		}
		if _, exactCap := rule.Capabilities[name]; !exactCap {
			if capSpec, found := rule.Capabilities[normalized]; found {
				rule.Capabilities = map[string]ChannelModelCapability{name: capSpec}
			}
		}
	}
	quote := rule.Quote(group, name, 1)
	// A model on a priced channel requires an explicit choice for all viewers.
	// Never expose another account's rate or use it to calculate this quote.
	if !quote.Configured {
		quote.Configured = len(rule.GroupRatios) > 0
		for _, models := range book.Rule(id).GroupModelRatios {
			if models[name] != nil || models[ratio_setting.RoutingMatchModelName(name)] != nil {
				quote.Configured = true
				break
			}
		}
	}
	return quote
}

// Selection is required for the entire model when any available route has
// a tariff or discount. Check before random routing, including aliases.
func (book *ChannelPriceBook) RequiresSelection(account, name string, routes []string) (bool, error) {
	var candidates []int
	for _, rule := range book.Rules {
		if !book.AllowsGroupModel(rule.ChannelID, account, name) {
			continue
		}
		if !book.quoteForRequest(rule.ChannelID, account, name).Configured {
			continue
		}
		if !common.MemoryCacheEnabled {
			candidates = append(candidates, rule.ChannelID)
		} else if IsChannelEnabledForAnyGroupModel(routes, name, rule.ChannelID) {
			return true, nil
		}
	}
	if len(candidates) == 0 || len(routes) == 0 {
		return false, nil
	}
	// Check all routes at once. A lookup error must never enable automatic billing.
	names := []string{name}
	if normalized := ratio_setting.RoutingMatchModelName(name); normalized != "" && normalized != name {
		names = append(names, normalized)
	}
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
	rules := make([]ChannelPricingRule, 0, len(book.Rules)+1)
	for _, old := range book.Rules {
		if old.ChannelID != rule.ChannelID {
			rules = append(rules, old)
		}
	}
	if rule.ChannelID <= 0 {
		return errors.New("invalid channel")
	}
	if rule.DefaultScale != nil || rule.Label != "" || len(rule.AllowedGroups)+len(rule.ModelAllowedGroups)+len(rule.GroupDisabledModels)+len(rule.Capabilities)+len(rule.Bases)+len(rule.GroupRatios)+len(rule.GroupModelRatios) > 0 {
		rules = append(rules, rule)
	}
	if _, err = normalizeChannelPricingRules(rules); err != nil {
		return err
	}
	encoded, err := common.Marshal(rules)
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

// SyncChannelRoutingGroups ensures explicitGroups are present in channel.Group
// and rebuilds abilities for channelID. When openToAllGroups is non-empty and
// channel.Group already contains "default", openToAllGroups are also merged so
// an open-to-all passage routes every defined customer group out of the box.
func SyncChannelRoutingGroups(channelID int, explicitGroups []string, openToAllGroups []string) error {
	if channelID <= 0 {
		return nil
	}
	cleanExplicit := cleanRoutingGroupNames(explicitGroups)
	cleanOpen := cleanRoutingGroupNames(openToAllGroups)
	if len(cleanExplicit) == 0 && len(cleanOpen) == 0 {
		return nil
	}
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
		merged := slices.Clone(existing)
		for _, g := range cleanExplicit {
			if !slices.Contains(merged, g) {
				merged = append(merged, g)
			}
		}
		if len(cleanOpen) > 0 && slices.Contains(existing, "default") {
			for _, g := range cleanOpen {
				if !slices.Contains(merged, g) {
					merged = append(merged, g)
				}
			}
		}
		if len(merged) == len(existing) {
			return nil
		}
		channel.Group = strings.Join(merged, ",")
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
		BumpSyncTopic(SyncTopicChannels)
	}
	return nil
}

// SyncPublicChannelsForGroups appends newly created customer groups onto every
// public channel (channels whose Group contains "default" and that do not carry
// a restrictive AllowedGroups list in ChannelPricingRules), keeping private
// VIP passages strictly isolated.
func SyncPublicChannelsForGroups(groups []string) error {
	clean := cleanRoutingGroupNames(groups)
	if len(clean) == 0 {
		return nil
	}
	book, err := ChannelPrices()
	if err != nil {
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
			if len(book.Rule(ch.Id).AllowedGroups) > 0 {
				continue
			}
			existing := splitChannelGroups(ch.Group)
			if !slices.Contains(existing, "default") {
				continue
			}
			merged := slices.Clone(existing)
			for _, g := range clean {
				if !slices.Contains(merged, g) {
					merged = append(merged, g)
				}
			}
			if len(merged) == len(existing) {
				continue
			}
			ch.Group = strings.Join(merged, ",")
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
		BumpSyncTopic(SyncTopicChannels)
	}
	return nil
}

// SyncAllDefinedGroupsToPublicChannels reconciles all currently defined
// customer user groups in GroupRatio onto every open-to-all public channel so
// historical or migrated user groups can route immediately without manual
// channel edits.
func SyncAllDefinedGroupsToPublicChannels() error {
	allGroups := ratio_setting.GetGroupRatioCopy()
	names := make([]string, 0, len(allGroups))
	for g := range allGroups {
		if g != "" && g != "auto" {
			names = append(names, g)
		}
	}
	return SyncPublicChannelsForGroups(names)
}
