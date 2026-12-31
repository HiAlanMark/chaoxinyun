package controller

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/arkmedia"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

func mediaFail(c *gin.Context, err error) {
	status, code := 503, "media_unavailable"
	switch {
	case errors.Is(err, model.ErrMediaPriceChanged):
		status, code = 409, "media_price_changed"
	case errors.Is(err, model.ErrMediaCapacity):
		status, code = 409, "media_capacity"
	case errors.Is(err, model.ErrMediaFunds):
		status, code = 402, "media_balance"
	case errors.Is(err, model.ErrMediaConflict), errors.Is(err, arkmedia.ErrInvalid):
		status, code = 400, "invalid_asset"
	case errors.Is(err, arkmedia.ErrMissing), errors.Is(err, gorm.ErrRecordNotFound):
		status, code = 404, "asset_not_found"
	}
	c.JSON(status, gin.H{"success": false, "code": code, "error": gin.H{"code": code, "message": code}})
}
func mediaToken(c *gin.Context) int {
	if strings.HasPrefix(c.FullPath(), "/v1/") {
		if token := c.GetInt("token_id"); token > 0 {
			return token
		}
		return -1
	}
	return 0
}
func mediaJSON(c *gin.Context, v any) bool {
	return c.ContentType() == "application/json" && common.DecodeJsonBody(http.MaxBytesReader(c.Writer, c.Request.Body, 4096), v) == nil
}
func validMediaName(s string) bool {
	return len(s) <= 180 && !strings.ContainsAny(s, `/`) && strings.IndexFunc(s, unicode.IsControl) < 0
}
func CreateMedia(c *gin.Context) {
	var in struct {
		Provider string `json:"provider"`
		Model    string `json:"model"`
		Name     string `json:"filename"`
		Kind     string `json:"type"`
		MIME     string `json:"content_type"`
		Size     int64  `json:"size"`
		GrantID  int64  `json:"grant_id"`
	}
	if !mediaJSON(c, &in) || !validMediaName(in.Name) || in.Kind == "" {
		mediaFail(c, arkmedia.ErrInvalid)
		return
	}
	provider, ok := uploadProvider(in.Model, in.Provider, false)
	if !ok {
		mediaFail(c, arkmedia.ErrInvalid)
		return
	}
	if !permitsMediaUpload(mediaModelNames(c), in.Model, provider) {
		c.JSON(403, gin.H{"code": "asset_model_forbidden"})
		return
	}
	a := model.MediaAsset{UserID: c.GetInt("id"), TokenID: mediaToken(c), Name: in.Name, Kind: in.Kind, MIME: in.MIME, Size: in.Size, GrantID: in.GrantID}
	ticket, err := arkmedia.NewAsset(&a, provider)
	if err != nil {
		mediaFail(c, err)
		return
	}
	c.JSON(200, ticket)
}
func MediaDetail(c *gin.Context) {
	a, err := model.FindMedia(c.GetInt("id"), mediaToken(c), c.Param("id"))
	if err != nil {
		mediaFail(c, err)
		return
	}
	if err = arkmedia.InspectAsset(c.Request.Context(), &a); err != nil {
		mediaFail(c, err)
		return
	}
	c.JSON(200, a)
}
func MediaAction(c *gin.Context) {
	var in struct {
		Action  string `json:"action"`
		Name    string `json:"filename"`
		GrantID int64  `json:"grant_id"`
	}
	if c.Request.Method == http.MethodDelete {
		in.Action = "delete"
	} else if !mediaJSON(c, &in) {
		mediaFail(c, arkmedia.ErrInvalid)
		return
	}
	uid, token := c.GetInt("id"), mediaToken(c)
	a, err := model.FindMedia(uid, token, c.Param("id"))
	if err != nil {
		mediaFail(c, err)
		return
	}
	if token > 0 && a.TokenID != token {
		mediaFail(c, arkmedia.ErrInvalid)
		return
	}
	now := time.Now().Unix()
	switch in.Action {
	case "delete":
		err = model.RetireMedia(a, now, true)
	case "save":
		ctx, cancel := context.WithTimeout(c.Request.Context(), 12*time.Second)
		defer cancel()
		err = model.PromoteMedia(uid, a.ID, in.GrantID, now, func(dest model.MediaAsset) error { return arkmedia.CopyPaid(ctx, dest) })
	case "rename":
		if !validMediaName(in.Name) || strings.TrimSpace(in.Name) == "" || a.Expires <= now {
			err = arkmedia.ErrInvalid
		} else {
			err = model.DB.Model(&a).Update("name", in.Name).Error
		}
	case "preview", "download":
		var link string
		link, err = arkmedia.DeliveryURL(a, in.Action)
		if err == nil {
			c.JSON(200, gin.H{"url": link})
			return
		}
	default:
		err = arkmedia.ErrInvalid
	}
	if err != nil {
		mediaFail(c, err)
		return
	}
	c.JSON(200, gin.H{"success": true})
}
func PurchaseMedia(c *gin.Context) {
	var in struct {
		Blocks   int    `json:"blocks"`
		Months   int    `json:"months"`
		GrantID  int64  `json:"grant_id"`
		Revision int64  `json:"revision"`
		Key      string `json:"request_id"`
	}
	if !mediaJSON(c, &in) {
		mediaFail(c, arkmedia.ErrInvalid)
		return
	}
	o, err := model.BuyMedia(c.GetInt("id"), in.Blocks, in.Months, in.GrantID, in.Key, time.Now(), in.Revision)
	if err != nil {
		mediaFail(c, err)
		return
	}
	c.JSON(200, o)
}
func MediaList(c *gin.Context) { listMedia(c, c.GetInt("id"), mediaToken(c), false) }
func AdminMediaList(c *gin.Context) {
	uid, err := strconv.Atoi(c.DefaultQuery("user_id", "0"))
	if err != nil || uid < 0 {
		mediaFail(c, arkmedia.ErrInvalid)
		return
	}
	listMedia(c, uid, 0, true)
}
func listMedia(c *gin.Context, uid, token int, admin bool) {
	now := time.Now()
	page, _ := strconv.Atoi(c.Query("page"))
	page = max(1, min(page, 1000000))
	result := gin.H{"page": page, "temporary_limit": model.MediaGB, "block_bytes": model.MediaBlock, "today": model.MediaDate(now), "now": now.Unix()}
	if token == 0 {
		rates, err := model.MediaPrices(model.DB)
		if err != nil {
			mediaFail(c, err)
			return
		}
		result["rates"] = rates
	}
	base := model.DB.Model(&model.MediaAsset{}).Where("state <> ?", "deleting")
	if !admin || uid > 0 {
		base = model.MediaScope(base, uid, token)
	}
	base = base.Session(&gorm.Session{})
	var sums []struct {
		GrantID int64 `json:"grant_id"`
		Used    int64 `json:"used"`
		Count   int64 `json:"count"`
	}
	if !admin || uid > 0 {
		if err := base.Where("expires > ?", now.Unix()).Select("grant_id, SUM(size) as used, count(*) as count").Group("grant_id").Scan(&sums).Error; err != nil {
			mediaFail(c, err)
			return
		}
		result["usage"] = sums
		if token == 0 {
			var grants []model.MediaGrant
			var days []model.MediaDay
			var orders []model.MediaOrder
			if model.DB.Where("user_id = ? AND expires > ?", uid, now.Unix()-model.MediaGrace).Order("expires").Find(&grants).Error != nil || model.DB.Where("user_id = ?", uid).Order("day desc").Limit(90).Find(&days).Error != nil || model.DB.Where("user_id = ?", uid).Order("id desc").Limit(90).Find(&orders).Error != nil {
				mediaFail(c, arkmedia.ErrUnavailable)
				return
			}
			result["grants"] = grants
			bills := make([]mediaDaySummary, 0, len(days))
			for _, d := range days {
				bills = append(bills, mediaDaySummary{MediaDay: d, Amount: d.Amount().String(), Legacy: d.LegacyBytes()})
			}
			result["days"] = bills
			result["orders"] = orders
		}
	} else {
		var totals []struct {
			Paid  bool  `json:"paid"`
			Used  int64 `json:"used"`
			Count int64 `json:"count"`
		}
		if err := base.Select("(grant_id > 0) as paid, SUM(size) as used, count(*) as count").Group("(grant_id > 0)").Scan(&totals).Error; err != nil {
			mediaFail(c, err)
			return
		}
		result["totals"] = totals
	}
	if !admin && token == 0 {
		names := mediaModelNames(c)
		result["models"] = names // older console bundles
		providers := make([]string, 0, 2)
		for _, p := range []string{"oss", "tos"} {
			if permitsMediaUpload(names, "", p) {
				providers = append(providers, p)
			}
		}
		result["providers"] = providers
	}
	switch c.Query("storage") {
	case "temporary":
		base = base.Where("grant_id = 0")
	case "paid":
		base = base.Where("grant_id > 0")
	}
	if kind := c.Query("type"); kind != "" {
		base = base.Where("kind = ?", kind)
	}
	if q := strings.TrimSpace(c.Query("q")); q != "" && len(q) <= 180 {
		base = base.Where("(name LIKE ? OR id = ?)", "%"+q+"%", q)
	}
	var rows []model.MediaAsset
	var total int64
	if base.Count(&total).Error != nil || base.Order("created DESC, id DESC").Offset((page-1)*20).Limit(20).Find(&rows).Error != nil {
		mediaFail(c, arkmedia.ErrUnavailable)
		return
	}
	result["items"] = rows
	result["total"] = total
	c.JSON(200, result)
}

