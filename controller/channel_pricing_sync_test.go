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
	prevOptionMap := common.OptionMap
	prevGroupRatio := ratio_setting.GetGroupRatioCopy()
	prevModelPrice := ratio_setting.GetModelPriceCopy()
	model.DB = sqliteDB
	model.LOG_DB = sqliteDB
	common.RedisEnabled = false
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

	// 2. Saving exclusive pricing & per-model group rules on privCh syncs allowed groups into privCh.Group & abilities
	book, err := model.ChannelPrices()
	require.NoError(t, err)
	rate := 0.75
	putPayload, err := common.Marshal(map[string]any{
		"revision": book.Revision,
		"confirm":  true,
		"rule": model.ChannelPricingRule{
			ChannelID:           privCh.Id,
			Label:               "Official Full Passage",
			AllowedGroups:       []string{"vip1"},
			ModelAllowedGroups:  map[string][]string{"doubao-seedance-2.5": {"vip1"}},
			GroupDisabledModels: map[string][]string{"default": {"doubao-seedance-2.5"}},
			GroupRatios:         map[string]*float64{"vip1": &rate},
		},
	})
	require.NoError(t, err)
	wPut := httptest.NewRecorder()
	cPut, _ := gin.CreateTestContext(wPut)
	cPut.Request = httptest.NewRequest(http.MethodPut, "/api/option/channel_pricing", bytes.NewReader(putPayload))
	UpdateChannelPricing(cPut)
	require.Equal(t, http.StatusOK, wPut.Code, wPut.Body.String())

	// 3. Creating a brand-new group "studio_new" via UpdateOperationOption("groups") automatically appends it to pubCh, NOT privCh!
	groupBody := `{"updates":[{"key":"GroupRatio","value":"{\"default\":1,\"vip1\":0.85,\"studio_new\":0.9}"}]}`
	wGrp := httptest.NewRecorder()
	cGrp, _ := gin.CreateTestContext(wGrp)
	cGrp.Request = httptest.NewRequest(http.MethodPut, "/api/operations/groups", strings.NewReader(groupBody))
	UpdateOperationOption("groups")(cGrp)
	require.Equal(t, http.StatusOK, wGrp.Code, wGrp.Body.String())

	var reloadedPub, reloadedPriv model.Channel
	require.NoError(t, model.DB.First(&reloadedPub, pubCh.Id).Error)
	require.NoError(t, model.DB.First(&reloadedPriv, privCh.Id).Error)
	assert.Contains(t, strings.Split(reloadedPub.Group, ","), "studio_new")
	assert.NotContains(t, strings.Split(reloadedPriv.Group, ","), "studio_new")

	var pubStudioAbilities, privStudioAbilities int64
	require.NoError(t, model.DB.Model(&model.Ability{}).Where("channel_id = ? AND `group` = ?", pubCh.Id, "studio_new").Count(&pubStudioAbilities).Error)
	require.NoError(t, model.DB.Model(&model.Ability{}).Where("channel_id = ? AND `group` = ?", privCh.Id, "studio_new").Count(&privStudioAbilities).Error)
	assert.EqualValues(t, 1, pubStudioAbilities)
	assert.EqualValues(t, 0, privStudioAbilities)

	// 4. Restricted whitelist-only customer group is NOT auto-synced onto public channels
	prevRestricted := setting.RestrictedGroups2JSONString()
	t.Cleanup(func() { _ = setting.UpdateRestrictedGroupsByJSONString(prevRestricted) })
	wlBody := `{"updates":[{"key":"GroupRatio","value":"{\"default\":1,\"vip1\":0.85,\"studio_new\":0.9,\"custom_wl\":0.7}"},{"key":"RestrictedGroups","value":"[\"custom_wl\"]"}]}`
	wWL := httptest.NewRecorder()
	cWL, _ := gin.CreateTestContext(wWL)
	cWL.Request = httptest.NewRequest(http.MethodPut, "/api/operations/groups", strings.NewReader(wlBody))
	UpdateOperationOption("groups")(cWL)
	require.Equal(t, http.StatusOK, wWL.Code, wWL.Body.String())
	require.NoError(t, model.DB.First(&reloadedPub, pubCh.Id).Error)
	assert.NotContains(t, strings.Split(reloadedPub.Group, ","), "custom_wl")

	// 5. Multi-upstream Passage aggregates backup upstream channel and syncs routing groups across all members
	backupCh := &model.Channel{
		Name:   "Public Backup Upstream B",
		Type:   constant.ChannelTypeOpenAI,
		Key:    "sk-pub-b",
		Status: common.ChannelStatusEnabled,
		Models: "wan3.0-video",
		Group:  "default",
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
			ChannelID:    pubCh.Id,
			ChannelIDs:   []int{pubCh.Id, backupCh.Id},
			Label:        "稳定视频通道",
			DefaultScale: &defRate,
			GroupRatios:  map[string]*float64{"custom_wl": &rate},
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
	assert.Contains(t, strings.Split(reloadedBackup.Group, ","), "custom_wl")
	assert.Contains(t, strings.Split(reloadedBackup.Group, ","), "studio_new")

	// 6. Deleting a user group still referenced by passage rules or users is rejected with HTTP 400
	delRefBody := `{"updates":[{"key":"GroupRatio","value":"{\"default\":1,\"studio_new\":0.9,\"custom_wl\":0.7}"}]}`
	wDel := httptest.NewRecorder()
	cDel, _ := gin.CreateTestContext(wDel)
	cDel.Request = httptest.NewRequest(http.MethodPut, "/api/operations/groups", strings.NewReader(delRefBody))
	UpdateOperationOption("groups")(cDel)
	assert.Equal(t, http.StatusBadRequest, wDel.Code)
}
