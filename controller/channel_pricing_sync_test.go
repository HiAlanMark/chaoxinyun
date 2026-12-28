package controller

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestChannelPricingExposesAllGroupsAndAutoSyncsRoutingAbilities(t *testing.T) {
	gin.SetMode(gin.TestMode)

	sqliteDB, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "pricing_sync.sqlite")), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, sqliteDB.AutoMigrate(&model.Option{}, &model.Channel{}, &model.Ability{}, &model.Vendor{}, &model.Model{}, &model.User{}, &model.Log{}, &model.SystemTask{}))

	origDB := model.DB
	origLogDB := model.LOG_DB
	prevRedis := common.RedisEnabled
	prevMemCache := common.MemoryCacheEnabled
	prevOptionMap := common.OptionMap
	prevGroupRatio := ratio_setting.GetGroupRatioCopy()
	prevModelPrice := ratio_setting.GetModelPriceCopy()
	model.DB = sqliteDB
	model.LOG_DB = sqliteDB
	common.RedisEnabled = false
	common.MemoryCacheEnabled = true
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	common.OptionMap = map[string]string{
		"ChannelPricingRules": "[]",
		"GroupRatio":          `{"default":1,"vip1":0.85}`,
		"ModelPrice":          `{"wan3.0-video":1,"doubao-seedance-2.5":1}`,
	}
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"vip1":0.85}`))
	require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(`{"wan3.0-video":1,"doubao-seedance-2.5":1}`))
	model.InvalidatePricingCache()
	t.Cleanup(func() {
		model.DB = origDB
		model.LOG_DB = origLogDB
		common.RedisEnabled = prevRedis
		common.MemoryCacheEnabled = prevMemCache
		common.OptionMap = prevOptionMap
		if raw, mErr := common.Marshal(prevGroupRatio); mErr == nil {
			_ = ratio_setting.UpdateGroupRatioByJSONString(string(raw))
		}
		if raw, mErr := common.Marshal(prevModelPrice); mErr == nil {
			_ = ratio_setting.UpdateModelPriceByJSONString(string(raw))
		}
		model.InvalidatePricingCache()
	})

	pubCh := &model.Channel{
		Name:   "Public Video Passage",
		Type:   constant.ChannelTypeOpenAI,
		Key:    "sk-pub",
		Status: common.ChannelStatusEnabled,
		Models: "wan3.0-video",
		Group:  "default",
	}
	privCh := &model.Channel{
		Name:   "VIP Exclusive Passage",
		Type:   constant.ChannelTypeOpenAI,
		Key:    "sk-priv",
		Status: common.ChannelStatusEnabled,
		Models: "doubao-seedance-2.5",
		Group:  "vip1",
	}
	require.NoError(t, model.DB.Create(pubCh).Error)
	require.NoError(t, model.DB.Create(privCh).Error)
	require.NoError(t, pubCh.UpdateAbilities(nil))
	require.NoError(t, privCh.UpdateAbilities(nil))

	// 1. GetChannelPricing exposes all defined customer groups on both channels (even before vip1 is added to pubCh.Group)
	wGet := httptest.NewRecorder()
	cGet, _ := gin.CreateTestContext(wGet)
	cGet.Request = httptest.NewRequest(http.MethodGet, "/api/option/channel_pricing", nil)
	GetChannelPricing(cGet)
	require.Equal(t, http.StatusOK, wGet.Code)

	var getResp struct {
		Success bool `json:"success"`
		Data    struct {
			Revision string           `json:"revision"`
			Channels []pricingChannel `json:"channels"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(wGet.Body.Bytes(), &getResp))
	require.True(t, getResp.Success)
	require.Len(t, getResp.Data.Channels, 2)
	assert.Contains(t, getResp.Data.Channels[0].Groups, "vip1")
	assert.Contains(t, getResp.Data.Channels[1].Groups, "default")

	// 2. Saving exclusive pricing & per-model group rules on privCh syncs exact allowed groups into privCh.Group & abilities (and removes any non-allowed groups)
	book, err := model.ChannelPrices()
	require.NoError(t, err)
	assert.False(t, book.AllowsGroup(pubCh.Id, "default"), "unconfigured passages must default to closed for all user groups")
	rate := 0.75
	putPayload, err := common.Marshal(map[string]any{
		"revision": book.Revision,
		"confirm":  true,
		"rule": model.ChannelPricingRule{
			ChannelID:          privCh.Id,
			Label:              "Official Full Passage",
			AllowedGroups:      []string{"vip1"},
			ModelAllowedGroups: map[string][]string{"doubao-seedance-2.5": {"vip1"}},
			GroupRatios:        map[string]*float64{"vip1": &rate},
		},
	})
	require.NoError(t, err)
	wPut := httptest.NewRecorder()
	cPut, _ := gin.CreateTestContext(wPut)
	cPut.Request = httptest.NewRequest(http.MethodPut, "/api/option/channel_pricing", bytes.NewReader(putPayload))
	UpdateChannelPricing(cPut)
	require.Equal(t, http.StatusOK, wPut.Code, wPut.Body.String())

	// 3. Creating a brand-new group "studio_new" via UpdateOperationOption("groups") NEVER auto-opens passages (default closed until manually added!)
	groupBody := `{"updates":[{"key":"GroupRatio","value":"{\"default\":1,\"vip1\":0.85,\"studio_new\":0.9}"}]}`
	wGrp := httptest.NewRecorder()
	cGrp, _ := gin.CreateTestContext(wGrp)
	cGrp.Request = httptest.NewRequest(http.MethodPut, "/api/operations/groups", strings.NewReader(groupBody))
	UpdateOperationOption("groups")(cGrp)
	require.Equal(t, http.StatusOK, wGrp.Code, wGrp.Body.String())

	var reloadedPub, reloadedPriv model.Channel
	require.NoError(t, model.DB.First(&reloadedPub, pubCh.Id).Error)
	require.NoError(t, model.DB.First(&reloadedPriv, privCh.Id).Error)
	assert.NotContains(t, strings.Split(reloadedPub.Group, ","), "studio_new")
	assert.NotContains(t, strings.Split(reloadedPriv.Group, ","), "studio_new")

	var pubStudioAbilities, privStudioAbilities int64
	require.NoError(t, model.DB.Model(&model.Ability{}).Where("channel_id = ? AND `group` = ?", pubCh.Id, "studio_new").Count(&pubStudioAbilities).Error)
	require.NoError(t, model.DB.Model(&model.Ability{}).Where("channel_id = ? AND `group` = ?", privCh.Id, "studio_new").Count(&privStudioAbilities).Error)
	assert.EqualValues(t, 0, pubStudioAbilities)
	assert.EqualValues(t, 0, privStudioAbilities)

	// 4. Restricted whitelist-only customer group is also closed until explicitly authorized
	prevRestricted := setting.RestrictedGroups2JSONString()
	t.Cleanup(func() { _ = setting.UpdateRestrictedGroupsByJSONString(prevRestricted) })
	wlBody := `{"updates":[{"key":"GroupRatio","value":"{\"default\":1,\"vip1\":0.85,\"studio_new\":0.9,\"custom_wl\":0.7}"},{"key":"RestrictedGroups","value":"[\"custom_wl\"]"}]}`
	wWL := httptest.NewRecorder()
	cWL, _ := gin.CreateTestContext(wWL)
	cWL.Request = httptest.NewRequest(http.MethodPut, "/api/operations/groups", strings.NewReader(wlBody))
	UpdateOperationOption("groups")(cWL)
	require.Equal(t, http.StatusOK, wWL.Code, wWL.Body.String())

	// 5. Multi-upstream Passage aggregates backup upstream channel and syncs exact routing groups across all members
	backupCh := &model.Channel{
		Name:   "Public Backup Upstream B",
		Type:   constant.ChannelTypeOpenAI,
		Key:    "sk-pub-b",
		Status: common.ChannelStatusEnabled,
		Models: "wan3.0-video",
		Group:  "default,vip1",
	}
	require.NoError(t, model.DB.Create(backupCh).Error)
	require.NoError(t, backupCh.UpdateAbilities(nil))
	model.InvalidatePricingCache()

	book, err = model.ChannelPrices()
	require.NoError(t, err)
	defRate := 0.88
	multiPayload, err := common.Marshal(map[string]any{
		"revision": book.Revision,
		"confirm":  true,
		"rule": model.ChannelPricingRule{
			ChannelID:     pubCh.Id,
			ChannelIDs:    []int{pubCh.Id, backupCh.Id},
			Label:         "稳定视频通道",
			AllowedGroups: []string{"default", "studio_new"},
			DefaultScale:  &defRate,
			GroupRatios:   map[string]*float64{"custom_wl": &rate},
		},
	})
	require.NoError(t, err)
	wMulti := httptest.NewRecorder()
	cMulti, _ := gin.CreateTestContext(wMulti)
	cMulti.Request = httptest.NewRequest(http.MethodPut, "/api/option/channel_pricing", bytes.NewReader(multiPayload))
	UpdateChannelPricing(cMulti)
	require.Equal(t, http.StatusOK, wMulti.Code, wMulti.Body.String())

	var reloadedBackup model.Channel
	require.NoError(t, model.DB.First(&reloadedBackup, backupCh.Id).Error)
	assert.Equal(t, []string{"custom_wl", "default", "studio_new"}, strings.Split(reloadedBackup.Group, ","))

	// 6. Deleting user group "studio_new" from pubCh removes it from ChannelPricingRules, channels.group, AND abilities!
	book, err = model.ChannelPrices()
	require.NoError(t, err)
	removeStudioPayload, err := common.Marshal(map[string]any{
		"revision": book.Revision,
		"confirm":  true,
		"rule": model.ChannelPricingRule{
			ChannelID:     pubCh.Id,
			ChannelIDs:    []int{pubCh.Id, backupCh.Id},
			Label:         "稳定视频通道",
			AllowedGroups: []string{"default"},
			DefaultScale:  &defRate,
		},
	})
	require.NoError(t, err)
	wRem := httptest.NewRecorder()
	cRem, _ := gin.CreateTestContext(wRem)
	cRem.Request = httptest.NewRequest(http.MethodPut, "/api/option/channel_pricing", bytes.NewReader(removeStudioPayload))
	UpdateChannelPricing(cRem)
	require.Equal(t, http.StatusOK, wRem.Code, wRem.Body.String())

	require.NoError(t, model.DB.First(&reloadedPub, pubCh.Id).Error)
	require.NoError(t, model.DB.First(&reloadedBackup, backupCh.Id).Error)
	assert.Equal(t, "default", reloadedPub.Group)
	assert.Equal(t, "default", reloadedBackup.Group)
	require.NoError(t, model.DB.Model(&model.Ability{}).Where("channel_id = ? AND `group` = ?", pubCh.Id, "studio_new").Count(&pubStudioAbilities).Error)
	assert.EqualValues(t, 0, pubStudioAbilities)

	// 7. Deleting a user group still referenced by privCh ("vip1") is rejected with HTTP 400
	delRefBody := `{"updates":[{"key":"GroupRatio","value":"{\"default\":1,\"studio_new\":0.9,\"custom_wl\":0.7}"}]}`
	wDel := httptest.NewRecorder()
	cDel, _ := gin.CreateTestContext(wDel)
	cDel.Request = httptest.NewRequest(http.MethodPut, "/api/operations/groups", strings.NewReader(delRefBody))
	UpdateOperationOption("groups")(cDel)
	assert.Equal(t, http.StatusBadRequest, wDel.Code)

	// 8. Deleting the LAST remaining user group ("vip1") from privCh persists closed_all_groups=true, clears channels.group to "", and deletes all abilities!
	book, err = model.ChannelPrices()
	require.NoError(t, err)
	deleteLastPayload, err := common.Marshal(map[string]any{
		"revision": book.Revision,
		"confirm":  true,
		"rule": model.ChannelPricingRule{
			ChannelID:       privCh.Id,
			ClosedAllGroups: true,
		},
	})
	require.NoError(t, err)
	wDelLast := httptest.NewRecorder()
	cDelLast, _ := gin.CreateTestContext(wDelLast)
	cDelLast.Request = httptest.NewRequest(http.MethodPut, "/api/option/channel_pricing", bytes.NewReader(deleteLastPayload))
	UpdateChannelPricing(cDelLast)
	require.Equal(t, http.StatusOK, wDelLast.Code, wDelLast.Body.String())

	require.NoError(t, model.DB.First(&reloadedPriv, privCh.Id).Error)
	assert.Equal(t, "", reloadedPriv.Group)
	var privTotalAbilities int64
	require.NoError(t, model.DB.Model(&model.Ability{}).Where("channel_id = ?", privCh.Id).Count(&privTotalAbilities).Error)
	assert.EqualValues(t, 0, privTotalAbilities)

	wReload := httptest.NewRecorder()
	cReload, _ := gin.CreateTestContext(wReload)
	cReload.Request = httptest.NewRequest(http.MethodGet, "/api/option/channel_pricing", nil)
	GetChannelPricing(cReload)
	require.Equal(t, http.StatusOK, wReload.Code)
	var reloadResp struct {
		Success bool `json:"success"`
		Data    struct {
			Rules    []model.ChannelPricingRule `json:"rules"`
			Channels []pricingChannel           `json:"channels"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(wReload.Body.Bytes(), &reloadResp))
	var foundPrivRule *model.ChannelPricingRule
	for i := range reloadResp.Data.Rules {
		if reloadResp.Data.Rules[i].ChannelID == privCh.Id {
			foundPrivRule = &reloadResp.Data.Rules[i]
			break
		}
	}
	require.NotNil(t, foundPrivRule, "closed_all_groups rule must persist across reload")
	assert.True(t, foundPrivRule.ClosedAllGroups)
	assert.Empty(t, foundPrivRule.AllowedGroups)

	// 9. Verify master startup reconciliation with MemoryCacheEnabled=true never panics on empty channel.Group=""
	require.NoError(t, model.SyncAllDefinedGroupsToPublicChannels())
}

func TestChannelPricingAutoFetchAndRegisteredOnlyAddModels(t *testing.T) {
	gin.SetMode(gin.TestMode)

	sqliteDB, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "pricing_add_models.sqlite")), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, sqliteDB.AutoMigrate(&model.Option{}, &model.Channel{}, &model.Ability{}, &model.Vendor{}, &model.Model{}, &model.User{}, &model.Log{}, &model.SystemTask{}))

	origDB := model.DB
	origLogDB := model.LOG_DB
	prevRedis := common.RedisEnabled
	prevMemCache := common.MemoryCacheEnabled
	prevOptionMap := common.OptionMap
	prevModelPrice := ratio_setting.GetModelPriceCopy()
	model.DB = sqliteDB
	model.LOG_DB = sqliteDB
	common.RedisEnabled = false
	common.MemoryCacheEnabled = true
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	common.OptionMap = map[string]string{
		"ChannelPricingRules": "[]",
		"GroupRatio":          `{"default":1}`,
		"ModelPrice":          `{"happywan":1,"wan3.0-video":1,"doubao-seedance-2.5":1}`,
	}
	require.NoError(t, ratio_setting.UpdateModelPriceByJSONString(`{"happywan":1,"wan3.0-video":1,"doubao-seedance-2.5":1}`))
	model.InvalidatePricingCache()
	t.Cleanup(func() {
		model.DB = origDB
		model.LOG_DB = origLogDB
		common.RedisEnabled = prevRedis
		common.MemoryCacheEnabled = prevMemCache
		common.OptionMap = prevOptionMap
		if raw, mErr := common.Marshal(prevModelPrice); mErr == nil {
			_ = ratio_setting.UpdateModelPriceByJSONString(string(raw))
		}
		model.InvalidatePricingCache()
	})

	// Seed registered system models: happywan, wan3.0-video, doubao-seedance-2.5 are active (status=1),
	// while legacy-hidden is disabled (status=0) and deepseek-v4-1-flash-261214 is not registered at all.
	require.NoError(t, model.DB.Create(&model.Model{ModelName: "happywan", Status: 1, NameRule: model.NameRuleExact}).Error)
	require.NoError(t, model.DB.Create(&model.Model{ModelName: "wan3.0-video", Status: 1, NameRule: model.NameRuleExact}).Error)
	require.NoError(t, model.DB.Create(&model.Model{ModelName: "doubao-seedance-2.5", Status: 1, NameRule: model.NameRuleExact}).Error)
	require.NoError(t, model.DB.Model(&model.Model{}).Create(map[string]any{
		"model_name": "legacy-hidden",
		"status":     0,
		"name_rule":  model.NameRuleExact,
	}).Error)

	var requestedPaths []string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requestedPaths = append(requestedPaths, r.URL.Path)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
			"success": true,
			"data": [
				{"id": "happywan", "object": "model"},
				{"id": "wan3.0-video", "object": "model"},
				{"id": "deepseek-v4-1-flash-261214", "object": "model"},
				{"id": "legacy-hidden", "object": "model"}
			]
		}`))
	}))
	defer upstream.Close()

	baseURL := upstream.URL + "/v1"
	taskSetting := `{"task_plugin_key":"cxy-video"}`
	ch := &model.Channel{
		Name:    "浙引元朝",
		Type:    constant.ChannelTypeTaskPlugin,
		Key:     "sk-zheyin-test",
		Status:  common.ChannelStatusEnabled,
		BaseURL: &baseURL,
		Models:  "wan3.0-video",
		Group:   "default",
		Setting: &taskSetting,
	}
	require.NoError(t, model.DB.Create(ch).Error)
	require.NoError(t, ch.UpdateAbilities(nil))

	// 1. Auto-fetch hits /v1/models (not /v1/v1/models), identifies happywan as addable, wan3.0-video as already mounted, and flags unregistered IDs
	wFetch := httptest.NewRecorder()
	cFetch, _ := gin.CreateTestContext(wFetch)
	cFetch.Request = httptest.NewRequest(http.MethodPost, "/api/option/channel_pricing/fetch_models", strings.NewReader(`{"channel_id":1}`))
	FetchChannelPricingUpstreamModels(cFetch)
	require.Equal(t, http.StatusOK, wFetch.Code, wFetch.Body.String())
	assert.Equal(t, []string{"/v1/models"}, requestedPaths)

	var fetchResp struct {
		Success bool `json:"success"`
		Data    struct {
			AddableModels        []string `json:"addable_models"`
			AlreadyMountedModels []string `json:"already_mounted_models"`
			UnregisteredModels   []string `json:"unregistered_models"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(wFetch.Body.Bytes(), &fetchResp))
	require.True(t, fetchResp.Success)
	assert.Equal(t, []string{"happywan"}, fetchResp.Data.AddableModels)
	assert.Equal(t, []string{"wan3.0-video"}, fetchResp.Data.AlreadyMountedModels)
	assert.Equal(t, []string{"deepseek-v4-1-flash-261214", "legacy-hidden"}, fetchResp.Data.UnregisteredModels)

	// 2. Adding models strictly mounts ONLY registered system models and skips unregistered IDs
	wAdd := httptest.NewRecorder()
	cAdd, _ := gin.CreateTestContext(wAdd)
	cAdd.Request = httptest.NewRequest(
		http.MethodPost,
		"/api/option/channel_pricing/models",
		strings.NewReader(`{"channel_id":1,"models":["happywan","wan3.0-video","deepseek-v4-1-flash-261214","legacy-hidden"]}`),
	)
	AddChannelPricingModels(cAdd)
	require.Equal(t, http.StatusOK, wAdd.Code, wAdd.Body.String())

	var addResp struct {
		Success bool `json:"success"`
		Data    struct {
			AddedModels          []string `json:"added_models"`
			AlreadyMountedModels []string `json:"already_mounted_models"`
			UnregisteredModels   []string `json:"unregistered_models"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(wAdd.Body.Bytes(), &addResp))
	require.True(t, addResp.Success)
	assert.Equal(t, []string{"happywan"}, addResp.Data.AddedModels)
	assert.Equal(t, []string{"wan3.0-video"}, addResp.Data.AlreadyMountedModels)
	assert.Equal(t, []string{"deepseek-v4-1-flash-261214", "legacy-hidden"}, addResp.Data.UnregisteredModels)

	var reloaded model.Channel
	require.NoError(t, model.DB.First(&reloaded, ch.Id).Error)
	assert.ElementsMatch(t, []string{"wan3.0-video", "happywan"}, strings.Split(reloaded.Models, ","))
	// Because ch (#12 浙引元朝) has no allowed user groups configured yet, adding models keeps it closed to all user groups!
	assert.Equal(t, "", reloaded.Group)
	var unconfAbilities int64
	require.NoError(t, model.DB.Model(&model.Ability{}).Where("channel_id = ?", ch.Id).Count(&unconfAbilities).Error)
	assert.EqualValues(t, 0, unconfAbilities)

	// 3. GetChannelPricing immediately reflects the newly added model and system_models registry
	wGet := httptest.NewRecorder()
	cGet, _ := gin.CreateTestContext(wGet)
	cGet.Request = httptest.NewRequest(http.MethodGet, "/api/option/channel_pricing", nil)
	GetChannelPricing(cGet)
	require.Equal(t, http.StatusOK, wGet.Code)

	var getResp struct {
		Success bool `json:"success"`
		Data    struct {
			SystemModels []pricingSystemModel `json:"system_models"`
			Channels     []pricingChannel     `json:"channels"`
		} `json:"data"`
	}
	require.NoError(t, common.Unmarshal(wGet.Body.Bytes(), &getResp))
	require.True(t, getResp.Success)
	require.Len(t, getResp.Data.SystemModels, 3)
	require.Len(t, getResp.Data.Channels, 1)
	mountedNames := make([]string, 0, len(getResp.Data.Channels[0].Models))
	for _, m := range getResp.Data.Channels[0].Models {
		mountedNames = append(mountedNames, m.ModelName)
	}
	assert.Equal(t, []string{"happywan", "wan3.0-video"}, mountedNames)
}
