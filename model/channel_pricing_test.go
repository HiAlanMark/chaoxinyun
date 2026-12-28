package model

import (
	"math"
	"path/filepath"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/dto"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestChannelPricingIsolationAndRevision(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Option{}))
	prev := common.OptionMap
	common.OptionMap = map[string]string{}
	t.Cleanup(func() { common.OptionMap = prev; DB.Where("key = ?", channelPricingOptionKey).Delete(&Option{}) })
	book, err := ChannelPrices()
	require.NoError(t, err)
	a, b, vip, special, free := 2., 3., .8, .6, 0.
	r := ChannelPricingRule{ChannelID: 21, Label: "route A", Bases: map[string]ChannelBase{"m": {Request: &a}}, GroupRatios: map[string]*float64{"vip": &vip}, GroupModelRatios: map[string]map[string]*float64{"vip": {"m": &special}, "trial": {"m": &free}}}
	require.NoError(t, UpdateChannelPricingRule(r, book.Revision))
	require.ErrorIs(t, UpdateChannelPricingRule(r, book.Revision), ErrChannelPricesChanged)
	first, err := SelectedChannelPrice(21, "vip", "m")
	require.NoError(t, err)
	require.Equal(t, .6, first.Ratio)
	book, err = ChannelPrices()
	require.NoError(t, err)
	require.NoError(t, UpdateChannelPricingRule(ChannelPricingRule{ChannelID: 22, Bases: map[string]ChannelBase{"m": {Request: &b}}, GroupRatios: r.GroupRatios}, book.Revision))
	book, err = ChannelPrices()
	require.NoError(t, err)
	p := Pricing{ModelName: "m", QuotaType: 1, ModelPrice: 10, Bindings: []PricingBinding{{ID: 22, Group: "vip"}, {ID: 21, Group: "vip"}, {ID: 23, Group: "other"}}}
	rows := p.Offers(book, "vip", map[string]float64{"vip": .5}, .5)
	require.Len(t, rows, 2)
	for i, want := range []float64{1.2, 2.4} {
		require.InDelta(t, want, rows[i].Price.ModelPrice*rows[i].Ratio*operation_setting.USDExchangeRate, 1e-9)
	}
	raw, err := common.Marshal(rows)
	require.NoError(t, err)
	require.NotContains(t, string(raw), "trial")
	require.NotContains(t, string(raw), "group_ratios")
	require.Equal(t, 10., p.ModelPrice)
	require.Equal(t, .8, r.Quote("vip", "other", .3).Ratio)
	require.Equal(t, .3, r.Quote("default", "m", .3).Ratio)
	require.Zero(t, r.Quote("trial", "m", .3).Ratio)
	require.NoError(t, UpdateChannelPricingRule(ChannelPricingRule{ChannelID: 21}, book.Revision))
	require.Equal(t, .6, first.Ratio)
	q, err := SelectedChannelPrice(21, "vip", "m")
	require.NoError(t, err)
	require.False(t, q.Configured)
}
func TestChannelPricingValidation(t *testing.T) {
	for _, v := range []float64{-.1, 10.01, math.Inf(1), math.NaN()} {
		_, err := normalizeChannelPricingRules([]ChannelPricingRule{{ChannelID: 1, GroupRatios: map[string]*float64{"g": &v}}})
		require.Error(t, err)
	}
	for _, s := range []string{
		`null`,
		`[{"channel_id":1,"group_ratios":{"g":null}}]`,
		`[{"channel_id":1,"bases":{"m":{"input_cny":0,"output_cny":1}}}]`,
		`[{"channel_id":1},{"channel_id":1}]`,
		`[{"channel_id":1,"channel_ids":[1,2]},{"channel_id":3,"channel_ids":[2,3]}]`,
	} {
		require.Error(t, validateOptionValue(channelPricingOptionKey, s))
	}
}

