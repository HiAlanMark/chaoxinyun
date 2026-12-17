package controller

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestPhoneCapSMSReceipt(t *testing.T) {
	const phone = "13900000123"
	token := strings.Repeat("a", 43)
	for _, purpose := range []string{"login", "register"} {
		sealed := sealPhoneFlow(token, phone, purpose)
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		got, ok := openPhoneFlow(c, phoneRequest{Phone: phone, FlowToken: sealed}, purpose)
		require.True(t, ok)
		require.Equal(t, token, got)
		other := "register"
		if purpose == other {
			other = "login"
		}
		for _, bad := range []phoneRequest{
			{Phone: phone, FlowToken: token},
			{Phone: phone, FlowToken: "b" + sealed[1:]},
			{Phone: "13900000456", FlowToken: sealed},
			{Phone: phone, FlowToken: sealPhoneFlow(token, phone, other)},
		} {
			c, _ = gin.CreateTestContext(httptest.NewRecorder())
			_, ok = openPhoneFlow(c, bad, purpose)
			require.False(t, ok)
		}
	}
}
