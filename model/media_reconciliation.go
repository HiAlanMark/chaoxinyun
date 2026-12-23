package model

import (
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"time"
)

// Provider logs are independent evidence. No reconciliation operation writes a
// wallet, media day or transfer. Do not keep query strings, IPs or raw lines.
type MediaCloudRead struct {
	Provider     string `gorm:"size:8;primaryKey;index:media_cloud_day,priority:1"`
	RequestID    string `gorm:"size:160;primaryKey"`
	Day          string `gorm:"size:10;index:media_cloud_day,priority:2"`
	UserID       int
	AssetID      string `gorm:"size:100"`
	Started      int64
	Bytes        int64
	Verification bool
}

type MediaLogFile struct {
	Digest   string `gorm:"size:64;primaryKey"`
	Provider string `gorm:"size:8;index"`
	Imported int64
	Rejected int64
}

type MediaLogSync struct {
	Provider string `gorm:"size:8;primaryKey" json:"provider"`
	State    string `gorm:"size:16" json:"state"`
	Checked  int64  `json:"checked"`
	LastOK   int64  `json:"last_ok"`
}

func SaveMediaLogRows(db *gorm.DB, rows []MediaCloudRead) error {
	if len(rows) == 0 {
		return nil
	}
	return db.Clauses(clause.OnConflict{DoNothing: true}).CreateInBatches(rows, 200).Error
}

type ReconciliationItem struct {
	Status    string `json:"status"`
	UserID    int    `json:"user_id"`
	AssetID   string `json:"asset_id"`
	RequestID string `json:"request_id"`
	GatewayID string `json:"gateway_id"`
	Started   int64  `json:"started"`
	Gateway   int64  `json:"gateway"`
	Cloud     int64  `json:"cloud"`
}
type ReconciliationTotal struct {
	Status   string          `json:"status"`
	Requests int64           `json:"requests"`
	Gateway  int64           `json:"gateway"`
	Cloud    int64           `json:"cloud"`
	Units    decimal.Decimal `json:"-"`
	Amount   string          `json:"amount_cny"`
}
type ReconciliationReport struct {
	Sync     MediaLogSync          `json:"sync"`
	Files    int64                 `json:"files"`
	Latest   int64                 `json:"latest"`
	Rejected int64                 `json:"rejected"`
	Items    []ReconciliationItem  `json:"items"`
	Totals   []ReconciliationTotal `json:"totals"`
	More     bool                  `json:"more"`
}

// Anchor a match to the gateway day, even if the provider timestamp falls
// across midnight. Bind the owner and object as well as the provider request.
const mediaJoin = `g.provider=c.provider AND g.cloud_request_id=c.request_id AND g.user_id=c.user_id AND g.asset_id=c.asset_id AND c.verification=false`
const mediaComparison = `(
 SELECT g.user_id, g.asset_id, g.started, g.id AS gateway_id, g.cloud_request_id AS request_id,
 g.bytes AS gateway, COALESCE(c.bytes,0) AS cloud, g.bytes*g.rate_fen AS units,
 CASE WHEN g.cloud_request_id='' THEN 'no_id'
 WHEN c.request_id IS NULL AND g.started > ? THEN 'pending'
 WHEN c.request_id IS NULL THEN 'gateway_only'
 WHEN c.bytes <> g.bytes THEN 'different' ELSE 'matched' END AS status
 FROM media_transfers g LEFT JOIN media_cloud_reads c ON ` + mediaJoin + `
 WHERE g.provider=? AND g.day=?
 UNION ALL
 SELECT c.user_id,c.asset_id,c.started,'' AS gateway_id,c.request_id,0 AS gateway,c.bytes AS cloud,0 AS units,
 CASE WHEN c.verification THEN 'verification' WHEN c.started > ? THEN 'pending' ELSE 'cloud_only' END AS status
 FROM media_cloud_reads c LEFT JOIN media_transfers g ON ` + mediaJoin + `
 WHERE c.provider=? AND c.day=? AND g.id IS NULL
 ) AS comparison`

func MediaReconciliation(db *gorm.DB, provider, day string, uid, page int, status string, now time.Time) (ReconciliationReport, error) {
	out := ReconciliationReport{Items: []ReconciliationItem{}, Totals: []ReconciliationTotal{}}
	var stats struct{ Files, Latest, Rejected int64 }
	if err := db.Where("provider = ?", provider).Limit(1).Find(&out.Sync).Error; err != nil {
		return out, err
	}
	if out.Sync.Provider == "" {
		out.Sync = MediaLogSync{Provider: provider, State: "waiting"}
	}
	if err := db.Model(&MediaLogFile{}).Where("provider = ?", provider).Select("count(*) AS files, coalesce(max(imported),0) AS latest, coalesce(sum(rejected),0) AS rejected").Scan(&stats).Error; err != nil {
		return out, err
	}
	out.Files, out.Latest, out.Rejected = stats.Files, stats.Latest, stats.Rejected
	cutoff := now.Add(-24 * time.Hour).Unix()
	q := db.Table(mediaComparison, cutoff, provider, day, cutoff, provider, day)
	if uid > 0 {
		q = q.Where("user_id = ?", uid)
	}
	q = q.Session(&gorm.Session{})
	if err := q.Select("status,count(*) AS requests,sum(gateway) AS gateway,sum(cloud) AS cloud,sum(units) AS units").Group("status").Order("status").Scan(&out.Totals).Error; err != nil {
		return out, err
	}
	for i := range out.Totals {
		out.Totals[i].Amount = out.Totals[i].Units.Shift(-11).String()
	}
	if status != "" {
		q = q.Where("status = ?", status)
	}
	const size = 25
	err := q.Order("started DESC, request_id, gateway_id").Limit(size + 1).Offset((page - 1) * size).Scan(&out.Items).Error
	out.More = len(out.Items) > size
	out.Items = out.Items[:min(len(out.Items), size)]
	return out, err
}
