package model

import (
	"errors"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	MediaGB    int64 = 1_000_000_000
	MediaBlock       = 100 * MediaGB
	MediaGrace       = 7 * 86400
)

var (
	MediaZone        = time.FixedZone("CST", 8*3600)
	ErrMediaCapacity = errors.New("storage capacity exceeded")
	ErrMediaFunds    = errors.New("insufficient media balance")
	ErrMediaConflict = errors.New("invalid or expired asset operation")
)

// A grant is a separately renewable pool. Expiry cannot silently evict objects
// from another purchase. Grant zero is the account's single temporary pool.
type MediaGrant struct {
	ID      int64 `json:"id"`
	UserID  int   `gorm:"index" json:"user_id"`
	Blocks  int   `json:"blocks"`
	Expires int64 `gorm:"index" json:"expires_at"`
}
type MediaAsset struct {
	ID        string  `gorm:"size:100;primaryKey" json:"id"`
	UserID    int     `gorm:"index:media_owner,priority:1" json:"user_id"`
	TokenID   int     `json:"token_id"`
	GrantID   int64   `gorm:"index:media_owner,priority:2" json:"grant_id"`
	Name      string  `gorm:"size:180" json:"filename"`
	Kind      string  `gorm:"size:12" json:"type"`
	MIME      string  `gorm:"size:64" json:"content_type"`
	Provider  string  `gorm:"size:8" json:"provider"`
	Size      int64   `json:"size"`
	Width     int     `json:"width"`
	Height    int     `json:"height"`
	Seconds   float64 `json:"duration"`
	State     string  `gorm:"size:16;index:media_gc,priority:1" json:"status"`
	Created   int64   `json:"created_at"`
	Expires   int64   `gorm:"index:media_gc,priority:2" json:"expires_at"`
	Duplicate bool    `json:"-"`
	RetryAt   int64   `json:"-"`
}
type MediaOrder struct {
	ID         int64  `json:"id"`
	UserID     int    `gorm:"uniqueIndex:media_replay,priority:1" json:"user_id"`
	RequestKey string `gorm:"size:64;uniqueIndex:media_replay,priority:2" json:"-"`
	GrantID    int64  `json:"grant_id"`
	Renewal    bool   `json:"renewal"`
	Blocks     int    `json:"blocks"`
	Months     int    `json:"months"`
	Yuan       int    `json:"yuan"`
	Quota      int    `json:"quota"`
	Created    int64  `json:"created_at"`
	Expires    int64  `json:"expires_at"`
}

// Byte counters are the source of truth. Never round each range to a GB.
type MediaDay struct {
	UserID        int             `gorm:"primaryKey;autoIncrement:false" json:"user_id"`
	Day           string          `gorm:"primaryKey;size:10;index" json:"day"`
	UploadBytes   int64           `json:"upload"`
	ModelBytes    int64           `json:"model"`
	PreviewBytes  int64           `json:"preview"`
	DownloadBytes int64           `json:"download"`
	OffPeakBytes  int64           `gorm:"default:0" json:"off_peak"`
	PeakBytes     int64           `gorm:"default:0" json:"peak"`
	TrafficUnits  decimal.Decimal `gorm:"type:decimal(36,0);default:0" json:"-"`
	Charged       int             `json:"charged_quota"`
	Settled       bool            `gorm:"index" json:"settled"`
}

func (d MediaDay) Bytes() int64      { return d.ModelBytes + d.PreviewBytes + d.DownloadBytes }
func MediaDate(now time.Time) string { return now.In(MediaZone).Format(time.DateOnly) }
func mediaUser(tx *gorm.DB, uid int) (User, error) {
	var u User
	err := lockForUpdate(tx).Select("id", "quota", "status").Where("id = ?", uid).First(&u).Error
	if err == nil && u.Status != common.UserStatusEnabled {
		err = ErrMediaConflict
	}
	return u, err
}

// Use the same atomic Redis reservation as model calls. Persist the wallet
// delta in the order/settlement transaction, never in the batch queue.
type mediaDebit struct{ cached int }

