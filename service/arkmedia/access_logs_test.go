package arkmedia

import (
	"bytes"
	"compress/gzip"
	"context"
	"io"
	"os"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

const ossLine = `192.0.2.1 - - [21/Dec/2026:18:01:01 +0000] "GET /img?x-test=redacted HTTP/1.1" 206 813 10 "-" "SDK with spaces" "oss" "abc123" "true" "-" "GetObject" "aliaigc" "chaoxinyun/oss-ref-v1/71/0/img_oss_1797326282_0123456789abcdeffedcba9876543210.jpg" 908 3 "-"`
const tosLine = `"2026-12-22T02:01:01.883+08:00","chaoxinyun%2Flibrary-paid-v1%2F71%2F1%2Fvid_1797326282_0123456789abcdeffedcba9876543210.mp4","aigc-ark","abc-124","812","","GetObject","192.0.2.3","cn-beijing","STANDARD","host","GET","200","https","","812","0","0","/","3","SDK, CXY-Media-Check/1",""`

func TestMediaAccessLogs(t *testing.T) {
	a, e := parseMediaAccess("oss", ossLine)
	require.NoError(t, e)
	require.EqualValues(t, 813, a.Bytes)
	require.Equal(t, "2026-12-22", a.Day)
	require.Equal(t, "abc123", a.RequestID)
	require.False(t, a.Verification)
	b, e := parseMediaAccess("tos", tosLine)
	require.NoError(t, e)
	require.EqualValues(t, 812, b.Bytes)
	require.Equal(t, a.UserID, b.UserID)
	require.Equal(t, a.Day, b.Day)
	require.True(t, b.Verification)
	for _, line := range []string{strings.Replace(ossLine, "GetObject", "HeadObject", 1), strings.Replace(ossLine, "aliaigc", "unrelated", 1), strings.Replace(ossLine, "206", "403", 1)} {
		row, e := parseMediaAccess("oss", line)
		require.NoError(t, e)
		require.Empty(t, row.RequestID)
	}
	_, e = parseMediaAccess("oss", strings.Replace(ossLine, "813", "-1", 1))
	require.Error(t, e)
	var buf bytes.Buffer
	zw := gzip.NewWriter(&buf)
	_, e = zw.Write([]byte(strings.Repeat(ossLine+"\n", 205) + "bad record\n"))
	require.NoError(t, e)
	require.NoError(t, zw.Close())
	payload := buf.Bytes()
	var count int
	save := func(rows []model.MediaCloudRead) error { count += len(rows); return nil }
	bad, e := scanAccessLog(bytes.NewReader(payload), "oss", save)
	require.NoError(t, e)
	require.EqualValues(t, 1, bad)
	require.Equal(t, 205, count)
	_, e = scanAccessLog(bytes.NewReader(payload[:len(payload)-3]), "oss", save)
	require.Error(t, e)
}

type auditFixture struct {
	calls int
	short bool
}

func (a *auditFixture) list(ctx context.Context, token string) ([]logObject, string, error) {
	if token == "" {
		return []logObject{{"part-one", "part-one", int64(len(ossLine))}}, "next", nil
	}
	return []logObject{{"part-two", "part-two", int64(len(ossLine))}}, "", nil
}
func (a *auditFixture) open(ctx context.Context, key string) (io.ReadCloser, error) {
	a.calls++
	data := ossLine
	if a.short && key == "part-one" {
		data = data[:30]
	}
	return io.NopCloser(strings.NewReader(data)), nil
}
func TestMediaLogResumption(t *testing.T) {
	dsn := os.Getenv("TEST_POSTGRES_DSN")
	if dsn == "" {
		t.Skip("isolated PostgreSQL required")
	}
	db, e := gorm.Open(postgres.Open(dsn))
	require.NoError(t, e)
	pool, e := db.DB()
	require.NoError(t, e)
	defer pool.Close()
	tx := db.Begin()
	require.NoError(t, tx.Error)
	defer tx.Rollback()
	require.NoError(t, tx.AutoMigrate(&model.MediaLogFile{}, &model.MediaCloudRead{}))
	src := &auditFixture{short: true}
	require.Equal(t, "error", importLogs(t.Context(), tx, src, "oss"))
	require.Equal(t, 2, src.calls)
	src.short = false
	for range 2 {
		require.Equal(t, "active", importLogs(t.Context(), tx, src, "oss"))
	}
	require.Equal(t, 3, src.calls)
	var count int64
	require.NoError(t, tx.Model(&model.MediaLogFile{}).Where("digest IN ?", []string{"part-one", "part-two"}).Count(&count).Error)
	require.EqualValues(t, 2, count)
	require.NoError(t, tx.Model(&model.MediaCloudRead{}).Where("request_id=?", "abc123").Count(&count).Error)
	require.EqualValues(t, 1, count)
}
