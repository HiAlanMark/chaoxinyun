package controller

import (
	"crypto/sha256"
	"fmt"
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/service/authz"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func delegatedChannelFixture(t *testing.T) (*model.User, service.AuthIdentity) {
	t.Helper()
	t.Setenv("TEST_SECURITY_DIALECT", "postgres")
	user, identity := setupSecurityEnrollmentTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.AuthzRole{}, &model.CasbinRule{}, &model.Channel{}, &model.Ability{}, &model.SystemTask{}))
	prev := common.IsMasterNode
	common.IsMasterNode = true
	t.Cleanup(func() { common.IsMasterNode = prev })
	require.NoError(t, authz.Init(model.DB))
	require.NoError(t, model.DB.Model(user).Update("role", common.RoleAdminUser).Error)
	require.NoError(t, model.PublishUserAuthCache(user.Id))
	return user, identity
}
func assignChannelTestRights(t *testing.T, id int, read, edit bool) {
	t.Helper()
	require.NoError(t, authz.SetUserPermissionsInTx(model.DB, id, authz.PermissionsMap{"channel": {"secret_view": read, "credentials_write": edit}}))
	require.NoError(t, authz.ReloadPolicy())
}
func TestCxyChannelCredentialScopes(t *testing.T) {
	u, id := delegatedChannelFixture(t)
	const read = "channel.key.read"
	const edit = "channel.credentials.write"
	_, e := service.GetVerificationRequirements(id, read)
	require.ErrorIs(t, e, service.ErrVerificationForbidden)
	assignChannelTestRights(t, u.Id, true, false)
	noFactor, e := service.GetVerificationRequirements(id, read)
	require.NoError(t, e)
	require.Empty(t, noFactor.Methods)
	_, e = service.RequireVerificationMethod(id, read, service.VerificationMethodPassword)
	require.Error(t, e)
	require.NoError(t, model.DB.Create(&model.TwoFA{UserId: u.Id, Secret: "JBSWY3DPEHPK3PXP", IsEnabled: true}).Error)
	for _, test := range []struct{ read, edit bool }{{true, false}, {false, true}, {true, true}, {false, false}} {
		assignChannelTestRights(t, u.Id, test.read, test.edit)
		for scope, allowed := range map[string]bool{read: test.read, edit: test.edit} {
			m, err := service.GetVerificationRequirements(id, scope)
			if !allowed {
				require.ErrorIs(t, err, service.ErrVerificationForbidden)
				continue
			}
			require.NoError(t, err)
			require.Len(t, m.Methods, 1)
			require.Equal(t, service.VerificationMethodTwoFA, m.Methods[0].Method)
		}
		require.False(t, authz.Can(u.Id, common.RoleAdminUser, authz.ChannelSensitiveWrite))
		for _, scope := range []string{"channel:secret_view", "channel:credentials_write"} {
			_, err := service.NormalizeAccessTokenScopes(u.Id, common.RoleAdminUser, []string{scope})
			require.Error(t, err)
		}
	}

}

