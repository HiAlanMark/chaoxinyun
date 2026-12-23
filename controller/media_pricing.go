package controller

import (
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

type mediaDaySummary struct {
	model.MediaDay
	Amount string `json:"amount_cny"`
	Legacy int64  `json:"legacy_bytes"`
}

func MediaPrices(c *gin.Context) {
	rates, err := model.MediaPrices(model.DB)
	if err != nil {
		mediaFail(c, err)
		return
	}
	c.JSON(200, rates)
}
func MediaTariffHistory(c *gin.Context) {
	var changes []model.MediaTariff
	if err := model.DB.Order("revision DESC").Limit(20).Find(&changes).Error; err != nil {
		mediaFail(c, err)
		return
	}
	rates := model.DefaultMediaRates()
	if len(changes) > 0 {
		rates = changes[0].MediaRates
	}
	c.JSON(200, gin.H{"rates": rates, "history": changes})
}
func UpdateMediaPrices(c *gin.Context) {
	var in model.MediaRates
	if !mediaJSON(c, &in) {
		mediaFail(c, model.ErrMediaConflict)
		return
	}
	changed, err := model.SetMediaPrices(c.GetInt("id"), in, time.Now())
	if err != nil {
		mediaFail(c, err)
		return
	}
	c.JSON(200, changed)
}

func UserMediaTraffic(c *gin.Context) { mediaTraffic(c, c.GetInt("id"), false) }
func AdminMediaTraffic(c *gin.Context) {
	uid, _ := strconv.Atoi(c.Query("user_id"))
	mediaTraffic(c, uid, true)
}
func mediaTraffic(c *gin.Context, uid int, admin bool) {
	day := c.Query("day")
	_, err := time.Parse(time.DateOnly, day)
	page, e := strconv.Atoi(c.DefaultQuery("page", "1"))
	asset := strings.TrimSpace(c.Query("asset_id"))
	if uid < 1 || err != nil || e != nil || page < 1 || page > 1000000 || len(asset) > 100 {
		mediaFail(c, model.ErrMediaConflict)
		return
	}
	q := model.DB.Model(&model.MediaTransfer{}).Where("user_id = ? AND day = ?", uid, day)
	if asset != "" {
		q = q.Where("asset_id = ?", asset)
	}
	type detail struct {
		model.MediaTransfer
		Amount  string `json:"amount_cny"`
		CloudID string `json:"cloud_request_id,omitempty"`
	}
	var totals struct {
		Bytes int64
		Units decimal.Decimal
	}
	q = q.Session(&gorm.Session{})
	if err := q.Select("COALESCE(SUM(bytes),0) AS bytes, COALESCE(SUM(bytes * rate_fen),0) AS units").Scan(&totals).Error; err != nil {
		mediaFail(c, err)
		return
	}
	const size = 25
	var rows []model.MediaTransfer
	if err := q.Order("started DESC, id DESC").Offset((page - 1) * size).Limit(size + 1).Find(&rows).Error; err != nil {
		mediaFail(c, err)
		return
	}
	items := make([]detail, 0, min(size, len(rows)))
	for _, r := range rows[:min(len(rows), size)] {
		d := detail{MediaTransfer: r, Amount: r.Amount().String()}
		if admin {
			d.CloudID = r.CloudRequestID
		}
		items = append(items, d)
	}
	c.JSON(200, gin.H{"items": items, "more": len(rows) > size, "bytes": totals.Bytes, "amount_cny": totals.Units.Shift(-11).String()})
}

func AdminMediaReconciliation(c *gin.Context) {
	provider, day, status := c.Query("provider"), c.Query("day"), c.Query("status")
	_, err := time.Parse(time.DateOnly, day)
	uid, ue := strconv.Atoi(c.DefaultQuery("user_id", "0"))
	page, pe := strconv.Atoi(c.DefaultQuery("page", "1"))
	if err != nil || (provider != "oss" && provider != "tos") || ue != nil || uid < 0 || pe != nil || page < 1 || page > 1_000_000 {
		mediaFail(c, model.ErrMediaConflict)
		return
	}
	switch status {
	case "", "different", "matched", "cloud_only", "gateway_only", "pending", "no_id", "verification":
	default:
		mediaFail(c, model.ErrMediaConflict)
		return
	}
	report, err := model.MediaReconciliation(model.DB.WithContext(c.Request.Context()), provider, day, uid, page, status, time.Now())
	if err != nil {
		mediaFail(c, err)
		return
	}
	c.JSON(200, report)
}
