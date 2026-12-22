package controller

import (
	"github.com/QuantumNous/new-api/service"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/authz"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestCxyOpsDelegation(t *testing.T) {
	root := setupChannelCreateTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.AuthzRole{}, &model.CasbinRule{}))
	common.IsMasterNode = true
	require.NoError(t, authz.Init(model.DB))
	common.IsMasterNode = false
	const target = 732
	actions := []string{"pricing", "members", "groups", "announcements", "usage", "balance"}
	registered := authz.Capabilities(target, common.RoleAdminUser)["operations"]
	require.Len(t, registered, len(actions))
	for _, action := range actions {
		permission := authz.Permission{Resource: "operations", Action: action}
		check := func(id, role int) int {
			r := gin.New()
			r.GET("/", func(c *gin.Context) { c.Set("role", role); c.Set("id", id) }, middleware.RequirePermission(permission), func(c *gin.Context) { c.Status(http.StatusNoContent) })
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
			return w.Code
		}
		require.False(t, registered[action])
		require.Equal(t, 204, check(root, common.RoleRootUser))
		require.Equal(t, 403, check(target, common.RoleAdminUser))
		require.NoError(t, authz.SetUserPermissionsInTx(model.DB, target, authz.PermissionsMap{"operations": {action: true}}))
		require.NoError(t, authz.ReloadPolicy())
		require.Equal(t, 204, check(target, common.RoleAdminUser))
		require.Equal(t, 403, check(target+1, common.RoleAdminUser))
		require.Equal(t, 403, check(target, common.RoleCommonUser))
		for _, other := range actions {
			require.Equal(t, other == action, authz.Can(target, common.RoleAdminUser, authz.Permission{Resource: "operations", Action: other}))
		}
		for _, p := range []authz.Permission{authz.ChannelSecretView, authz.ChannelSensitiveWrite} {
			require.False(t, authz.Can(target, common.RoleAdminUser, p))
		}
		require.NoError(t, authz.SetUserPermissionsInTx(model.DB, target, authz.PermissionsMap{"operations": {}}))
		require.NoError(t, authz.ReloadPolicy())
		require.Equal(t, 403, check(target, common.RoleAdminUser))
	}
}

func TestCxyOpsScopedOptions(t *testing.T) {
	old := common.OptionMap
	common.OptionMap = map[string]string{"Notice": "new", "GroupRatio": `{"default":1}`, "TopupGroupRatio": "protected", "SMTPAccount": "protected", "SessionSecret": "protected"}
	t.Cleanup(func() { common.OptionMap = old })
	for _, test := range []struct{ scope, want, other string }{
		{"groups", "GroupRatio", "Notice"},
		{"announcements", "Notice", "GroupRatio"},
	} {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest("GET", "/", nil)
		GetOperationOptions(test.scope)(c)
		require.Equal(t, 200, w.Code)
		require.Contains(t, w.Body.String(), test.want)
		require.NotContains(t, w.Body.String(), "protected")
		require.NotContains(t, w.Body.String(), test.other)
		for _, key := range []string{test.other, "TopupGroupRatio", "SMTPAccount", "UserPermissions", "ModelRatio", "Notice ", "console_setting.api_info", "PasswordLoginEnabled", "group_ratio_setting.group_ratio"} {
			w = httptest.NewRecorder()
			c, _ = gin.CreateTestContext(w)
			c.Request = httptest.NewRequest("PUT", "/", strings.NewReader(`{"key":"`+key+`","value":"true"}`))
			UpdateOperationOption(test.scope)(c)
			require.Equal(t, 403, w.Code, key)
		}
	}
	for _, tc := range []struct {
		k, v string
		ok   bool
	}{
		{"GroupRatio", `{"default":1,"vip":0.7}`, true},
		{"GroupRatio", `{"vip":-1}`, false},
		{"GroupRatio", `{"default":null}`, false},
		{"GroupGroupRatio", `{"vip":{"default":0}}`, true},
		{"GroupGroupRatio", `{"vip":{"default":-1}}`, false},
		{"GroupGroupRatio", "null", false},
		{"AutoGroups", `["default","vip"]`, true},
		{"AutoGroups", `["",null]`, false},
		{"UserUsableGroups", `{"vip":"member"}`, true},
		{"UserUsableGroups", "[]", false},
		{"group_ratio_setting.group_special_usable_group", `{"vip":{"+:other":"test"}}`, true},
		{"MaxTokenAutoGroups", "-2", false},
		{"console_setting.announcements_enabled", "1", false},
		{"DefaultUseAutoGroup", "true", true},
		{"Notice", "Update", true},
		{"Notice", "", true},
	} {
		require.Equal(t, tc.ok, validOperationValue(tc.k, tc.v), tc.k+tc.v)
	}
	_, err := service.NormalizeAccessTokenScopes(1, common.RoleRootUser, []string{"operations:pricing"})
	require.Error(t, err)
}

