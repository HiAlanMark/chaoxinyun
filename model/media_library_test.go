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
		require.NoError(t, DB.AutoMigrate(&MediaGrant{}, &MediaAsset{}, &MediaDay{}, &MediaOrder{}, &MediaRead{}, &MediaTariff{}, &MediaTransfer{}))
	}
	migrate()
	now := time.Date(2026, 1, 31, 23, 59, 0, 0, MediaZone)
	uid := u.Id
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() {
			o, e := BuyMedia(uid, 2, 1, 0, "unique-transaction-a", now, 0)
			assert.NoError(t, e)
			assert.Equal(t, 30, o.Yuan)
			assert.Equal(t, time.Date(2026, 2, 28, 23, 59, 0, 0, MediaZone).Unix(), o.Expires)
		})
	}
	wg.Wait()
	var g MediaGrant
	require.NoError(t, DB.Where("user_id = ?", uid).First(&g).Error)
	_, err = BuyMedia(uid, 1, 1, 0, "unique-transaction-a", now, 0)
	require.ErrorIs(t, err, ErrMediaConflict)
	_, err = BuyMedia(uid, 2, 12, g.ID, "unique-transaction-b", now, 0)
	require.ErrorIs(t, err, ErrMediaFunds)
	_, err = BuyMedia(uid, 2, 1, g.ID, "unique-transaction-c", time.Unix(g.Expires+MediaGrace, 0), 0)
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
		require.NoError(t, recordMediaBytes(DB, uid, kind, n, now, 50))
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
	require.Equal(t, 270*500000-250000, q)
	require.NoError(t, recordMediaBytes(DB, uid, "download", MediaGB/2, now, 50))
	require.NoError(t, SettleMedia(uid, MediaDate(now), tomorrow))
	q, err = GetUserQuota(uid, true)
	require.NoError(t, err)
	require.Equal(t, 270*500000-375000, q)
	_, err = BuyMedia(uid, 1, 12, 0, "one-year-purchase", now, 0)
	require.NoError(t, err)
	o, err := BuyMedia(uid, 2, 1, g.ID, "renew-in-grace-time", time.Unix(g.Expires+1, 0), 0)
	require.NoError(t, err)
	require.Equal(t, g.ID, o.GrantID)
	require.NoError(t, BeginMediaRead(uid, "partial", 2000, tomorrow))
	require.NoError(t, CompleteMediaRead("partial", "preview", 600, a, "provider-ref"))
	require.NoError(t, CompleteMediaRead("partial", "preview", 600, a, "provider-ref"))
	require.NoError(t, BeginMediaRead(uid, "failed", 3000, tomorrow))
	require.NoError(t, CompleteMediaRead("failed", "model", 0, a, "provider-ref"))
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
	_, err = BuyMedia(uid, 1, 1, 0, "respect-read-holds", tomorrow, 0)
	require.ErrorIs(t, err, ErrMediaFunds)
	require.NoError(t, CompleteMediaRead("held", "model", MediaGB/2, a, "provider-ref"))
	_, err = BuyMedia(uid, 1, 1, 0, "respect-read-holds", tomorrow, 0)
	require.ErrorIs(t, err, ErrMediaFunds)
	require.NoError(t, SettleMedia(uid, MediaDate(tomorrow), tomorrow.AddDate(0, 0, 1)))
	q, err = GetUserQuota(uid, true)
	require.NoError(t, err)
	require.Equal(t, 15*500000-62500, q)
}