func TestChannelPricingTwoLayers(t *testing.T) {
	rate, markup, group, special, free, flat := .6, 1.2, .8, .7, 0., 5.
	a := ChannelPricingRule{
		ChannelID:        1,
		ChannelIDs:       []int{1, 101},
		Label:            "精品通道",
		DefaultScale:     &rate,
		GroupRatios:      map[string]*float64{"vip": &group},
		GroupModelRatios: map[string]map[string]*float64{"vip": {"wan": &special}, "trial": {"wan": &free}},
		Bases:            map[string]ChannelBase{"deepseek": {Scale: &markup}, "manual": {Request: &flat}},
	}
	b := ChannelPricingRule{ChannelID: 2, Label: "普通通道", DefaultScale: &markup}
	book := &ChannelPriceBook{byID: map[int]ChannelPricingRule{1: a, 101: a, 2: b}}
	// Upstream #1 and backup upstream #101 belong to the same Passage #1 ("精品通道")
	// and deduplicate into a single unified customer offer at the exact direct discount.
	p := Pricing{
		ModelName:  "wan",
		QuotaType:  1,
		ModelPrice: 10 / operation_setting.USDExchangeRate,
		Bindings: []PricingBinding{
			{ID: 1, Group: "default"},
			{ID: 101, Group: "vip"},
			{ID: 2, Group: "default"},
			{ID: 3, Group: "restricted"},
		},
	}
	// Direct override (never multiply DefaultScale * GroupRatio):
	// Passage #1: vip model override = 0.7 -> 10 * 0.7 = 7.0 CNY
	// Passage #2: vip has no override on Passage #2, so vip's global accountRate = 0.9 overrides Passage #2's default 1.2 -> 10 * 0.9 = 9.0 CNY
	rows := p.Offers(book, "vip", map[string]float64{"vip": .45, "default": .25}, .9)
	require.Len(t, rows, 2)
	assert.Equal(t, 1, rows[0].ChannelID)
	assert.Equal(t, "精品通道", rows[0].Label)
	for i, want := range []float64{7.0, 9.0} {
		assert.InDelta(t, want, rows[i].Price.ModelPrice*operation_setting.USDExchangeRate*rows[i].Ratio, 1e-9)
		assert.Equal(t, []string{"vip"}, rows[i].Price.EnableGroup)
	}
	assert.Equal(t, []string{"vip", "default"}, rows[0].RoutingGroups)
	// Default user group on Passage #1 gets DefaultScale (0.6 -> 6.0 CNY), and on Passage #2 gets 1.2 (12.0 CNY)
	defaultRows := p.Offers(book, "default", map[string]float64{"default": 1}, 1)
	require.Len(t, defaultRows, 2)
	assert.InDelta(t, 6.0, defaultRows[0].Price.ModelPrice*operation_setting.USDExchangeRate*defaultRows[0].Ratio, 1e-9)
	assert.InDelta(t, 12.0, defaultRows[1].Price.ModelPrice*operation_setting.USDExchangeRate*defaultRows[1].Ratio, 1e-9)

	delete(book.byID, 2)
	inherited := p.Offers(book, "vip", map[string]float64{"vip": .45, "default": .25}, .9)
	require.Len(t, inherited, 2)
	assert.True(t, inherited[1].Configured)
	assert.Equal(t, .9, inherited[1].Ratio)
	book.byID[1] = ChannelPricingRule{ChannelID: 1, ChannelIDs: []int{1, 101}, GroupModelRatios: map[string]map[string]*float64{"other": {"wan": &free}}}
	book.byID[101] = book.byID[1]
	shared := p.Offers(book, "vip", map[string]float64{"vip": .45, "default": .25}, .9)
	require.True(t, shared[0].Configured)
	require.Equal(t, .9, shared[0].Ratio)
	delete(book.byID, 1)
	delete(book.byID, 101)
	original := p.Offers(book, "vip", map[string]float64{"vip": .45, "default": .25}, .9)
	assert.False(t, original[1].Configured)
	assert.Equal(t, .25, original[1].Ratio)

	// Direct non-stacking Quote verification:
	assert.InDelta(t, .8, a.Quote("vip", "ali", .9).Ratio, 1e-10)
	assert.InDelta(t, .8, a.Quote("vip", "deepseek", .9).Ratio, 1e-10)
	assert.InDelta(t, 1.2, a.Quote("default", "deepseek", 1).Ratio, 1e-10)
	assert.InDelta(t, .8, a.Quote("vip", "manual", .9).Ratio, 1e-10)
	assert.Zero(t, a.Quote("trial", "wan", 1).Ratio)
	for _, price := range []Pricing{{QuotaType: 1}, {QuotaType: 0}, {BillingExpr: "variable"}} {
		assert.True(t, price.AcceptsBase(ChannelBase{Scale: &markup}))
	}
	for _, bad := range []float64{-1, 101, math.Inf(1), math.NaN()} {
		_, err := normalizeChannelPricingRules([]ChannelPricingRule{{ChannelID: 1, DefaultScale: &bad}})
		require.Error(t, err)
	}
}