func (m *mediaDebit) rollback(uid int) {
	if m.cached > 0 {
		if _, err := cacheApplyUserQuotaDelta(uid, int64(m.cached)); err != nil {
			common.SysError(common.LogText("media wallet compensation failed for user %d", uid))
		}
	}
}
func (m *mediaDebit) apply(tx *gorm.DB, u User, amount int) error {
	if amount < 0 || amount > u.Quota {
		return ErrMediaFunds
	}
	if amount == 0 {
		return nil
	}
	if common.RedisEnabled {
		result, err := cacheTryReserveUserQuota(u.Id, int64(amount))
		if err == nil && result == cacheQuotaMiss {
			if _, err = GetUserCache(u.Id); err == nil {
				result, err = cacheTryReserveUserQuota(u.Id, int64(amount))
			}
		}
		if err != nil {
			return err
		}
		if result == cacheQuotaInsufficient {
			return ErrMediaFunds
		}
		if result != cacheQuotaOK {
			return ErrMediaConflict
		}
		m.cached = amount
	}
	r := tx.Model(&User{}).Where("id = ? AND quota >= ?", u.Id, amount).UpdateColumn("quota", gorm.Expr("quota - ?", amount))
	if r.Error != nil {
		return r.Error
	}
	if r.RowsAffected != 1 {
		return ErrMediaFunds
	}
	return nil
}
func mediaPeriodEnd(start time.Time, months int) int64 {
	t := start.In(MediaZone)
	first := time.Date(t.Year(), t.Month()+time.Month(months), 1, t.Hour(), t.Minute(), t.Second(), 0, MediaZone)
	last := first.AddDate(0, 1, -1).Day()
	return first.AddDate(0, 0, min(t.Day(), last)-1).Unix()
}
func BuyMedia(uid, blocks, months int, renew int64, key string, now time.Time, revision int64) (MediaOrder, error) {
	var order MediaOrder
	if uid <= 0 || blocks < 1 || blocks > 1000 || (months != 1 && months != 12) || renew < 0 || len(key) < 16 || len(key) > 64 {
		return order, ErrMediaConflict
	}
	var debit mediaDebit
	err := DB.Transaction(func(tx *gorm.DB) error {
		u, err := mediaUser(tx, uid)
		if err != nil {
			return err
		}
		r := tx.Where("user_id = ? AND request_key = ?", uid, key).Limit(1).Find(&order)
		if r.Error != nil {
			return r.Error
		}
		if r.RowsAffected != 0 {
			if order.Blocks != blocks || order.Months != months || order.Renewal != (renew != 0) || (renew != 0 && order.GrantID != renew) {
				return ErrMediaConflict
			}
			return nil
		}
		rates, err := MediaPrices(tx)
		if err != nil {
			return err
		}
		if revision != rates.Revision {
			return ErrMediaPriceChanged
		}
		// Each block is 100 GB so a rate in fen/GB is whole yuan per block.
		total := blocks * months * int(rates.Storage)
		charge, err := operation_setting.CNYQuota(decimal.NewFromInt(int64(total)), true)
		if err != nil || charge <= 0 {
			return ErrMediaConflict
		}
		g := MediaGrant{UserID: uid, Blocks: blocks, Expires: mediaPeriodEnd(now, months)}
		if renew != 0 {
			if err := tx.Where("id = ? AND user_id = ? AND expires > ?", renew, uid, now.Unix()-MediaGrace).First(&g).Error; err != nil {
				return err
			}
			if blocks != g.Blocks {
				return ErrMediaConflict
			}
			g.Expires = mediaPeriodEnd(time.Unix(max(now.Unix(), g.Expires), 0), months)
			if err := tx.Model(&g).Update("expires", g.Expires).Error; err != nil {
				return err
			}
			if err := tx.Model(&MediaAsset{}).Where("user_id = ? AND grant_id = ? AND state IN ?", uid, g.ID, []string{"ready", "pending"}).Update("expires", g.Expires).Error; err != nil {
				return err
			}
		} else if err := tx.Create(&g).Error; err != nil {
			return err
		}
		if err := checkMediaBalance(tx, u, decimal.Zero, charge, now); err != nil {
			return err
		}
		if err := debit.apply(tx, u, charge); err != nil {
			return err
		}
		order = MediaOrder{UserID: uid, RequestKey: key, GrantID: g.ID, Renewal: renew != 0, Blocks: blocks, Months: months, Yuan: total, Quota: charge, Created: now.Unix(), Expires: g.Expires}
		return tx.Create(&order).Error
	})
	if err != nil {
		debit.rollback(uid)
	}
	return order, err
}

