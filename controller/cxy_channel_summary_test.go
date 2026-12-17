package controller

import (
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestCxyChannelSummaryFollowsTheWholeFilter(t *testing.T) {
	setupChannelCreateTest(t)
	inputs := []model.Channel{
		{Type: 1, Name: "summary-primary", Group: "cxyqa", Key: "fixture-hidden", Status: common.ChannelStatusEnabled, TestTime: 123, ResponseTime: 125},
		{Type: 1, Name: "summary-backup", Group: "cxyqa", Key: "fixture-hidden", Status: common.ChannelStatusManuallyDisabled, TestTime: 124, ResponseTime: 255},
		{Type: 3, Name: "summary-local", Group: "cxyqa", Key: "fixture-hidden", Status: common.ChannelStatusEnabled, TestTime: 0, ResponseTime: 33},
		{Type: 3, Name: "summary-other", Group: "unrelated", Key: "fixture-hidden", Status: common.ChannelStatusEnabled, TestTime: 128, ResponseTime: 43},
	}
	require.NoError(t, model.DB.Create(&inputs).Error)
	tests := []struct {
		query   string
		handler gin.HandlerFunc
		want    channelSummary
	}{
		{"p=2&page_size=1&group=cxyqa", GetAllChannels, channelSummary{3, 2, 2, 380, 2}},
		{"p=1&page_size=1&group=cxyqa&keyword=summary", SearchChannels, channelSummary{3, 2, 2, 380, 2}},
		{"group=cxyqa&status=disabled", GetAllChannels, channelSummary{1, 0, 1, 255, 1}},
		{"group=cxyqa&status=enabled&type=1", SearchChannels, channelSummary{1, 1, 1, 125, 1}},
		{"group=cxyqa&type=88", GetAllChannels, channelSummary{}},
	}
	for _, test := range tests {
		rec := httptest.NewRecorder()
		ctx, _ := gin.CreateTestContext(rec)
		ctx.Request = httptest.NewRequest("GET", "/api/channel/?"+test.query, nil)
		test.handler(ctx)
		require.NotContains(t, rec.Body.String(), "fixture-hidden")
		var result struct {
			Success bool `json:"success"`
			Data    struct {
				Summary *channelSummary `json:"summary"`
			} `json:"data"`
		}
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &result))
		require.True(t, result.Success, test.query)
		require.Equal(t, &test.want, result.Data.Summary, test.query)
	}
}