func TestCanonicalPublicModelIDAndResolution(t *testing.T) {
	cases := map[string]string{
		"doubao-seedance-2-5-260628":                 "doubao-seedance-2.5",
		"doubao-seedance-2-5-betydance":              "doubao-seedance-2.5",
		"tcs-seedance-2.5":                           "doubao-seedance-2.5",
		"tcs-seedance-2-5-bety":                      "doubao-seedance-2.5",
		"seedance-2-5":                               "doubao-seedance-2.5",
		"doubao-seedance-2-5-flash-261115":           "doubao-seedance-2.5-flash",
		"doubao-seedance-2-5-flash-261115-betydance": "doubao-seedance-2.5-flash",
		"doubao-seedance-2-0-260128":                 "doubao-seedance-2.0",
		"doubao-seedance-2-0-260128-betydance":       "doubao-seedance-2.0",
		"tcs-seedance-2.0":                           "doubao-seedance-2.0",
		"seedance-2-0":                               "doubao-seedance-2.0",
		"doubao-seedance-2-0-fast-260128":            "doubao-seedance-2.0-fast",
		"doubao-seedance-2-0-fast-260129-betydance":  "doubao-seedance-2.0-fast",
		"doubao-seedance-2-0-mini-260615":            "doubao-seedance-2.0-mini",
		"doubao-seedance-2-0-mini-260616-betydance":  "doubao-seedance-2.0-mini",
		"seedance-2.0-lite":                          "doubao-seedance-2.0-lite",
		"wan3.0":                                     "wan3.0-video",
		"wan2.7":                                     "wan2.7-t2v",
		"minimax-h3-fast":                            "MiniMax-H3-Fast",
		"MINIMAX-H3":                                 "MiniMax-H3",
		"happywan-prime":                             "happywan-prime",
		"vendor/custom-model":                        "vendor/custom-model",
	}
	for input, expected := range cases {
		assert.Equal(t, expected, CanonicalPublicModelID(input, false), input)
	}
	assert.Equal(t, "wan2.7-i2v", CanonicalPublicModelID("wan2.7", true))
}

