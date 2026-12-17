package model

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestInviteSummaryLimitsToOwnerAndShanghaiDays(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&User{}))
	now := time.Date(2026, 12, 16, 17, 0, 0, 0, time.UTC)
	const owner = 99003181
	for n, days := range []int{0, 0, 1, 29, 30, 0} {
		id := owner
		if n == 5 {
			id++
		}
		stamp := now.Add(-time.Duration(days) * 24 * time.Hour)
		if n == 2 {
			stamp = now.Add(-61 * time.Minute)
		}
		u := User{Username: fmt.Sprintf("invite-qa-%d", n), AffCode: fmt.Sprintf("invite-qa-%d", n), Password: "unused", InviterId: id, CreatedAt: stamp.Unix()}
		require.NoError(t, DB.Create(&u).Error)
		t.Cleanup(func() { DB.Unscoped().Delete(&u) })
	}
	report, err := InviteSummaryForUser(owner, now)
	require.NoError(t, err)
	require.EqualValues(t, 5, report.Total)
	require.Len(t, report.Days, 30)
	require.Equal(t, "2026-12-17", report.Days[29].Date)
	require.EqualValues(t, 2, report.Days[29].Count)
	require.EqualValues(t, 1, report.Days[28].Count)
	require.EqualValues(t, 1, report.Days[0].Count)
	require.EqualValues(t, 0, report.Days[1].Count)
	_, err = InviteSummaryForUser(0, now)
	require.Error(t, err)
}
