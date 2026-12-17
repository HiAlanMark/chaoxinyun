package model

import (
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func testClusterBudget(t *testing.T) {
	t.Setenv("CXY_CLUSTER", "1")
	tx := DB.Begin()
	require.NoError(t, tx.Error)
	defer tx.Rollback()
	require.NoError(t, lockPhoneBudget(tx))
	// Two concurrent DB transactions simulate nodes without a shared mutex.
	start := make(chan struct{})
	done := make(chan error, 1)
	go func() {
		done <- DB.Transaction(func(second *gorm.DB) error { close(start); return lockPhoneBudget(second) })
	}()
	select {
	case <-start:
	case <-time.After(3 * time.Second):
		t.Fatal("second transaction did not begin")
	}
	select {
	case <-done:
		t.Fatal("second transaction bypassed shared lock")
	case <-time.After(100 * time.Millisecond):
	}
	require.NoError(t, tx.Commit().Error)
	select {
	case err := <-done:
		require.NoError(t, err)
	case <-time.After(3 * time.Second):
		t.Fatal("second node remained blocked")
	}
}

func testConsoleKeys(t *testing.T) {
	now := common.GetTimestamp()
	rows := []Token{
		{UserId: 50, Name: "Beta_one", Key: "test-key-a", AccessedTime: now - 20, ExpiredTime: -1, UnlimitedQuota: true},
		{UserId: 50, Name: "Beta two", Key: "test-key-b", AccessedTime: now - 10, ExpiredTime: now + 600, RemainQuota: 10},
		{UserId: 50, Name: "disabled", Key: "test-key-c", AccessedTime: now, Status: common.TokenStatusDisabled, ExpiredTime: now - 20},
		{UserId: 50, Name: "quota%!", Key: "test-key-d", AccessedTime: now, ExpiredTime: -1},
		{UserId: 50, Name: "expired", Key: "test-key-e", AccessedTime: now, ExpiredTime: now - 20},
		{UserId: 55, Name: "Beta_other", Key: "test-key-f", AccessedTime: now, ExpiredTime: -1, UnlimitedQuota: true},
	}
	require.NoError(t, DB.Create(&rows).Error)
	for _, tc := range []struct {
		pattern, order string
		statuses       []int
		offset         int
		first          string
		total          int64
	}{
		{"bet", "recent", []int{1}, 0, "Beta two", 2},
		{"Bet", "recent", []int{1}, 1, "Beta_one", 2},
		{"_", "name", nil, 0, "Beta_one", 1},
		{"%!", "name", nil, 0, "quota%!", 1},
		{"", "expiry", []int{1, 3}, 0, "expired", 3},
		{"", "expiry", []int{2}, 0, "disabled", 1},
		{"", "recent", []int{4}, 0, "quota%!", 1},
		{"", "name", nil, 0, "Beta two", 5},
		{"", "invalid", nil, 0, "expired", 5},
	} {
		tokens, n, err := SearchUserTokensWithOptions(50, tc.pattern, "", tc.offset, 1, TokenSearchOptions{ContainsName: true, Order: tc.order, Statuses: tc.statuses})
		require.NoError(t, err)
		require.Equal(t, tc.total, n, tc.pattern)
		require.Len(t, tokens, 1)
		require.Equal(t, tc.first, tokens[0].Name)
	}
	tokens, n, err := SearchUserTokens(50, "", "sk-test-key-b", 0, 20)
	require.NoError(t, err)
	require.Equal(t, int64(1), n)
	require.Equal(t, "Beta two", tokens[0].Name)
}