func TestPassageVisibilityIsolationAndSpecValidation(t *testing.T) {
	rules, err := normalizeChannelPricingRules([]ChannelPricingRule{
		{
			ChannelID:     11,
			Label:         "Official Full Passage",
			AllowedGroups: []string{"vip", "enterprise"},
			Capabilities: map[string]ChannelModelCapability{
				"doubao-seedance-2.5": {
					Resolutions: []string{"1080P", "4K"},
					Formats:     []string{"MP4", "MOV"},
					Ratios:      []string{"16:9", "9:16", "adaptive"},
					Note:        "Full spec",
				},
			},
		},
		{
			ChannelID:     9,
			Label:         "Standard Passage",
			AllowedGroups: []string{"default", "vip"},
			Capabilities: map[string]ChannelModelCapability{
				"doubao-seedance-2.5": {
					Resolutions: []string{"480P", "720P"},
					Formats:     []string{"MP4"},
					Ratios:      []string{"16:9", "9:16"},
					Note:        "Fixed ratio MP4",
				},
			},
		},
	})
	require.NoError(t, err)
	byID := make(map[int]ChannelPricingRule, len(rules))
	for _, r := range rules {
		byID[r.ChannelID] = r
	}
	book := &ChannelPriceBook{byID: byID}

	// Visibility isolation: unconfigured passages (e.g. #12) default to closed for all user groups
	assert.False(t, book.AllowsGroup(11, ""))
	assert.False(t, book.AllowsGroup(11, "default"))
	assert.True(t, book.AllowsGroup(11, "vip"))
	assert.True(t, book.AllowsGroup(9, "default"))
	assert.False(t, book.AllowsGroup(12, "default"))
	assert.False(t, book.AllowsGroup(12, "vip"))

	p := Pricing{
		ModelName:  "doubao-seedance-2.5",
		QuotaType:  1,
		ModelPrice: 1,
		Bindings: []PricingBinding{
			{ID: 11, Group: "default"},
			{ID: 11, Group: "vip"},
			{ID: 9, Group: "default"},
			{ID: 9, Group: "vip"},
		},
	}
	defaultOffers := p.Offers(book, "default", map[string]float64{"default": 1, "vip": 0.8}, 1)
	require.Len(t, defaultOffers, 1)
	assert.Equal(t, 9, defaultOffers[0].ChannelID)
	assert.Equal(t, []string{"480P", "720P"}, defaultOffers[0].Capability.Resolutions)

	vipOffers := p.Offers(book, "vip", map[string]float64{"default": 1, "vip": 0.8}, 0.8)
	require.Len(t, vipOffers, 2)

	// Per-passage request specification validation
	ok, dim, reqVal, supVal := book.SupportsRequestSpec(9, "doubao-seedance-2.5", "720p", "mp4", "16:9")
	assert.True(t, ok)
	assert.Empty(t, dim)
	assert.Empty(t, reqVal)
	assert.Empty(t, supVal)

	ok, dim, reqVal, supVal = book.SupportsRequestSpec(9, "doubao-seedance-2.5", "4K", "mp4", "16:9")
	assert.False(t, ok)
	assert.Equal(t, "resolution", dim)
	assert.Equal(t, "4K", reqVal)
	assert.Equal(t, "480P / 720P", supVal)

	ok, dim, _, supVal = book.SupportsRequestSpec(9, "doubao-seedance-2.5", "720P", "mov", "16:9")
	assert.False(t, ok)
	assert.Equal(t, "output_format", dim)
	assert.Equal(t, "MP4", supVal)

	ok, dim, _, supVal = book.SupportsRequestSpec(9, "doubao-seedance-2.5", "720P", "mp4", "adaptive")
	assert.False(t, ok)
	assert.Equal(t, "ratio", dim)
	assert.Equal(t, "16:9 / 9:16", supVal)

	// Duration boundary validation
	durBook := &ChannelPriceBook{byID: map[int]ChannelPricingRule{
		9: {
			ChannelID: 9,
			Capabilities: map[string]ChannelModelCapability{
				"doubao-seedance-2.5": {Duration: "5-15s"},
			},
		},
	}}
	ok, _, _, _ = durBook.SupportsRequestSpecWithDuration(9, "doubao-seedance-2.5", "", "", "", 10)
	assert.True(t, ok)
	ok, dim, reqVal, supVal = durBook.SupportsRequestSpecWithDuration(9, "doubao-seedance-2.5", "", "", "", 25)
	assert.False(t, ok)
	assert.Equal(t, "duration", dim)
	assert.Equal(t, "25s", reqVal)
	assert.Equal(t, "5-15s", supVal)

	// Restricted whitelist-only customer group isolation
	prevRestricted := setting.RestrictedGroups2JSONString()
	require.NoError(t, setting.UpdateRestrictedGroupsByJSONString(`["whitelist_only"]`))
	t.Cleanup(func() { _ = setting.UpdateRestrictedGroupsByJSONString(prevRestricted) })
	assert.False(t, book.AllowsGroup(9, "whitelist_only"))
	assert.False(t, book.AllowsGroupModel(9, "whitelist_only", "doubao-seedance-2.5"))
	wlDiscount := 0.75
	wlBook := &ChannelPriceBook{byID: map[int]ChannelPricingRule{
		9: {
			ChannelID:        9,
			GroupModelRatios: map[string]map[string]*float64{"whitelist_only": {"doubao-seedance-2.5": &wlDiscount}},
		},
	}}
	assert.True(t, wlBook.AllowsGroupModel(9, "whitelist_only", "doubao-seedance-2.5"))
	assert.False(t, wlBook.AllowsGroupModel(9, "whitelist_only", "wan3.0-video"))

	// ChannelSatisfiesFilters enforcement
	prev := common.OptionMap
	raw, err := common.Marshal(rules)
	require.NoError(t, err)
	common.OptionMap = map[string]string{channelPricingOptionKey: string(raw)}
	t.Cleanup(func() { common.OptionMap = prev })

	ch11 := &Channel{Id: 11}
	ch9 := &Channel{Id: 9}
	sat, failedKind := ChannelSatisfiesFilters(ch11, "doubao-seedance-2.5", []dto.ChannelFilter{{Kind: dto.FilterPassageAccess, UserGroup: "default"}})
	assert.False(t, sat)
	assert.Equal(t, dto.FilterPassageAccess, failedKind)
	sat, _ = ChannelSatisfiesFilters(ch11, "doubao-seedance-2.5", []dto.ChannelFilter{{Kind: dto.FilterPassageAccess, UserGroup: "vip"}})
	assert.True(t, sat)
	sat, failedKind = ChannelSatisfiesFilters(ch9, "doubao-seedance-2.5", []dto.ChannelFilter{{Kind: dto.FilterPassageCapability, Resolution: "4K"}})
	assert.False(t, sat)
	assert.Equal(t, dto.FilterPassageCapability, failedKind)
	sat, _ = ChannelSatisfiesFilters(ch11, "doubao-seedance-2.5", []dto.ChannelFilter{{Kind: dto.FilterPassageCapability, Resolution: "4K", OutputFormat: "mov"}})
	assert.True(t, sat)

	// Per-(passage x model x userGroup) fine-grained open/close isolation
	fineRules, err := normalizeChannelPricingRules([]ChannelPricingRule{
		{
			ChannelID:     3,
			Label:         "High-Speed Passage",
			AllowedGroups: []string{"default", "vip", "trial"},
			ModelAllowedGroups: map[string][]string{
				"happywan-prime": {"vip"},
			},
			GroupDisabledModels: map[string][]string{
				"trial": {"wan3.0-video"},
			},
		},
		{
			ChannelID:     8,
			Label:         "Trial Open Passage",
			AllowedGroups: []string{"trial"},
		},
	})
	require.NoError(t, err)
	fineBook := &ChannelPriceBook{byID: map[int]ChannelPricingRule{3: fineRules[0], 8: fineRules[1]}}
	assert.True(t, fineBook.AllowsGroupModel(3, "vip", "happywan-prime"))
	assert.False(t, fineBook.AllowsGroupModel(3, "default", "happywan-prime"))
	assert.False(t, fineBook.AllowsGroupModel(3, "trial", "happywan-prime"))

	assert.True(t, fineBook.AllowsGroupModel(3, "default", "wan3.0-video"))
	assert.True(t, fineBook.AllowsGroupModel(3, "vip", "wan3.0-video"))
	assert.False(t, fineBook.AllowsGroupModel(3, "trial", "wan3.0-video"))
	// Canonical alias resolution ("wan3.0" -> "wan3.0-video") is also enforced consistently
	assert.False(t, fineBook.AllowsGroupModel(3, "trial", "wan3.0"))

	wanPricing := Pricing{
		ModelName:  "wan3.0-video",
		QuotaType:  1,
		ModelPrice: 1,
		Bindings: []PricingBinding{
			{ID: 3, Group: "trial"},
			{ID: 8, Group: "trial"},
		},
	}
	trialOffers := wanPricing.Offers(fineBook, "trial", map[string]float64{"trial": 0.9}, 0.9)
	require.Len(t, trialOffers, 1)
	assert.Equal(t, 8, trialOffers[0].ChannelID)

	rawFine, err := common.Marshal(fineRules)
	require.NoError(t, err)
	common.OptionMap = map[string]string{channelPricingOptionKey: string(rawFine)}
	ch3 := &Channel{Id: 3}
	sat, failedKind = ChannelSatisfiesFilters(ch3, "wan3.0-video", []dto.ChannelFilter{{Kind: dto.FilterPassageAccess, UserGroup: "trial"}})
	assert.False(t, sat)
	assert.Equal(t, dto.FilterPassageAccess, failedKind)
	sat, _ = ChannelSatisfiesFilters(ch3, "wan3.0-video", []dto.ChannelFilter{{Kind: dto.FilterPassageAccess, UserGroup: "default"}})
	assert.True(t, sat)
}