func TestCxyOpsGroupChangesAtomic(t *testing.T) {
	id := setupChannelCreateTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.Option{}, &model.SystemTask{}))
	old := common.OptionMap
	common.OptionMap = map[string]string{}
	t.Cleanup(func() { common.OptionMap = old })
	update := func(body string) int {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Set("id", id)
		c.Set("role", common.RoleAdminUser)
		c.Request = httptest.NewRequest("PUT", "/api/operations/groups", strings.NewReader(body))
		UpdateOperationOption("groups")(c)
		return w.Code
	}
	require.Equal(t, 400, update(`{"updates":[{"key":"DefaultUseAutoGroup","value":true},{"key":"GroupRatio","value":"{-}"}]}`))
	require.Equal(t, 403, update(`{"updates":[{"key":"DefaultUseAutoGroup","value":true},{"key":"Notice","value":"example"}]}`))
	require.Equal(t, 400, update(`{"updates":[{"key":"DefaultUseAutoGroup","value":true},{"key":"DefaultUseAutoGroup","value":false}]}`))
	var count int64
	require.NoError(t, model.DB.Model(&model.Option{}).Count(&count).Error)
	require.Zero(t, count)
	require.Empty(t, common.OptionMap)
	require.Equal(t, 200, update(`{"updates":[{"key":"DefaultUseAutoGroup","value":false},{"key":"MaxTokenAutoGroups","value":5}]}`))
	require.NoError(t, model.DB.Model(&model.Option{}).Count(&count).Error)
	require.Equal(t, int64(2), count)
	require.Equal(t, "false", common.OptionMap["DefaultUseAutoGroup"])
	require.Equal(t, "5", common.OptionMap["MaxTokenAutoGroups"])
}

func TestCxyOpsNoResetOrUnauthorisedAssignment(t *testing.T) {
	setupChannelCreateTest(t)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest("PATCH", "/api/option/model_pricing", strings.NewReader(`{"changes":[{"model_name":"demo","reset":true}]}`))
	c.Set("id", 874)
	c.Set("role", common.RoleAdminUser)
	UpdateModelPricingConfig(c)
	require.Equal(t, 403, w.Code)
	require.True(t, allowUserGroupChange(c, "default", "default"))
	require.False(t, allowUserGroupChange(c, "default", "vip"))
}

func TestCxyOpsPermissionVersion(t *testing.T) {
	root := setupChannelCreateTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.CasbinRule{}, &model.AuthzRole{}))
	require.NoError(t, authz.Init(model.DB))
	actor := &model.User{Role: common.RoleAdminUser, Username: "qa-operator", AffCode: "opsqa17", Status: common.UserStatusEnabled, AuthVersion: 7}
	require.NoError(t, model.DB.Create(actor).Error)
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Set("id", root)
	c.Set("role", common.RoleRootUser)
	for _, enabled := range []bool{true, false} {
		previous := actor.AuthVersion
		actor.AdminPermissions = map[string]map[string]bool{"operations": {"usage": enabled}}
		touched, err := updateExistingAdminPermissions(c, model.DB, actor, previous)
		require.NoError(t, err)
		require.True(t, touched)
		require.Equal(t, previous+1, actor.AuthVersion)
		require.NoError(t, authz.ReloadPolicy())
		require.Equal(t, enabled, authz.Can(actor.Id, actor.Role, authz.OperationsUsage))
		require.NoError(t, model.DB.First(actor, actor.Id).Error)
		require.Equal(t, previous+1, actor.AuthVersion)
	}
	c.Set("role", common.RoleAdminUser)
	_, err := updateExistingAdminPermissions(c, model.DB, actor, actor.AuthVersion)
	require.Error(t, err)
}
