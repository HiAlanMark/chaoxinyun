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

// Base prices belong to the channel. A group overrides only the discount,
// never another group's base. Variable tariffs keep all provider dimensions.
type ChannelBase struct {
	Request *float64 `json:"request_cny,omitempty"`
	Input   *float64 `json:"input_cny,omitempty"`
	Output  *float64 `json:"output_cny,omitempty"`
	Scale   *float64 `json:"scale,omitempty"`
}
type ChannelPricingRule struct {
	// DefaultScale multiplies the model's configured tariff. A model-specific
	// rate or an existing absolute base replaces it, never multiplies it again.
	DefaultScale     *float64                       `json:"default_scale,omitempty"`
	ChannelID        int                            `json:"channel_id"`
	Label            string                         `json:"label,omitempty"`
	Bases            map[string]ChannelBase         `json:"bases,omitempty"`
	GroupRatios      map[string]*float64            `json:"group_ratios,omitempty"`
	GroupModelRatios map[string]map[string]*float64 `json:"group_model_ratios,omitempty"`
}

type ChannelQuote struct {
	ChannelID  int         `json:"channel_id"`
	Label      string      `json:"label,omitempty"`
	Ratio      float64     `json:"ratio"`
	Source     string      `json:"source"`
	Base       ChannelBase `json:"base"`
	Configured bool        `json:"configured,omitempty"`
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
	if rule.DefaultScale != nil || rule.Label != "" || len(rule.Bases)+len(rule.GroupRatios)+len(rule.GroupModelRatios) > 0 {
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