func TestTokenChannelBindingSchemaMigrationSQLiteAndPostgres(t *testing.T) {
	// 1. SQLite fresh AutoMigrate (run twice for idempotency) + legacy table upgrade AutoMigrate (run twice)
	freshPath := filepath.Join(t.TempDir(), "fresh.sqlite")
	freshSQLite, err := gorm.Open(sqlite.Open(freshPath), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, freshSQLite.AutoMigrate(&Token{}))
	require.NoError(t, freshSQLite.AutoMigrate(&Token{}))
	sqliteTok := &Token{UserId: 1, Key: "sqlitekeyfresh12345678901234567890123456789012", Name: "bound-sqlite", Status: 1, ChannelId: 11}
	require.NoError(t, freshSQLite.Create(sqliteTok).Error)
	var loadedSQLite Token
	require.NoError(t, freshSQLite.First(&loadedSQLite, sqliteTok.Id).Error)
	assert.Equal(t, 11, loadedSQLite.ChannelId)

	legacyPath := filepath.Join(t.TempDir(), "legacy.sqlite")
	legacySQLite, err := gorm.Open(sqlite.Open(legacyPath), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, legacySQLite.Exec(`CREATE TABLE tokens (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id INTEGER,
		key CHAR(48),
		status INTEGER DEFAULT 1,
		name VARCHAR(255)
	)`).Error)
	require.NoError(t, legacySQLite.Exec(`INSERT INTO tokens (user_id, key, status, name) VALUES (7, 'legacysqlitekey1234567890123456789012345678901', 1, 'legacy-key')`).Error)
	require.NoError(t, legacySQLite.AutoMigrate(&Token{}))
	require.NoError(t, legacySQLite.AutoMigrate(&Token{}))
	var upgraded Token
	require.NoError(t, legacySQLite.Where("name = ?", "legacy-key").First(&upgraded).Error)
	assert.Equal(t, 0, upgraded.ChannelId)
	require.NoError(t, legacySQLite.Model(&upgraded).Select("channel_id").Updates(map[string]any{"channel_id": 8}).Error)
	require.NoError(t, legacySQLite.First(&upgraded, upgraded.Id).Error)
	assert.Equal(t, 8, upgraded.ChannelId)

	// 2. PostgreSQL AutoMigrate (run twice for idempotency) + Insert / Update / Reset ChannelId round-trip
	require.NoError(t, DB.AutoMigrate(&Token{}))
	require.NoError(t, DB.AutoMigrate(&Token{}))
	pgTok := &Token{
		UserId:         99,
		Key:            "pgboundtokenkey12345678901234567890123456789012",
		Status:         common.TokenStatusEnabled,
		Name:           "bound-pg",
		ExpiredTime:    -1,
		UnlimitedQuota: true,
		ChannelId:      11,
	}
	require.NoError(t, pgTok.Insert())
	t.Cleanup(func() { DB.Delete(&Token{}, pgTok.Id) })

	fetched, err := GetTokenByIds(pgTok.Id, 99)
	require.NoError(t, err)
	assert.Equal(t, 11, fetched.ChannelId)

	fetched.ChannelId = 0
	require.NoError(t, fetched.Update())
	reloaded, err := GetTokenByIds(pgTok.Id, 99)
	require.NoError(t, err)
	assert.Equal(t, 0, reloaded.ChannelId)
}