func TestMediaRatesPreserveHistory(t *testing.T) {
	oldRate, oldUnit := operation_setting.USDExchangeRate, common.QuotaPerUnit
	operation_setting.USDExchangeRate, common.QuotaPerUnit = 1, 500000
	t.Cleanup(func() { operation_setting.USDExchangeRate, common.QuotaPerUnit = oldRate, oldUnit })
	u := User{Username: "traffic-pricing", AffCode: "traffic-rates", Quota: 500000 * 300, Status: common.UserStatusEnabled}
	require.NoError(t, DB.Create(&u).Error)
	// Isolate the previous release's two tables without modifying shared fixtures.
	type priorDay struct {
		UserID        int    `gorm:"primaryKey;autoIncrement:false"`
		Day           string `gorm:"primaryKey;size:10;index"`
		UploadBytes   int64
		ModelBytes    int64
		PreviewBytes  int64
		DownloadBytes int64
		Charged       int
		Settled       bool `gorm:"index"`
	}
	type priorHold struct {
		ID      string `gorm:"size:48;primaryKey"`
		UserID  int    `gorm:"index"`
		Bytes   int64
		Expires int64 `gorm:"index"`
	}
	require.NoError(t, DB.Table("prior_days").AutoMigrate(&priorDay{}))
	require.NoError(t, DB.Table("prior_reads").AutoMigrate(&priorHold{}))
	midnight := time.Date(2026, 12, 22, 0, 0, 0, 0, MediaZone)
	old := priorDay{UserID: u.Id, Day: MediaDate(midnight), DownloadBytes: MediaGB, Charged: 75000, Settled: true}
	require.NoError(t, DB.Table("prior_days").Create(&old).Error)
	for range 2 {
		require.NoError(t, DB.Table("prior_days").AutoMigrate(&MediaDay{}))
		require.NoError(t, DB.Table("prior_reads").AutoMigrate(&MediaRead{}))
		require.NoError(t, DB.AutoMigrate(&MediaDay{}, &MediaTransfer{}, &MediaTariff{}, &MediaRead{}, &MediaOrder{}, &MediaGrant{}))
	}
	var prev MediaDay
	require.NoError(t, DB.Table("prior_days").First(&prev).Error)
	require.Equal(t, "0.15", prev.Amount().String())
	require.True(t, prev.Settled)
	require.Equal(t, 75000, prev.Charged)
	require.NoError(t, DB.Create(&prev).Error)
	t.Cleanup(func() { require.NoError(t, DB.Where("operator = ?", u.Id).Delete(&MediaTariff{}).Error) })
	rates, err := MediaPrices(DB)
	require.NoError(t, err)
	require.Equal(t, DefaultMediaRates(), rates)
	start := midnight.Add(8 * time.Hour).UTC()
	require.EqualValues(t, 50, rates.TrafficRate(midnight.Add(-time.Second)))
	require.EqualValues(t, 25, rates.TrafficRate(midnight))
	require.EqualValues(t, 25, rates.TrafficRate(start.Add(-time.Second)))
	require.EqualValues(t, 50, rates.TrafficRate(start))
	a := MediaAsset{ID: "vid_bill.mp4", UserID: u.Id, Provider: "tos", Name: "clip.mp4"}
	require.NoError(t, BeginMediaRead(u.Id, "offpeak", MediaGB, start.Add(-time.Second)))
	require.NoError(t, BeginMediaRead(u.Id, "peak", MediaGB, start))
	for _, bad := range []int64{-1, 0, 100001, 1 << 62} {
		invalid := rates
		invalid.Peak = bad
		_, err := SetMediaPrices(u.Id, invalid, start)
		require.ErrorIs(t, err, ErrMediaConflict)
	}
	rates.Peak = 70
	rates.Storage = 16
	changed, err := SetMediaPrices(u.Id, rates, start)
	require.NoError(t, err)
	require.EqualValues(t, 1, changed.Revision)
	_, err = SetMediaPrices(u.Id, rates, start)
	require.ErrorIs(t, err, ErrMediaPriceChanged)
	_, err = BuyMedia(u.Id, 1, 1, 0, "stale-order-key-000", start, 0)
	require.ErrorIs(t, err, ErrMediaPriceChanged)
	_, err = BuyMedia(u.Id, 0, 1, 0, "zero-block-key-000", start, 1)
	require.ErrorIs(t, err, ErrMediaConflict)
	o, err := BuyMedia(u.Id, 1, 12, 0, "yearly-order-key-000", start, 1)
	require.NoError(t, err)
	require.Equal(t, 192, o.Yuan)
	require.NoError(t, BeginMediaRead(u.Id, "new", MediaGB, start.Add(time.Second)))
	for _, r := range []struct {
		id string
		n  int64
	}{{"offpeak", MediaGB / 2}, {"peak", MediaGB}, {"new", MediaGB / 4}} {
		require.NoError(t, CompleteMediaRead(r.id, "download", r.n, a, "cloud"))
		require.NoError(t, CompleteMediaRead(r.id, "download", r.n, a, "cloud"))
	}
	var day MediaDay
	require.NoError(t, DB.Where("user_id=?", u.Id).First(&day).Error)
	require.Equal(t, "0.95", day.Amount().String())
	require.Equal(t, MediaGB, day.LegacyBytes())
	require.Equal(t, MediaGB/2, day.OffPeakBytes)
	require.Equal(t, MediaGB*5/4, day.PeakBytes)
	var rows []MediaTransfer
	require.NoError(t, DB.Where("user_id=?", u.Id).Order("started").Find(&rows).Error)
	require.Len(t, rows, 3)
	require.Equal(t, "0.125", rows[0].Amount().String())
	require.Equal(t, "0.5", rows[1].Amount().String())
	require.Equal(t, "0.175", rows[2].Amount().String())
	require.NoError(t, SettleMedia(u.Id, day.Day, midnight.AddDate(0, 0, 1)))
	require.NoError(t, SettleMedia(u.Id, day.Day, midnight.AddDate(0, 0, 1)))
	q, err := GetUserQuota(u.Id, true)
	require.NoError(t, err)
	require.Equal(t, (300-192)*500000-400000, q)
}
