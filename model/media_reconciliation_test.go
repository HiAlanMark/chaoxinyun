package model

import (
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestMediaReconciliation(t *testing.T) {
	for range 2 {
		require.NoError(t, DB.AutoMigrate(&MediaTransfer{}, &MediaCloudRead{}, &MediaLogFile{}, &MediaLogSync{}))
	}
	tx := DB.Begin()
	require.NoError(t, tx.Error)
	defer tx.Rollback()
	midnight := time.Date(2026, 10, 20, 0, 0, 0, 0, MediaZone)
	now := midnight.Add(30 * time.Hour)
	day := "2026-10-20"
	for i, key := range []string{"matched", "missing", "different", "", "other-owner"} {
		x := MediaTransfer{ID: "audit-" + key, UserID: 71, Provider: "oss", Day: day, Started: midnight.Unix() + int64(i), AssetID: "test", CloudRequestID: key, Bytes: 1_000_000_000, RateFen: 25}
		require.NoError(t, tx.Create(&x).Error)
	}
	rows := []MediaCloudRead{}
	for _, key := range []string{"matched", "different", "cloud-only", "verification", "other-owner"} {
		x := MediaCloudRead{Provider: "oss", RequestID: key, UserID: 71, AssetID: "test", Day: day, Started: midnight.Unix(), Bytes: MediaGB}
		switch key {
		case "matched":
			x.Day = "2026-10-21"
		case "different":
			x.Bytes = 123
		case "verification":
			x.Verification = true
		case "other-owner":
			x.UserID = 72
		}
		rows = append(rows, x)
	}
	for range 2 {
		require.NoError(t, SaveMediaLogRows(tx, rows))
	}
	report, err := MediaReconciliation(tx, "oss", day, 0, 1, "", now)
	require.NoError(t, err)
	require.Len(t, report.Items, 8)
	stats := map[string]int64{}
	for _, total := range report.Totals {
		stats[total.Status] = total.Requests
		if total.Status == "matched" {
			require.Equal(t, "0.25", total.Amount)
		}
	}
	require.Equal(t, map[string]int64{"gateway_only": 2, "cloud_only": 2, "no_id": 1, "verification": 1, "matched": 1, "different": 1}, stats)
	report, err = MediaReconciliation(tx, "oss", day, 71, 1, "cloud_only", now)
	require.NoError(t, err)
	require.Len(t, report.Items, 1)
	require.Equal(t, "cloud-only", report.Items[0].RequestID)
	report, err = MediaReconciliation(tx, "oss", "2026-10-21", 0, 1, "", now)
	require.NoError(t, err)
	require.Empty(t, report.Items)
	report, err = MediaReconciliation(tx, "oss", day, 71, 1, "pending", midnight.Add(time.Hour))
	require.NoError(t, err)
	require.Len(t, report.Items, 3)
	rows[0].RequestID = "missing"
	rows[0].Day = day
	require.NoError(t, SaveMediaLogRows(tx, rows[:1]))
	report, err = MediaReconciliation(tx, "oss", day, 71, 1, "matched", now)
	require.NoError(t, err)
	require.Len(t, report.Items, 2)
	report, err = MediaReconciliation(tx, "tos", day, 71, 1, "", now)
	require.NoError(t, err)
	require.Empty(t, report.Items)
}
