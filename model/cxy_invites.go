package model

import (
	"gorm.io/gorm"
	"time"
)

// Only aggregate counts are returned. A registration and a paid reward are
// different events: reward grants can be turned off independently.
type InviteDay struct {
	Date  string `json:"date"`
	Count int64  `json:"count"`
}
type InviteSummary struct {
	Total int64       `json:"total"`
	Days  []InviteDay `json:"days"`
}

func InviteSummaryForUser(userID int, now time.Time) (InviteSummary, error) {
	var summary InviteSummary
	if userID <= 0 {
		return summary, gorm.ErrRecordNotFound
	}
	const day = int64(24 * 60 * 60)
	const offset = int64(8 * 60 * 60)
	const length = 30
	// Use integer epoch boundaries (UTC+8), independent of the server or SQL timezone.
	end := ((now.Unix()+offset)/day+1)*day - offset
	start := end - length*day
	if err := DB.Model(&User{}).Where("inviter_id = ?", userID).Count(&summary.Total).Error; err != nil {
		return summary, err
	}
	type aggregate struct {
		Bucket int64
		Total  int64
	}
	var rows []aggregate
	const bucket = "created_at - ((created_at + 28800) % 86400)"
	err := DB.Model(&User{}).Select(bucket+" AS bucket, COUNT(*) AS total").
		Where("inviter_id = ? AND created_at >= ? AND created_at < ?", userID, start, end).
		Group(bucket).Scan(&rows).Error
	if err != nil {
		return summary, err
	}
	summary.Days = make([]InviteDay, length)
	for i := range summary.Days {
		summary.Days[i].Date = time.Unix(start+int64(i)*day+offset, 0).UTC().Format("2006-01-02")
	}
	for _, row := range rows {
		if row.Bucket >= start && row.Bucket < end {
			summary.Days[(row.Bucket-start)/day].Count = row.Total
		}
	}
	return summary, nil
}
