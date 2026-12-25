package controller

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/arkmedia"
)

// Drain yesterday's account-days in key order. A failed wallet stays outstanding
// until a later pass. Advancing the cursor also lets other users settle.
func settleMediaDays(now time.Time) {
	day, uid := "", 0
	for {
		var days []model.MediaDay
		err := model.DB.Where("settled = ? AND day < ?", false, model.MediaDate(now)).Where("day > ? OR (day = ? AND user_id > ?)", day, day, uid).Order("day, user_id").Limit(200).Find(&days).Error
		if err != nil {
			common.SysError(common.LogText("media day lookup failed"))
			return
		}
		for _, d := range days {
			day, uid = d.Day, d.UserID
			if err := model.SettleMedia(uid, day, now); err != nil && !errors.Is(err, model.ErrMediaFunds) {
				common.SysError(common.LogText("media settlement failed for user %d", uid))
			}
		}
		if len(days) < 200 {
			return
		}
	}
}

// Bound simultaneous object requests independently of the number of accounts.
func mediaJobs(items []model.MediaAsset, job func(model.MediaAsset)) {
	var wg sync.WaitGroup
	slots := make(chan struct{}, 6)
	for _, a := range items {
		slots <- struct{}{}
		wg.Go(func() { defer func() { <-slots }(); job(a) })
	}
	wg.Wait()
}
func maintainMedia(now time.Time) {
	arkmedia.CleanupExpiredInlineImages(context.Background(), now)
	ts := now.Unix()
	model.DB.Where("expires < ?", ts-86400).Delete(&model.MediaRead{})
	var pending []model.MediaAsset
	// A client may have finished the signed PUT without requesting metadata.
	if err := model.DB.Where("state = ? AND created < ? AND retry_at <= ?", "pending", ts-660, ts).Order("created").Limit(100).Find(&pending).Error; err != nil {
		return
	}
	mediaJobs(pending, func(a model.MediaAsset) {
		if err := arkmedia.InspectAsset(context.Background(), &a); err != nil {
			if errors.Is(err, arkmedia.ErrInvalid) || errors.Is(err, arkmedia.ErrMissing) {
				_ = model.RetireMedia(a, ts, true)
			} else {
				model.DB.Model(&a).Update("retry_at", ts+300)
			}
		}
	})
	var expired []model.MediaAsset
	if err := model.DB.Where("state <> ?", "deleting").Where("(grant_id = 0 AND expires <= ?) OR (grant_id > 0 AND expires <= ?) OR (state = ? AND created <= ?)", ts, ts-model.MediaGrace, "pending", ts-3600).Limit(500).Find(&expired).Error; err != nil {
		return
	}
	for _, a := range expired {
		_ = model.RetireMedia(a, ts, false)
	}
	// For completed promotions remove the temporary object only after its PUT
	// ticket is unusable. For failed copies retirement checks both paths.
	var promoted []model.MediaAsset
	if err := model.DB.Where("state = ? AND grant_id > 0 AND duplicate = ? AND retry_at <= ?", "ready", true, ts).Limit(300).Find(&promoted).Error; err == nil {
		mediaJobs(promoted, func(a model.MediaAsset) {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			a.GrantID = 0
			query := model.DB.Model(&a).Where("state = ? AND grant_id > 0", "ready")
			if err := arkmedia.DeleteObject(ctx, a); err != nil {
				query.Update("retry_at", ts+600)
				return
			}
			query.Update("duplicate", false)
		})
	}
	var queue []model.MediaAsset
	if err := model.DB.Where("state = ? AND retry_at <= ?", "deleting", ts).Order("retry_at").Limit(500).Find(&queue).Error; err != nil {
		return
	}
	mediaJobs(queue, func(a model.MediaAsset) {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		err := arkmedia.DeleteObject(ctx, a)
		if err == nil && a.Duplicate {
			other := a
			if other.GrantID == 0 {
				other.GrantID = 1
			} else {
				other.GrantID = 0
			}
			err = arkmedia.DeleteObject(ctx, other)
		}
		cancel()
		if err != nil {
			model.DB.Model(&a).Update("retry_at", ts+600)
			common.SysError(common.LogText("media deletion deferred for user %d", a.UserID))
			return
		}
		model.DB.Where("state = ?", "deleting").Delete(&a)
	})
}
func RunMediaMaintenance() {
	go arkmedia.RunLogSync()
	go func() {
		for {
			settleMediaDays(time.Now())
			time.Sleep(5 * time.Minute)
		}
	}()
	for {
		maintainMedia(time.Now())
		time.Sleep(time.Minute)
	}
}
