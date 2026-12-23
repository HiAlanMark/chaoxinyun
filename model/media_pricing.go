package model

import (
	"errors"
	"time"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Unit prices are integral fen per decimal GB. The immutable revision is also
// the optimistic lock shared by all replicas. Zero denotes the launch tariff.
type MediaRates struct {
	Revision int64 `gorm:"primaryKey;autoIncrement:false" json:"revision"`
	Storage  int64 `json:"storage_fen"`
	OffPeak  int64 `json:"off_peak_fen"`
	Peak     int64 `json:"peak_fen"`
}

type MediaTariff struct {
	MediaRates `gorm:"embedded"`
	Operator   int   `json:"operator"`
	Created    int64 `json:"created_at"`
}

var ErrMediaPriceChanged = errors.New("media price changed")

func DefaultMediaRates() MediaRates {
	return MediaRates{Storage: 15, OffPeak: 25, Peak: 50}
}
func (p MediaRates) valid() bool {
	return p.Revision >= 0 && p.Revision <= 1<<53-1 && p.Storage > 0 && p.Storage <= 100000 && p.OffPeak > 0 && p.OffPeak <= 100000 && p.Peak > 0 && p.Peak <= 100000
}
func MediaPrices(tx *gorm.DB) (MediaRates, error) {
	var t MediaTariff
	r := tx.Order("revision DESC").Limit(1).Find(&t)
	if r.Error != nil {
		return MediaRates{}, r.Error
	}
	if r.RowsAffected == 0 {
		return DefaultMediaRates(), nil
	}
	if !t.valid() {
		return MediaRates{}, ErrMediaConflict
	}
	return t.MediaRates, nil
}
func SetMediaPrices(operator int, proposal MediaRates, now time.Time) (MediaTariff, error) {
	var change MediaTariff
	if operator <= 0 || !proposal.valid() || proposal.Revision == 1<<53-1 {
		return change, ErrMediaConflict
	}
	current, err := MediaPrices(DB)
	if err != nil {
		return change, err
	}
	if current.Revision != proposal.Revision {
		return change, ErrMediaPriceChanged
	}
	if current == proposal {
		return change, ErrMediaConflict
	}
	proposal.Revision++
	change = MediaTariff{MediaRates: proposal, Operator: operator, Created: now.Unix()}
	r := DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&change)
	if r.Error != nil {
		return MediaTariff{}, r.Error
	}
	if r.RowsAffected != 1 {
		return MediaTariff{}, ErrMediaPriceChanged
	}
	return change, nil
}
func (p MediaRates) TrafficRate(now time.Time) int64 {
	if now.In(MediaZone).Hour() < 8 {
		return p.OffPeak
	}
	return p.Peak
}

// A billable read has a stable gateway ID even for HTTP ranges. Keep the name
// at read time so later renames and garbage collection do not erase evidence.
type MediaTransfer struct {
	ID             string `gorm:"size:48;primaryKey" json:"id"`
	UserID         int    `gorm:"index:media_file_day,priority:1" json:"-"`
	Day            string `gorm:"size:10;index:media_file_day,priority:2;index:media_origin_day,priority:2" json:"day"`
	AssetID        string `gorm:"size:100;index:media_file_day,priority:3" json:"asset_id"`
	Filename       string `gorm:"size:180" json:"filename"`
	Provider       string `gorm:"size:8;index:media_origin_day,priority:1;index:media_request,priority:1" json:"provider"`
	CloudRequestID string `gorm:"size:160;index:media_request,priority:2" json:"-"`
	Purpose        string `gorm:"size:12" json:"purpose"`
	Started        int64  `json:"started_at"`
	RateFen        int64  `json:"rate_fen"`
	Revision       int64  `json:"revision"`
	Bytes          int64  `json:"bytes"`
}

func (r MediaTransfer) Amount() decimal.Decimal {
	return decimal.NewFromInt(r.Bytes).Mul(decimal.New(r.RateFen, -11))
}

// traffic_units stores the exact sum of (bytes * fen/GB) before conversion
// and rounding. Pre-upgrade counters have no time breakdown. Only their
// unclassified remainder may ever be charged the original ¥0.15/GB rate.
func (d MediaDay) LegacyBytes() int64 { return d.Bytes() - d.OffPeakBytes - d.PeakBytes }
func (d MediaDay) Amount() decimal.Decimal {
	return d.TrafficUnits.Add(decimal.NewFromInt(d.LegacyBytes()).Mul(decimal.NewFromInt(15))).Shift(-11)
}
