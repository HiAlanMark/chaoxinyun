package controller

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func configureTokenAutoGroupsTest(t *testing.T, maxCount string, autoGroups string) {
	t.Helper()
	originalMax := setting.GetMaxTokenAutoGroups()
	originalAutoGroups := setting.AutoGroups2JsonString()
	originalUsableGroups := setting.UserUsableGroups2JSONString()
	originalRatios := ratio_setting.GroupRatio2JSONString()
	require.NoError(t, setting.UpdateMaxTokenAutoGroups(maxCount))
	require.NoError(t, setting.UpdateAutoGroupsByJsonString(autoGroups))
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"default":"Default","vip":"VIP"}`))
	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"default":1,"vip":1}`))
	t.Cleanup(func() {
		require.NoError(t, setting.UpdateMaxTokenAutoGroups(stringInt(originalMax)))
		require.NoError(t, setting.UpdateAutoGroupsByJsonString(originalAutoGroups))
		require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(originalUsableGroups))
		require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(originalRatios))
	})
}

func stringInt(value int) string {
	return fmt.Sprintf("%d", value)
}

func setupTokenAutoGroupsControllerTest(t *testing.T) *model.User {
	t.Helper()
	db := setupTokenControllerTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.User{}))
	user := &model.User{
		Id:       101,
		Username: "token-auto-user",
		Password: "password",
		Group:    "default",
		Status:   common.UserStatusEnabled,
	}
	require.NoError(t, db.Create(user).Error)
	return user
}

func baseAutoTokenRequest(name string) map[string]any {
	return map[string]any{
		"name":              name,
		"expired_time":      -1,
		"remain_quota":      0,
		"unlimited_quota":   true,
		"group":             "auto",
		"cross_group_retry": true,
	}
}

func newTokenAutoGroupsAuthenticatedContext(t *testing.T, method string, target string, body any, userID int) (*gin.Context, *httptest.ResponseRecorder) {
	t.Helper()
	ctx, recorder := newAuthenticatedContext(t, method, target, body, userID)
	common.SetContextKey(ctx, constant.ContextKeyUserGroup, "default")
	return ctx, recorder
}

func TestAddTokenEmptyAutoGroupsInheritGlobalAuto(t *testing.T) {
	tests := []struct {
		name         string
		includeField bool
		value        any
	}{
		{name: "omitted"},
		{name: "null", includeField: true, value: nil},
		{name: "empty array", includeField: true, value: []string{}},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			configureTokenAutoGroupsTest(t, "5", `["default","vip"]`)
			user := setupTokenAutoGroupsControllerTest(t)
			request := baseAutoTokenRequest("create-" + test.name)
			if test.includeField {
				request["auto_groups"] = test.value
			}

			ctx, recorder := newTokenAutoGroupsAuthenticatedContext(t, http.MethodPost, "/api/token/", request, user.Id)
			AddToken(ctx)

			response := decodeAPIResponse(t, recorder)
			require.True(t, response.Success, response.Message)
			var token model.Token
			require.NoError(t, model.DB.Where("name = ?", request["name"]).First(&token).Error)
			assert.Empty(t, token.AutoGroups)
			assert.True(t, token.CrossGroupRetry)
			payload, err := common.Marshal(buildMaskedTokenResponse(&token))
			require.NoError(t, err)
			var responseData map[string]any
			require.NoError(t, common.Unmarshal(payload, &responseData))
			assert.Nil(t, responseData["auto_groups"])
		})
	}
}