func MediaScope(db *gorm.DB, uid, token int) *gorm.DB {
	db = db.Where("user_id = ?", uid)
	if token < 0 || uid < 1 {
		return db.Where("1=0")
	}
	if token > 0 {
		db = db.Where("(token_id = ? OR token_id = 0)", token)
	}
	return db
}
func mediaSpace(tx *gorm.DB, uid int, grant int64, size, now int64) (int64, error) {
	if size <= 0 || size > MediaGB || grant < 0 {
		return 0, ErrMediaCapacity
	}
	limit, expires := MediaGB, now+86400
	if grant > 0 {
		var g MediaGrant
		if err := tx.Where("user_id = ? AND id = ? AND expires > ?", uid, grant, now).First(&g).Error; err != nil {
			return 0, err
		}
		limit = int64(g.Blocks) * MediaBlock
		expires = g.Expires
	}
	var used int64
	err := tx.Model(&MediaAsset{}).Where("user_id = ? AND grant_id = ? AND expires > ? AND state IN ?", uid, grant, now, []string{"ready", "pending"}).Select("COALESCE(SUM(size),0)").Scan(&used).Error
	if err != nil {
		return 0, err
	}
	if used > limit-size {
		return 0, ErrMediaCapacity
	}
	return expires, nil
}

// Serialize reservations on the account even when API keys or replicas differ.
func ReserveMedia(a *MediaAsset) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		if _, err := mediaUser(tx, a.UserID); err != nil {
			return err
		}
		expiry, err := mediaSpace(tx, a.UserID, a.GrantID, a.Size, a.Created)
		if err != nil {
			return err
		}
		a.Expires = expiry
		a.State = "pending"
		return tx.Create(a).Error
	})
}
func FindMedia(uid, token int, id string) (MediaAsset, error) {
	var a MediaAsset
	err := MediaScope(DB, uid, token).Where("id = ? AND state <> ?", id, "deleting").First(&a).Error
	return a, err
}
func recordMediaBytes(tx *gorm.DB, uid int, kind string, n int64, now time.Time, rate int64) error {
	if n <= 0 || n > MediaGB || uid < 1 {
		return ErrMediaConflict
	}
	col := map[string]string{"upload": "upload_bytes", "preview": "preview_bytes", "download": "download_bytes", "model": "model_bytes"}[kind]
	if col == "" {
		return ErrMediaConflict
	}
	day := MediaDay{UserID: uid, Day: MediaDate(now)}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&day).Error; err != nil {
		return err
	}
	changes := map[string]any{col: gorm.Expr(col+" + ?", n), "settled": false}
	if kind != "upload" {
		if rate < 1 || rate > 100000 {
			return ErrMediaConflict
		}
		period := "peak_bytes"
		if now.In(MediaZone).Hour() < 8 {
			period = "off_peak_bytes"
		}
		changes[period] = gorm.Expr("COALESCE("+period+",0) + ?", n)
		changes["traffic_units"] = gorm.Expr("COALESCE(traffic_units,0) + ?", n*rate)
	}
	return tx.Model(&day).Updates(changes).Error
}
func FinishMedia(a *MediaAsset, now time.Time) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		r := tx.Model(a).Where("state = ? AND expires > ?", "pending", now.Unix()).Updates(map[string]any{"state": "ready", "seconds": a.Seconds, "width": a.Width, "height": a.Height})
		if r.Error != nil {
			return r.Error
		}
		if r.RowsAffected == 0 {
			return ErrMediaConflict
		}
		a.State = "ready"
		return recordMediaBytes(tx, a.UserID, "upload", a.Size, now, 0)
	})
}
func SettleMedia(uid int, day string, now time.Time) error {
	if day >= MediaDate(now) {
		return ErrMediaConflict
	}
	var debit mediaDebit
	err := DB.Transaction(func(tx *gorm.DB) error {
		u, err := mediaUser(tx, uid)
		if err != nil {
			return err
		}
		var d MediaDay
		if err = lockForUpdate(tx).Where("user_id = ? AND day = ?", uid, day).First(&d).Error; err != nil {
			return err
		}
		if d.LegacyBytes() < 0 || d.TrafficUnits.IsNegative() {
			return ErrMediaConflict
		}
		if d.Settled {
			return nil
		}
		q, err := operation_setting.CNYQuota(d.Amount(), false)
		if err != nil || q < d.Charged || d.Charged < 0 {
			return ErrMediaConflict
		}
		if err = debit.apply(tx, u, q-d.Charged); err != nil {
			return err
		}
		return tx.Model(&d).Updates(map[string]any{"charged": q, "settled": true}).Error
	})
	if err != nil {
		debit.rollback(uid)
	}
	return err
}

