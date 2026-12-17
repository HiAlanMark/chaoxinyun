package model

import (
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestUsageSummaryMatchesFilteredRows(t *testing.T) {
	require.NoError(t, LOG_DB.AutoMigrate(&Log{}))
	end := time.Now().Unix() - 7200
	const first = 98333771
	const second = 98333772
	group := "qa-log-usage-cny"
	t.Cleanup(func() { LOG_DB.Where(logGroupCol+" = ?", group).Delete(&Log{}) })
	rows := []Log{
		{UserId: first, Group: group, Type: LogTypeConsume, CreatedAt: end - 12, Quota: 200, PromptTokens: 15, CompletionTokens: 10, RequestId: "r1", UpstreamRequestId: "up1"},
		{UserId: first, Group: group, Type: LogTypeConsume, CreatedAt: end - 100, Quota: 300, PromptTokens: 25, CompletionTokens: 10, RequestId: "r2"},
		{UserId: first, Group: group, Type: LogTypeTopup, CreatedAt: end - 20, Quota: 9000},
		{UserId: second, Group: group, Type: LogTypeConsume, CreatedAt: end - 15, Quota: 1300, PromptTokens: 22},
	}
	require.NoError(t, LOG_DB.Create(&rows).Error)
	f := LogFilter{StartTimestamp: end - 120, EndTimestamp: end, Group: group}
	owner := first
	personal, err := UsageSummary(f, &owner)
	require.NoError(t, err)
	require.EqualValues(t, 500, personal.Quota)
	require.EqualValues(t, 2, personal.Requests)
	require.EqualValues(t, 60, personal.Tokens)
	require.EqualValues(t, 1, personal.Rpm)
	require.EqualValues(t, 25, personal.Tpm)
	all, err := UsageSummary(f, nil)
	require.NoError(t, err)
	require.EqualValues(t, 1800, all.Quota)
	f.RequestId = "r1"
	selected, err := UsageSummary(f, nil)
	require.NoError(t, err)
	require.EqualValues(t, 200, selected.Quota)
	f.UpstreamRequestId = "unmatched"
	empty, err := UsageSummary(f, nil)
	require.NoError(t, err)
	require.Equal(t, Stat{}, empty)
	f = LogFilter{Group: group, Type: LogTypeTopup}
	other, err := UsageSummary(f, nil)
	require.NoError(t, err)
	require.Equal(t, Stat{}, other)
	id := 0
	_, err = UsageSummary(f, &id)
	require.Error(t, err)
}