func TestCxyChannelCredentialUpdate(t *testing.T) {
	u, id := delegatedChannelFixture(t)
	assignChannelTestRights(t, u.Id, true, true)
	require.NoError(t, model.DB.Create(&model.TwoFA{UserId: u.Id, Secret: "JBSWY3DPEHPK3PXP", IsEnabled: true}).Error)
	origin := "https://example.com/first"
	ch := &model.Channel{Type: 1, Status: 1, Group: "default", Models: "qa-model", Key: "placeholder-old", BaseURL: &origin, Name: "local test"}
	require.NoError(t, model.DB.Create(ch).Error)
	edit := func(key, base string) string {
		ctx, e := common.Marshal(service.NewChannelCredentialContext(ch.Id, key, base))
		require.NoError(t, e)
		return issueSecurityEnrollmentProof(t, id, service.VerificationOperation{Scope: "channel.credentials.write", Context: ctx}, service.VerificationMethodTwoFA)
	}
	request := func(body, proof string, status int) {
		w := securityEnrollmentRequest(http.MethodPatch, fmt.Sprintf("/api/channel/%d/credentials", ch.Id), body, proof, id, withAccessTokenID(func(c *gin.Context) {
			c.Set("role", common.RoleAdminUser)
			UpdateChannelCredentials(c)
		}, ch.Id))
		require.Equal(t, status, w.Code, w.Body.String())
		require.NotContains(t, w.Body.String(), "placeholder-")
		if status == 200 {
			require.Contains(t, w.Body.String(), `"success":true`)
		}
	}
	const data = `{"key":"placeholder-new","base_url":"https://example.com/next"}`
	request(data, "", 403)
	ctx, e := common.Marshal(service.ChannelKeyReadContext{ChannelID: ch.Id})
	require.NoError(t, e)
	readProof := issueSecurityEnrollmentProof(t, id, service.VerificationOperation{Scope: "channel.key.read", Context: ctx}, service.VerificationMethodTwoFA)
	request(data, readProof, 403)
	proof := edit("placeholder-new", "https://example.com/next")
	request(`{"key":"placeholder-altered","base_url":"https://example.com/next"}`, proof, 403)
	request(`{"key":"placeholder-new","base_url":"https://example.com/other"}`, proof, 403)
	original, e := model.GetChannelById(ch.Id, true)
	require.NoError(t, e)
	require.Equal(t, ch.Key, original.Key)
	request(data, proof, 200)
	request(data, proof, 403)
	channel, e := model.GetChannelById(ch.Id, true)
	require.NoError(t, e)
	require.Equal(t, "placeholder-new", channel.Key)
	require.Equal(t, "https://example.com/next", channel.GetBaseURL())
	require.Equal(t, ch.Models, channel.Models)
	require.Equal(t, ch.Status, channel.Status)
	require.Equal(t, ch.Group, channel.Group)
	for _, body := range []string{`{}`, `{"type":5,"key":"placeholder-attempt"}`, `{"setting":"test"}`, `{"key":""}`, `{"key":null}`, `{"base_url":"https://person@example.org"}`, `{"base_url":"https://example.org?secret=1"}`, `{"base_url":"http://example.org"}`} {
		request(body, "", 400)
	}
	assignChannelTestRights(t, u.Id, false, true)
	request(`{"base_url":"https://example.com/another"}`, edit("", "https://example.com/another"), 403)
	request(`{"key":"placeholder-rotated"}`, edit("placeholder-rotated", ""), 200)
	channel, e = model.GetChannelById(ch.Id, true)
	require.NoError(t, e)
	require.Equal(t, "placeholder-rotated", channel.Key)
	require.Equal(t, "https://example.com/next", channel.GetBaseURL())
	pending := edit("placeholder-no", "")
	assignChannelTestRights(t, u.Id, true, false)
	request(`{"key":"placeholder-no"}`, pending, 403)
}

func TestCxyChannelCredentialBinding(t *testing.T) {
	ctx := service.NewChannelCredentialContext(123, "example", "https://example.com")
	require.Equal(t, fmt.Sprintf("%x", sha256.Sum256([]byte("example"))), ctx.KeyDigest)
	raw, err := common.Marshal(ctx)
	require.NoError(t, err)
	require.NotContains(t, string(raw), "example")
	for _, s := range []string{`{}`, `{"channel_id":123,"key_digest":"","url_digest":""}`, `{"channel_id":123,"key_digest":"text","url_digest":""}`} {
		_, err := service.BindVerificationOperation(service.VerificationOperation{Scope: "channel.credentials.write", Context: []byte(s)})
		require.ErrorIs(t, err, service.ErrVerificationContextInvalid)
	}
}

func TestCxyChannelCredentialPoolPositions(t *testing.T) {
	ch := &model.Channel{Key: "first\nsecond\nthird"}
	info := &ch.ChannelInfo
	info.IsMultiKey = true
	info.MultiKeySize = 3
	info.MultiKeyPollingIndex = 2
	info.MultiKeyStatusList = map[int]int{1: 2, 2: 3}
	info.MultiKeyDisabledReason = map[int]string{1: "offline", 2: "expired"}
	info.MultiKeyDisabledTime = map[int]int64{1: 100, 2: 200}
	require.ErrorIs(t, remapCredentialStatuses(ch, "first\nfirst"), errInvalidKeySet)
	require.Equal(t, 3, info.MultiKeySize)
	require.NoError(t, remapCredentialStatuses(ch, "second\nreplacement"))
	require.Equal(t, 2, info.MultiKeySize)
	require.Zero(t, info.MultiKeyPollingIndex)
	require.Equal(t, map[int]int{0: 2}, info.MultiKeyStatusList)
	require.Equal(t, map[int]string{0: "offline"}, info.MultiKeyDisabledReason)
	require.Equal(t, map[int]int64{0: 100}, info.MultiKeyDisabledTime)
}