// The same user lock protects capacity changes, renewals and garbage collection.
func PromoteMedia(uid int, id string, grant int64, now int64, copyObject func(MediaAsset) error) error {
	if grant <= 0 {
		return ErrMediaConflict
	}
	// Record that both object paths may exist before attempting cloud copy.
	// This marker survives an interrupted copy or a rolled-back transaction.
	r := DB.Model(&MediaAsset{}).Where("id = ? AND user_id = ? AND grant_id = 0 AND state = ? AND expires > ?", id, uid, "ready", now).UpdateColumn("duplicate", true)
	if r.Error != nil {
		return r.Error
	}
	if r.RowsAffected != 1 {
		return ErrMediaConflict
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		if _, err := mediaUser(tx, uid); err != nil {
			return err
		}
		var a MediaAsset
		if err := lockForUpdate(tx).Where("user_id = ? AND id = ? AND grant_id = 0 AND expires > ? AND state = ?", uid, id, now, "ready").First(&a).Error; err != nil {
			return err
		}
		exp, err := mediaSpace(tx, uid, grant, a.Size, now)
		if err != nil {
			return err
		}
		a.GrantID = grant
		if err := copyObject(a); err != nil {
			return err
		}
		return tx.Model(&a).Updates(map[string]any{"grant_id": grant, "expires": exp, "retry_at": max(now, a.Created+900)}).Error
	})
}
func RetireMedia(a MediaAsset, now int64, manual bool) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		var u User
		if err := lockForUpdate(tx).Unscoped().Select("id").Where("id = ?", a.UserID).First(&u).Error; err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		q := tx.Model(&MediaAsset{}).Where("id = ? AND user_id = ? AND grant_id = ? AND state = ? AND state <> ?", a.ID, a.UserID, a.GrantID, a.State, "deleting")
		if !manual {
			q = q.Where("(grant_id = 0 AND expires <= ?) OR (grant_id > 0 AND expires <= ?) OR (state = ? AND created <= ?)", now, now-MediaGrace, "pending", now-3600)
		}
		r := q.Updates(map[string]any{"state": "deleting", "retry_at": max(a.Created+900, now)})
		if r.Error != nil {
			return r.Error
		}
		if r.RowsAffected == 0 {
			return ErrMediaConflict
		}
		return nil
	})
}

// Outstanding metered delivery is limited by available wallet balance. A short
// reservation survives a client disconnect, but never becomes a charge itself.
type MediaRead struct {
	ID       string `gorm:"size:48;primaryKey"`
	UserID   int    `gorm:"index"`
	Bytes    int64
	Started  int64
	RateFen  int64
	Revision int64
	Expires  int64 `gorm:"index"`
}