func TestAddTokenPersistsOrderedAutoGroupsSnapshot(t *testing.T) {
	configureTokenAutoGroupsTest(t, "5", `["default","vip"]`)
	origModelRatio := ratio_setting.ModelRatio2JSONString()
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(`{"gpt-4o":1}`))
	t.Cleanup(func() { _ = ratio_setting.UpdateModelRatioByJSONString(origModelRatio) })
	user := setupTokenAutoGroupsControllerTest(t)
	request := baseAutoTokenRequest("ordered-snapshot")
	request["auto_groups"] = []string{"vip", "default"}

	ctx, recorder := newTokenAutoGroupsAuthenticatedContext(t, http.MethodPost, "/api/token/", request, user.Id)
	AddToken(ctx)
	require.True(t, decodeAPIResponse(t, recorder).Success)

	var token model.Token
	require.NoError(t, model.DB.Where("name = ?", "ordered-snapshot").First(&token).Error)
	assert.JSONEq(t, `["vip","default"]`, token.AutoGroups)

	getCtx, getRecorder := newTokenAutoGroupsAuthenticatedContext(t, http.MethodGet, "/api/token/"+stringInt(token.Id), nil, user.Id)
	getCtx.Params = append(getCtx.Params, gin.Param{Key: "id", Value: stringInt(token.Id)})
	GetToken(getCtx)
	getResponse := decodeAPIResponse(t, getRecorder)
	require.True(t, getResponse.Success)
	var data struct {
		AutoGroups []string `json:"auto_groups"`
	}
	require.NoError(t, common.Unmarshal(getResponse.Data, &data))
	assert.Equal(t, []string{"vip", "default"}, data.AutoGroups)
}

func TestUpdateTokenAutoGroupsTriStateAndNonAutoCleanup(t *testing.T) {
	tests := []struct {
		name               string
		includeField       bool
		value              any
		group              string
		expectedAutoGroups string
		expectedRetry      bool
	}{
		{name: "omitted preserves", group: "auto", expectedAutoGroups: `["vip","default"]`, expectedRetry: true},
		{name: "null inherits", includeField: true, value: nil, group: "auto", expectedRetry: true},
		{name: "empty inherits", includeField: true, value: []string{}, group: "auto", expectedRetry: true},
		{name: "non auto clears and disables retry", includeField: true, value: []string{"vip"}, group: "default"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			configureTokenAutoGroupsTest(t, "5", `["default","vip"]`)
			user := setupTokenAutoGroupsControllerTest(t)
			token := seedToken(t, model.DB, user.Id, "update-auto", "update-auto-key")
			token.Group = "auto"
			token.CrossGroupRetry = true
			require.NoError(t, token.SetAutoGroups([]string{"vip", "default"}))
			require.NoError(t, model.DB.Save(token).Error)

			request := baseAutoTokenRequest("updated-auto")
			request["id"] = token.Id
			request["status"] = common.TokenStatusEnabled
			request["group"] = test.group
			if test.includeField {
				request["auto_groups"] = test.value
			}
			ctx, recorder := newTokenAutoGroupsAuthenticatedContext(t, http.MethodPut, "/api/token/", request, user.Id)
			UpdateToken(ctx)
			response := decodeAPIResponse(t, recorder)
			require.True(t, response.Success, response.Message)

			var updated model.Token
			require.NoError(t, model.DB.First(&updated, token.Id).Error)
			if test.expectedAutoGroups == "" {
				assert.Empty(t, updated.AutoGroups)
			} else {
				assert.JSONEq(t, test.expectedAutoGroups, updated.AutoGroups)
			}
			assert.Equal(t, test.expectedRetry, updated.CrossGroupRetry)
		})
	}
}

func TestAddTokenRejectsInvalidAutoGroups(t *testing.T) {
	tests := []struct {
		name     string
		maxCount string
		groups   []string
	}{
		{name: "over limit", maxCount: "1", groups: []string{"default", "vip"}},
		{name: "duplicate", maxCount: "5", groups: []string{"default", "default"}},
		{name: "auto pseudo group", maxCount: "5", groups: []string{"auto"}},
		{name: "unavailable", maxCount: "5", groups: []string{"missing"}},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			configureTokenAutoGroupsTest(t, test.maxCount, `["default","vip"]`)
			user := setupTokenAutoGroupsControllerTest(t)
			request := baseAutoTokenRequest("invalid-" + test.name)
			request["auto_groups"] = test.groups

			ctx, recorder := newTokenAutoGroupsAuthenticatedContext(t, http.MethodPost, "/api/token/", request, user.Id)
			AddToken(ctx)

			response := decodeAPIResponse(t, recorder)
			assert.False(t, response.Success)
			var count int64
			require.NoError(t, model.DB.Model(&model.Token{}).Count(&count).Error)
			assert.Zero(t, count)
		})
	}
}