// Reject multipart ranges. Only bytes accepted by the response writer count.
func mediaRange(h string, size int64) (int64, int64, bool) {
	if size <= 0 || strings.ContainsAny(h, "+, \t") {
		return 0, 0, false
	}
	if h == "" {
		return 0, size, true
	}
	if !strings.HasPrefix(h, "bytes=") {
		return 0, 0, false
	}
	start, end, ok := strings.Cut(h[6:], "-")
	if !ok {
		return 0, 0, false
	}
	if start == "" {
		n, e := strconv.ParseInt(end, 10, 64)
		if e != nil || n <= 0 {
			return 0, 0, false
		}
		return max(0, size-n), min(size, n), true
	}
	low, e := strconv.ParseInt(start, 10, 64)
	if e != nil || low < 0 || low >= size {
		return 0, 0, false
	}
	high := size - 1
	if end != "" {
		high, e = strconv.ParseInt(end, 10, 64)
		if e != nil || high < low {
			return 0, 0, false
		}
	}
	return low, min(size-1, high) - low + 1, true
}
func DeliverMedia(c *gin.Context) {
	deliverMedia(c, arkmedia.ReadObject)
}
func deliverMedia(c *gin.Context, open func(context.Context, model.MediaAsset, int64, int64) (io.ReadCloser, error)) {
	c.Header("Cache-Control", "private, no-store")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Referrer-Policy", "no-referrer")
	c.Header("X-Accel-Buffering", "no")
	c.Header("Content-Security-Policy", taskMediaResponseCSP)
	if c.Writer.Header().Get("Access-Control-Allow-Origin") == "" {
		c.Header("Access-Control-Allow-Origin", "*")
	}
	now := time.Now()
	id, kind := c.Param("id"), c.Query("purpose")
	if !arkmedia.ValidDelivery(id, kind, c.Query("until"), c.Query("sig"), now.Unix()) {
		c.Status(403)
		return
	}
	var a model.MediaAsset
	if model.DB.Where("id = ? AND expires > ? AND state = ?", id, now.Unix(), "ready").First(&a).Error != nil {
		c.Status(404)
		return
	}
	header := c.GetHeader("Range")
	off, n, ok := mediaRange(header, a.Size)
	if !ok {
		c.Header("Content-Range", "bytes */"+strconv.FormatInt(a.Size, 10))
		c.Status(416)
		return
	}
	status := 200
	num := func(v int64) string { return strconv.FormatInt(v, 10) }
	if header != "" {
		status = 206
		c.Header("Content-Range", "bytes "+num(off)+"-"+num(off+n-1)+"/"+num(a.Size))
	}
	c.Header("Accept-Ranges", "bytes")
	if kind == "download" {
		c.Header("Content-Disposition", "attachment; filename="+a.ID)
	}
	if c.Request.Method == "HEAD" {
		c.Header("Content-Length", num(n))
		c.Header("Content-Type", a.MIME)
		c.Status(status)
		return
	}
	key := uuid.NewString()
	if err := model.BeginMediaRead(a.UserID, key, n, now); err != nil {
		mediaFail(c, err)
		return
	}
	var sent int64
	var cloudID string
	defer func() {
		for range 3 {
			if model.CompleteMediaRead(key, kind, sent, a, cloudID) == nil {
				return
			}
		}
		common.SysError(common.LogText("media delivery accounting failed for %s, %d bytes", key, sent))
	}()
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Minute)
	defer cancel()
	file, err := open(ctx, a, off, n)
	if err != nil {
		mediaFail(c, err)
		return
	}
	defer file.Close()
	if obj, ok := file.(*arkmedia.ObjectRead); ok {
		cloudID = obj.RequestID
	}
	c.Header("Content-Length", num(n))
	c.Header("Content-Type", a.MIME)
	c.Status(status)
	sent, _ = io.CopyN(c.Writer, file, n)
}