func checkMediaBalance(tx *gorm.DB, u User, proposed decimal.Decimal, purchase int, now time.Time) error {
	uid := u.Id
	var pending decimal.Decimal
	if err := tx.Model(&MediaRead{}).Where("user_id = ? AND expires > ?", uid, now.Unix()).Select("COALESCE(SUM(bytes * COALESCE(NULLIF(rate_fen,0),15)),0)").Scan(&pending).Error; err != nil {
		return err
	}
	var days []MediaDay
	if err := tx.Where("user_id = ? AND settled = ?", uid, false).Find(&days).Error; err != nil {
		return err
	}
	if pending.IsNegative() || proposed.IsNegative() || purchase < 0 {
		return ErrMediaConflict
	}
	outstanding, err := operation_setting.CNYQuota(proposed.Add(pending.Shift(-11)), true)
	if err != nil {
		return err
	}
	if outstanding < 0 || outstanding > u.Quota-purchase {
		return ErrMediaFunds
	}
	outstanding += purchase
	for _, d := range days {
		if d.LegacyBytes() < 0 || d.TrafficUnits.IsNegative() {
			return ErrMediaConflict
		}
		q, err := operation_setting.CNYQuota(d.Amount(), false)
		if err != nil {
			return err
		}
		if q > d.Charged {
			if d.Charged < 0 || q-d.Charged > u.Quota-outstanding {
				return ErrMediaFunds
			}
			outstanding += q - d.Charged
		}
	}
	if outstanding > u.Quota {
		return ErrMediaFunds
	}
	if common.RedisEnabled {
		v, e := getUserQuotaCache(uid)
		if e != nil {
			return e
		}
		if v < outstanding {
			return ErrMediaFunds
		}
	}
	return nil
}
func BeginMediaRead(uid int, key string, n int64, now time.Time) error {
	if n < 1 || n > MediaGB || key == "" || len(key) > 48 {
		return ErrMediaConflict
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		u, err := mediaUser(tx, uid)
		if err != nil {
			return err
		}
		rates, err := MediaPrices(tx)
		if err != nil {
			return err
		}
		rate := rates.TrafficRate(now)
		if err := checkMediaBalance(tx, u, decimal.New(n*rate, -11), 0, now); err != nil {
			return err
		}
		return tx.Create(&MediaRead{ID: key, UserID: uid, Bytes: n, Started: now.Unix(), RateFen: rate, Revision: rates.Revision, Expires: now.Unix() + 600}).Error
	})
}
func CompleteMediaRead(key, kind string, n int64, asset MediaAsset, cloudID string) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		var hold MediaRead
		r := lockForUpdate(tx).Where("id = ?", key).Limit(1).Find(&hold)
		if r.Error != nil || r.RowsAffected == 0 {
			return r.Error
		}
		// Serialize moving bytes from the hold to the daily counter with purchases.
		var u User
		if err := lockForUpdate(tx).Unscoped().Select("id").Where("id = ?", hold.UserID).First(&u).Error; err != nil {
			return err
		}
		if asset.UserID != hold.UserID || asset.ID == "" || n < 0 || n > hold.Bytes || (kind != "model" && kind != "download" && kind != "preview") {
			return ErrMediaConflict
		}
		if n > 0 {
			start := time.Unix(hold.Started, 0)
			if len(cloudID) > 160 {
				cloudID = ""
			}
			row := MediaTransfer{ID: key, UserID: hold.UserID, Day: MediaDate(start), AssetID: asset.ID, Filename: asset.Name, Provider: asset.Provider, CloudRequestID: cloudID, Purpose: kind, Started: hold.Started, RateFen: hold.RateFen, Revision: hold.Revision, Bytes: n}
			if err := tx.Create(&row).Error; err != nil {
				return err
			}
			if err := recordMediaBytes(tx, hold.UserID, kind, n, start, hold.RateFen); err != nil {
				return err
			}
		}
		return tx.Delete(&hold).Error
	})
}
