package model

import (
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestMediaCapacityReusedAcrossKeysWithinOneDay(t *testing.T) {
	require.NoError(t, DB.AutoMigrate(&MediaAsset{}, &MediaDay{}))
	u := User{Username: "media-space-reuse", AffCode: "space-reuse", Status: common.UserStatusEnabled}
	require.NoError(t, DB.Create(&u).Error)
	t.Cleanup(func() {
		assert.NoError(t, DB.Where("user_id = ?", u.Id).Delete(&MediaAsset{}).Error)
		assert.NoError(t, DB.Where("user_id = ?", u.Id).Delete(&MediaDay{}).Error)
		assert.NoError(t, DB.Unscoped().Delete(&u).Error)
	})
	now := time.Now().Truncate(time.Second)
	const size = 50_000_000
	var first MediaAsset
	for i := range 20 {
		a := MediaAsset{ID: "capacity-" + strconv.Itoa(i), UserID: u.Id, TokenID: 1 + i%2, Size: size, Created: now.Unix()}
		require.NoError(t, ReserveMedia(&a))
		if i == 0 {
			first = a
		} else {
			require.NoError(t, FinishMedia(&a, now))
		}
	}
	// The pending file and 19 ready files together occupy exactly one GB.
	next := MediaAsset{ID: "capacity-next", UserID: u.Id, TokenID: 2, Size: 1, Created: now.Unix()}
	require.ErrorIs(t, ReserveMedia(&next), ErrMediaCapacity)
	require.NoError(t, FinishMedia(&first, now))
	require.NoError(t, RetireMedia(first, now.Unix(), true))
	next.Size = size
	require.NoError(t, ReserveMedia(&next))
	require.NoError(t, FinishMedia(&next, now))
	var day MediaDay
	require.NoError(t, DB.Where("user_id = ? AND day = ?", u.Id, MediaDate(now)).First(&day).Error)
	require.EqualValues(t, 1_050_000_000, day.UploadBytes)
	require.Zero(t, day.Bytes())
	next.ID, next.Size = "capacity-more", 1
	require.ErrorIs(t, ReserveMedia(&next), ErrMediaCapacity)
}

func TestMediaLibrary(t *testing.T) {
	oldRate, oldUnit := operation_setting.USDExchangeRate, common.QuotaPerUnit
	operation_setting.USDExchangeRate, common.QuotaPerUnit = 1, 500000
	t.Cleanup(func() { operation_setting.USDExchangeRate, common.QuotaPerUnit = oldRate, oldUnit })
	db, err := DB.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(5)
	t.Cleanup(func() { db.SetMaxOpenConns(1) })
	u := User{Username: "media-test", Quota: 500000 * 300, Status: common.UserStatusEnabled}
	require.NoError(t, DB.Create(&u).Error)
	migrate := func() {
		require.NoError(t, DB.AutoMigrate(&MediaGrant{}, &MediaAsset{}, &MediaDay{}, &MediaOrder{}, &MediaRead{}))
	}
	migrate()
	now := time.Date(2026, 1, 31, 23, 59, 0, 0, MediaZone)
	uid := u.Id
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() {
			o, e := BuyMedia(uid, 2, 1, 0, "unique-transaction-a", now)
			assert.NoError(t, e)
			assert.Equal(t, 30, o.Yuan)
			assert.Equal(t, time.Date(2026, 2, 28, 23, 59, 0, 0, MediaZone).Unix(), o.Expires)
		})
	}
	wg.Wait()
	var g MediaGrant
	require.NoError(t, DB.Where("user_id = ?", uid).First(&g).Error)
	_, err = BuyMedia(uid, 1, 1, 0, "unique-transaction-a", now)
	require.ErrorIs(t, err, ErrMediaConflict)
	_, err = BuyMedia(uid, 2, 12, g.ID, "unique-transaction-b", now)
	require.ErrorIs(t, err, ErrMediaFunds)
	_, err = BuyMedia(uid, 2, 1, g.ID, "unique-transaction-c", time.Unix(g.Expires+MediaGrace, 0))
	require.Error(t, err)
	a := MediaAsset{ID: "vid_test_a", UserID: uid, TokenID: 4, Size: 600000000, Created: now.Unix()}
	b := a
	b.TokenID = 5
	b.ID = "vid_test_b"
	errs := make(chan error, 2)
	for _, item := range []*MediaAsset{&a, &b} {
		wg.Go(func() { errs <- ReserveMedia(item) })
	}
	wg.Wait()
	e, f := <-errs, <-errs
	if e != nil {
		e, f = f, e

	}
	require.NoError(t, e)
	require.ErrorIs(t, f, ErrMediaCapacity)
	if a.State != "pending" {
		a = b
	}
	pending := a
	require.NoError(t, FinishMedia(&a, now))
	require.ErrorIs(t, RetireMedia(pending, now.Unix()+700, true), ErrMediaConflict)
	require.Error(t, FinishMedia(&a, now))
	_, err = FindMedia(uid, 9, a.ID)
	require.Error(t, err)
	_, err = FindMedia(uid+1, 0, a.ID)
	require.Error(t, err)
	for kind, n := range map[string]int64{"model": 650000000, "preview": 100000000, "download": 250000000} {
		require.NoError(t, RecordMediaBytes(DB, uid, kind, n, now))
	}
	migrate()
	require.Error(t, SettleMedia(uid, MediaDate(now), now))
	tomorrow := now.Add(time.Minute)
	for range 2 {
		wg.Go(func() { assert.NoError(t, SettleMedia(uid, MediaDate(now), tomorrow)) })
	}
	wg.Wait()
	q, err := GetUserQuota(uid, true)
	require.NoError(t, err)
	require.Equal(t, 270*500000-75000, q)
	require.NoError(t, RecordMediaBytes(DB, uid, "download", MediaGB/2, now))
	require.NoError(t, SettleMedia(uid, MediaDate(now), tomorrow))
	q, err = GetUserQuota(uid, true)
	require.NoError(t, err)
	require.Equal(t, 270*500000-112500, q)
	_, err = BuyMedia(uid, 1, 12, 0, "one-year-purchase", now)
	require.NoError(t, err)
	o, err := BuyMedia(uid, 2, 1, g.ID, "renew-in-grace-time", time.Unix(g.Expires+1, 0))
	require.NoError(t, err)
	require.Equal(t, g.ID, o.GrantID)
	require.NoError(t, BeginMediaRead(uid, "partial", 2000, tomorrow))
	require.NoError(t, CompleteMediaRead("partial", "preview", 600, tomorrow))
	require.NoError(t, CompleteMediaRead("partial", "preview", 600, tomorrow))
	require.NoError(t, BeginMediaRead(uid, "failed", 3000, tomorrow))
	require.NoError(t, CompleteMediaRead("failed", "model", 0, tomorrow))
	var d MediaDay
	require.NoError(t, DB.Where("user_id = ? AND day = ?", uid, MediaDate(tomorrow)).First(&d).Error)
	require.EqualValues(t, 600, d.Bytes())
	require.EqualValues(t, 0, d.ModelBytes)
	require.Error(t, PromoteMedia(uid, a.ID, g.ID, now.Unix(), func(MediaAsset) error { return ErrMediaConflict }))
	current, err := FindMedia(uid, 0, a.ID)
	require.NoError(t, err)
	require.Zero(t, current.GrantID)
	require.True(t, current.Duplicate)
	require.NoError(t, PromoteMedia(uid, a.ID, g.ID, now.Unix(), func(MediaAsset) error { return nil }))
	current, err = FindMedia(uid, 0, a.ID)
	require.NoError(t, err)
	require.Equal(t, g.ID, current.GrantID)
	require.Error(t, RetireMedia(a, now.Unix()+86401, false))
	require.Error(t, RetireMedia(current, current.Expires+MediaGrace-1, false))
	require.NoError(t, RetireMedia(current, current.Expires+MediaGrace, false))
	_, err = FindMedia(uid, 0, a.ID)
	require.Error(t, err)

	require.NoError(t, DB.Model(&u).UpdateColumn("quota", 15*500000).Error)
	require.NoError(t, BeginMediaRead(uid, "held", MediaGB, tomorrow))
	_, err = BuyMedia(uid, 1, 1, 0, "respect-read-holds", tomorrow)
	require.ErrorIs(t, err, ErrMediaFunds)
	require.NoError(t, CompleteMediaRead("held", "model", MediaGB/2, tomorrow))
	_, err = BuyMedia(uid, 1, 1, 0, "respect-read-holds", tomorrow)
	require.ErrorIs(t, err, ErrMediaFunds)
	require.NoError(t, SettleMedia(uid, MediaDate(tomorrow), tomorrow.AddDate(0, 0, 1)))
	q, err = GetUserQuota(uid, true)
	require.NoError(t, err)
	require.Equal(t, 15*500000-37500, q)
}