func TestGetTokenAutoGroupsReturnsFullFilteredGlobalOrderAndLimit(t *testing.T) {
	configureTokenAutoGroupsTest(t, "1", `["vip","missing","default"]`)
	user := setupTokenAutoGroupsControllerTest(t)

	ctx, recorder := newTokenAutoGroupsAuthenticatedContext(t, http.MethodGet, "/api/token/auto-groups", nil, user.Id)
	GetTokenAutoGroups(ctx)

	response := decodeAPIResponse(t, recorder)
	require.True(t, response.Success, response.Message)
	var data struct {
		Groups   []string `json:"groups"`
		MaxCount int      `json:"max_count"`
	}
	require.NoError(t, common.Unmarshal(response.Data, &data))
	assert.Equal(t, []string{"vip", "default"}, data.Groups)
	assert.Equal(t, 1, data.MaxCount)
}

func TestGetTokenPassagesAndTokenBindingAuthorization(t *testing.T) {
	configureTokenAutoGroupsTest(t, "5", `["default","vip"]`)
	origModelRatio := ratio_setting.ModelRatio2JSONString()
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(`{"gpt-4o":1}`))
	t.Cleanup(func() { _ = ratio_setting.UpdateModelRatioByJSONString(origModelRatio) })
	user := setupTokenAutoGroupsControllerTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.Channel{}, &model.Ability{}, &model.Option{}, &model.Model{}, &model.Vendor{}))

	chOpen := &model.Channel{
		Type:   constant.ChannelTypeOpenAI,
		Name:   "internal-supplier-secret-open",
		Key:    "k1",
		Status: common.ChannelStatusEnabled,
		Models: "gpt-4o",
		Group:  "default,vip",
	}
	chVipOnly := &model.Channel{
		Type:   constant.ChannelTypeOpenAI,
		Name:   "internal-supplier-secret-vip",
		Key:    "k2",
		Status: common.ChannelStatusEnabled,
		Models: "gpt-4o",
		Group:  "default,vip",
	}
	require.NoError(t, model.DB.Create(chOpen).Error)
	require.NoError(t, model.DB.Create(chVipOnly).Error)
	for _, ch := range []*model.Channel{chOpen, chVipOnly} {
		require.NoError(t, model.DB.Create(&model.Ability{ChannelId: ch.Id, Group: "default", Model: "gpt-4o", Enabled: true}).Error)
	}
	model.InvalidatePricingCache()
	t.Cleanup(model.InvalidatePricingCache)

	rulesRaw, err := common.Marshal([]model.ChannelPricingRule{
		{
			ChannelID:     chOpen.Id,
			Label:         "标准视频通道",
			AllowedGroups: []string{"default"},
			Capabilities: map[string]model.ChannelModelCapability{
				"gpt-4o": {Resolutions: []string{"480P", "720P"}},
			},
		},
		{
			ChannelID:     chVipOnly.Id,
			Label:         "专属全规格通道",
			AllowedGroups: []string{"vip"},
			Capabilities: map[string]model.ChannelModelCapability{
				"gpt-4o": {Resolutions: []string{"1080P", "4K"}},
			},
		},
	})
	require.NoError(t, err)
	prevOpts := common.OptionMap
	common.OptionMap = map[string]string{"ChannelPricingRules": string(rulesRaw)}
	t.Cleanup(func() { common.OptionMap = prevOpts })

	// 1. GET /api/token/passages hides internal supplier names and hides vip-only passage from default user
	ctx, recorder := newTokenAutoGroupsAuthenticatedContext(t, http.MethodGet, "/api/token/passages", nil, user.Id)
	GetTokenPassages(ctx)
	rawBody := recorder.Body.String()
	assert.NotContains(t, rawBody, "internal-supplier-secret")
	passagesResp := decodeAPIResponse(t, recorder)
	require.True(t, passagesResp.Success, passagesResp.Message)
	var passagesPayload struct {
		PricingGroup string `json:"pricing_group"`
		Passages     []struct {
			ChannelID int    `json:"channel_id"`
			Label     string `json:"label"`
		} `json:"passages"`
	}
	require.NoError(t, common.Unmarshal(passagesResp.Data, &passagesPayload))
	require.Len(t, passagesPayload.Passages, 1)
	assert.Equal(t, chOpen.Id, passagesPayload.Passages[0].ChannelID)
	assert.Equal(t, "标准视频通道", passagesPayload.Passages[0].Label)

	// 2. POST /api/token/ rejects binding to unauthorized passage chVipOnly
	badCreate := baseAutoTokenRequest("unauth-passage")
	badCreate["group"] = "default"
	badCreate["channel_id"] = chVipOnly.Id
	ctx, recorder = newTokenAutoGroupsAuthenticatedContext(t, http.MethodPost, "/api/token/", badCreate, user.Id)
	AddToken(ctx)
	assert.False(t, decodeAPIResponse(t, recorder).Success)

	// 3. POST /api/token/ succeeds when binding to visible passage chOpen
	goodCreate := baseAutoTokenRequest("bound-open-passage")
	goodCreate["group"] = "default"
	goodCreate["channel_id"] = chOpen.Id
	ctx, recorder = newTokenAutoGroupsAuthenticatedContext(t, http.MethodPost, "/api/token/", goodCreate, user.Id)
	AddToken(ctx)
	require.True(t, decodeAPIResponse(t, recorder).Success)

	var created model.Token
	require.NoError(t, model.DB.Where("name = ?", "bound-open-passage").First(&created).Error)
	assert.Equal(t, chOpen.Id, created.ChannelId)

	// 4. PUT /api/token/ rejects switching to unauthorized passage, allows resetting to 0 (Auto match)
	badUpdate := map[string]any{
		"id":              created.Id,
		"name":            created.Name,
		"expired_time":    -1,
		"unlimited_quota": true,
		"group":           "default",
		"channel_id":      chVipOnly.Id,
	}
	ctx, recorder = newTokenAutoGroupsAuthenticatedContext(t, http.MethodPut, "/api/token/", badUpdate, user.Id)
	UpdateToken(ctx)
	assert.False(t, decodeAPIResponse(t, recorder).Success)

	resetUpdate := map[string]any{
		"id":              created.Id,
		"name":            created.Name,
		"expired_time":    -1,
		"unlimited_quota": true,
		"group":           "default",
		"channel_id":      0,
	}
	ctx, recorder = newTokenAutoGroupsAuthenticatedContext(t, http.MethodPut, "/api/token/", resetUpdate, user.Id)
	UpdateToken(ctx)
	require.True(t, decodeAPIResponse(t, recorder).Success)
	require.NoError(t, model.DB.First(&created, created.Id).Error)
	assert.Equal(t, 0, created.ChannelId)

	// 5. GET /v1/models/:model enforces caller group & passage visibility (returns 200 when authorized, 404 when unauthorized)
	t.Setenv("LOG_SQL_DSN", "")
	require.NoError(t, model.InitLogDB())
	require.NoError(t, ratio_setting.UpdateModelRatioByJSONString(`{"gpt-4o":1,"vip-only-video":1}`))
	require.NoError(t, model.DB.Create(&model.Ability{ChannelId: chVipOnly.Id, Group: "default", Model: "vip-only-video", Enabled: true}).Error)
	model.InitChannelCache()
	model.InvalidatePricingCache()

	retOkCtx, retOkRec := newTokenAutoGroupsAuthenticatedContext(t, http.MethodGet, "/v1/models/gpt-4o", nil, user.Id)
	retOkCtx.Params = gin.Params{{Key: "model", Value: "gpt-4o"}}
	RetrieveModel(retOkCtx, constant.ChannelTypeOpenAI)
	assert.Equal(t, http.StatusOK, retOkRec.Code)

	retDenyCtx, retDenyRec := newTokenAutoGroupsAuthenticatedContext(t, http.MethodGet, "/v1/models/vip-only-video", nil, user.Id)
	retDenyCtx.Params = gin.Params{{Key: "model", Value: "vip-only-video"}}
	RetrieveModel(retDenyCtx, constant.ChannelTypeOpenAI)
	assert.Equal(t, http.StatusNotFound, retDenyRec.Code)
}