func TestSyncChannelRoutingGroupsAndPublicChannelIsolation(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&Option{}, &Channel{}, &Ability{}))
	if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		// Simulate legacy varchar(64) schema and verify migrateChannelGroupToText widens it to text
		require.NoError(t, DB.Exec(`ALTER TABLE channels ALTER COLUMN "group" TYPE varchar(64)`).Error)
		require.NoError(t, migrateChannelGroupToText())
	}
	prev := common.OptionMap
	common.OptionMap = map[string]string{channelPricingOptionKey: "[]"}
	InvalidatePricingCache()
	t.Cleanup(func() {
		common.OptionMap = prev
		InvalidatePricingCache()
		DB.Where("key = ?", channelPricingOptionKey).Delete(&Option{})
	})

	publicCh := &Channel{
		Name:   "Public Standard Passage",
		Type:   constant.ChannelTypeOpenAI,
		Key:    "sk-test-public",
		Status: common.ChannelStatusEnabled,
		Models: "doubao-seedance-2.5",
		Group:  "default,vip",
	}
	privateCh := &Channel{
		Name:   "VIP Exclusive Passage",
		Type:   constant.ChannelTypeOpenAI,
		Key:    "sk-test-private",
		Status: common.ChannelStatusEnabled,
		Models: "doubao-seedance-2.5",
		Group:  "default,vip",
	}
	unconfiguredCh := &Channel{
		Name:   "Newly Added Unconfigured Passage",
		Type:   constant.ChannelTypeOpenAI,
		Key:    "sk-test-unconfigured",
		Status: common.ChannelStatusEnabled,
		Models: "doubao-seedance-2.5",
		Group:  "default,vip",
	}
	require.NoError(t, DB.Create(publicCh).Error)
	require.NoError(t, DB.Create(privateCh).Error)
	require.NoError(t, DB.Create(unconfiguredCh).Error)
	t.Cleanup(func() {
		_ = publicCh.DeleteAbilities()
		_ = privateCh.DeleteAbilities()
		_ = unconfiguredCh.DeleteAbilities()
		DB.Delete(&Channel{}, publicCh.Id)
		DB.Delete(&Channel{}, privateCh.Id)
		DB.Delete(&Channel{}, unconfiguredCh.Id)
	})
	require.NoError(t, publicCh.UpdateAbilities(nil))
	require.NoError(t, privateCh.UpdateAbilities(nil))
	require.NoError(t, unconfiguredCh.UpdateAbilities(nil))

	explicitManyGroups := []string{
		"default", "vip", "vip1", "VIP2", "svip", "standard", "professional",
		"flagship", "enterprise", "wanlian", "NanjingJujing", "HangzhouJujing",
		"sanling-shuzhi", "private-wdlfw", "tcs-seedance", "r1_default", "r4_default",
		"r4_77421", "xialinming", "xunliukeji", "tokenyang", "test", "cxy",
		"标准", "微信：勇敢的心", "partner-a", "migrated-b",
	}
	book, err := ChannelPrices()
	require.NoError(t, err)
	require.NoError(t, UpdateChannelPricingRule(ChannelPricingRule{
		ChannelID:     publicCh.Id,
		Label:         "Multi-Group Passage",
		AllowedGroups: explicitManyGroups,
	}, book.Revision))

	book, err = ChannelPrices()
	require.NoError(t, err)
	require.NoError(t, UpdateChannelPricingRule(ChannelPricingRule{
		ChannelID:     privateCh.Id,
		Label:         "Official Full Passage",
		AllowedGroups: []string{"vip"},
	}, book.Revision))

	// 1. Reconciling channels against ChannelPricingRules keeps 25+ groups (>220 chars) on publicCh,
	// removes unauthorized "default" from privateCh, and closes unconfiguredCh to 0 groups + 0 abilities!
	require.NoError(t, SyncAllDefinedGroupsToPublicChannels())

	var reloadedPublic, reloadedPrivate, reloadedUnconfigured Channel
	require.NoError(t, DB.First(&reloadedPublic, publicCh.Id).Error)
	require.NoError(t, DB.First(&reloadedPrivate, privateCh.Id).Error)
	require.NoError(t, DB.First(&reloadedUnconfigured, unconfiguredCh.Id).Error)
	assert.Greater(t, len(reloadedPublic.Group), 200)
	assert.Contains(t, splitChannelGroups(reloadedPublic.Group), "partner-a")
	assert.Contains(t, splitChannelGroups(reloadedPublic.Group), "微信：勇敢的心")
	assert.Equal(t, []string{"vip"}, splitChannelGroups(reloadedPrivate.Group))
	assert.Equal(t, "", reloadedUnconfigured.Group)

	var pubAbilityCount, privDefaultAbilities, unconfAbilities int64
	require.NoError(t, DB.Model(&Ability{}).Where("channel_id = ? AND \"group\" = ?", publicCh.Id, "partner-a").Count(&pubAbilityCount).Error)
	require.NoError(t, DB.Model(&Ability{}).Where("channel_id = ? AND \"group\" = ?", privateCh.Id, "default").Count(&privDefaultAbilities).Error)
	require.NoError(t, DB.Model(&Ability{}).Where("channel_id = ?", unconfiguredCh.Id).Count(&unconfAbilities).Error)
	assert.EqualValues(t, 1, pubAbilityCount)
	assert.EqualValues(t, 0, privDefaultAbilities)
	assert.EqualValues(t, 0, unconfAbilities)

	// 2. Deleting the last remaining user group ("vip") from privateCh persists closed_all_groups=true and clears Group + Abilities!
	book, err = ChannelPrices()
	require.NoError(t, err)
	require.NoError(t, UpdateChannelPricingRule(ChannelPricingRule{
		ChannelID:       privateCh.Id,
		ClosedAllGroups: true,
	}, book.Revision))
	require.NoError(t, ReplaceChannelRoutingGroups(privateCh.Id, nil))

	book, err = ChannelPrices()
	require.NoError(t, err)
	assert.True(t, book.Rule(privateCh.Id).ClosedAllGroups)
	assert.False(t, book.AllowsGroup(privateCh.Id, "vip"))
	require.NoError(t, DB.First(&reloadedPrivate, privateCh.Id).Error)
	assert.Equal(t, "", reloadedPrivate.Group)
	var privTotalAbilities int64
	require.NoError(t, DB.Model(&Ability{}).Where("channel_id = ?", privateCh.Id).Count(&privTotalAbilities).Error)
	assert.EqualValues(t, 0, privTotalAbilities)

	// 3. Also verify SQLite compatibility for ReplaceChannelRoutingGroups (add -> remove down to 0 groups)
	sqliteDB, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "sync_groups.sqlite")), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, sqliteDB.AutoMigrate(&Option{}, &Channel{}, &Ability{}))
	origDB := DB
	DB = sqliteDB
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	defer func() {
		DB = origDB
		common.SetDatabaseTypes(common.DatabaseTypePostgreSQL, common.DatabaseTypePostgreSQL)
	}()
	sqCh := &Channel{Name: "SQLite Passage", Type: constant.ChannelTypeOpenAI, Key: "sk-sq", Status: common.ChannelStatusEnabled, Models: "wan3.0-video", Group: "default,sqlite-vip"}
	require.NoError(t, DB.Create(sqCh).Error)
	require.NoError(t, sqCh.UpdateAbilities(nil))
	require.NoError(t, ReplaceChannelRoutingGroups(sqCh.Id, []string{"sqlite-vip"}))
	var sqReloaded Channel
	require.NoError(t, DB.First(&sqReloaded, sqCh.Id).Error)
	assert.Equal(t, "sqlite-vip", sqReloaded.Group)
	require.NoError(t, ReplaceChannelRoutingGroups(sqCh.Id, nil))
	require.NoError(t, DB.First(&sqReloaded, sqCh.Id).Error)
	assert.Equal(t, "", sqReloaded.Group)
	var sqAbilities int64
	require.NoError(t, DB.Model(&Ability{}).Where("channel_id = ?", sqCh.Id).Count(&sqAbilities).Error)
	assert.EqualValues(t, 0, sqAbilities)
}
