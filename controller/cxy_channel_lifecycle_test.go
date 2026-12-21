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

func TestCxyChannelLifecycle(t *testing.T) {
	u, id := delegatedChannelFixture(t)
	require.NoError(t, model.DB.Create(&model.TwoFA{UserId: u.Id, Secret: "JBSWY3DPEHPK3PXP", IsEnabled: true}).Error)
	grant := func(create, remove bool) {
		require.NoError(t, authz.SetUserPermissionsInTx(model.DB, u.Id, authz.PermissionsMap{"channel": {"create": create, "delete": remove}}))
		require.NoError(t, authz.ReloadPolicy())
		for scope, ok := range map[string]bool{"channel.create": create, "channel.delete": remove} {
			m, err := service.GetVerificationRequirements(id, scope)
			if ok {
				require.NoError(t, err)
				require.Len(t, m.Methods, 1)
				require.Equal(t, service.VerificationMethodTwoFA, m.Methods[0].Method)
			} else {
				require.ErrorIs(t, err, service.ErrVerificationForbidden)
			}
		}
		require.False(t, authz.Can(u.Id, common.RoleAdminUser, authz.ChannelSensitiveWrite))
		for _, scope := range []string{"channel:create", "channel:delete"} {
			_, err := service.NormalizeAccessTokenScopes(u.Id, common.RoleAdminUser, []string{scope})
			require.Error(t, err)
		}
	}
	grant(false, false)
	grant(true, false)
	request := func(body, proof string, channel, status int) {
		method, path, handler := http.MethodPost, "/api/channel/managed", CreateManagedChannel
		if channel > 0 {
			method, path, handler = http.MethodDelete, fmt.Sprintf("/api/channel/managed/%d", channel), DeleteManagedChannel
		}
		w := securityEnrollmentRequest(method, path, body, proof, id, withAccessTokenID(func(c *gin.Context) { c.Set("role", common.RoleAdminUser); handler(c) }, channel))
		require.Equal(t, status, w.Code, w.Body.String())
		require.NotContains(t, w.Body.String(), "placeholder-")
		if status == 200 {
			require.Contains(t, w.Body.String(), `"success":true`)
		}
	}
	proof := func(scope, body string) string {
		return issueSecurityEnrollmentProof(t, id, service.VerificationOperation{Scope: scope, Context: []byte(body)}, service.VerificationMethodTwoFA)
	}
	createProof := func(data string) string {
		return proof("channel.create", fmt.Sprintf(`{"request_digest":"%x"}`, sha256.Sum256([]byte(data))))
	}
	const start = `{"type":1,"key":"placeholder-test","models":"model-test","group":"default","name":"managed"`
	const data = start + `}`
	request(data, "", 0, 403)
	request(start+`,"priority":1}`, createProof(data), 0, 403)
	for _, extra := range []string{`,"setting":"{}"`, `,"param_override":"{}"`, `,"base_url":"http://example.com"`, `,"id":5`, `,"type":9999`} {
		raw := start + extra + "}"
		request(raw, createProof(raw), 0, 400)
	}
	token := createProof(data)
	request(data, token, 0, 200)
	request(data, token, 0, 403)
	var ch model.Channel
	require.NoError(t, model.DB.Where("name = ?", "managed").First(&ch).Error)
	require.Equal(t, "placeholder-test", ch.Key)
	require.Equal(t, common.ChannelStatusEnabled, ch.Status)
	require.Equal(t, "model-test", ch.Models)
	grant(false, true)
	delProof := func(i int) string { return proof("channel.delete", fmt.Sprintf(`{"channel_id":%d}`, i)) }
	request("", "", ch.Id, 403)
	request("", delProof(ch.Id+1), ch.Id, 403)
	token = delProof(ch.Id)
	request("", token, ch.Id, 200)
	request("", token, ch.Id, 403)
	var count int64
	require.NoError(t, model.DB.Model(&model.Channel{}).Where("id = ?", ch.Id).Count(&count).Error)
	require.Zero(t, count)
	require.NoError(t, model.DB.Model(&model.Ability{}).Where("channel_id = ?", ch.Id).Count(&count).Error)
	require.Zero(t, count)
	grant(true, true)
}
