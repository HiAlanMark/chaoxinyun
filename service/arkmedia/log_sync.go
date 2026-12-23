package arkmedia

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss"
	"github.com/volcengine/ve-tos-golang-sdk/v2/tos"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Discover the configured transfer target. Never create buckets, grant IAM
// permissions or change logging in the scheduled reader.
type logSource struct {
	store          *Library
	target, prefix string
}

func discoverLogs(ctx context.Context, provider string) (logSource, string) {
	s := logSource{store: storeFor(model.MediaAsset{Provider: provider})}
	if s.store == nil {
		return s, "unavailable"
	}
	if provider == "oss" {
		r, err := s.store.ali.client.GetBucketLogging(ctx, &oss.GetBucketLoggingRequest{Bucket: oss.Ptr(ossBucket)})
		if err != nil {
			return s, "error"
		}
		if r.BucketLoggingStatus == nil || r.BucketLoggingStatus.LoggingEnabled == nil {
			return s, "disabled"
		}
		cfg := r.BucketLoggingStatus.LoggingEnabled
		s.target = oss.ToString(cfg.TargetBucket)
		s.prefix = oss.ToString(cfg.TargetPrefix) + ossBucket
	} else {
		// The installed Go SDK supports listing and reading logs but has no
		// GetBucketLogging method. Use its request signer for the fixed TOS API.
		q := &tos.Request{Scheme: "https", Host: bucket + ".tos-cn-beijing.volces.com", Method: "GET", Path: "/", Query: url.Values{"logging": {""}}, Header: http.Header{}}
		req, err := http.NewRequestWithContext(ctx, q.Method, q.URL(), nil)
		if err != nil {
			return s, "error"
		}
		cred := tos.NewStaticCredentials(os.Getenv("CXY_TOS_ACCESS_KEY_ID"), os.Getenv("CXY_TOS_SECRET_ACCESS_KEY"))
		req.Header = tos.NewSignV4(cred, "cn-beijing").SignHeader(q)
		client := http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		resp, err := client.Do(req)
		if err != nil {
			return s, "error"
		}
		defer resp.Body.Close()
		var cfg struct {
			Code           string
			LoggingEnabled *struct{ TargetBucket, TargetPrefix string }
		}
		if common.DecodeJson(io.LimitReader(resp.Body, 16384), &cfg) != nil {
			return s, "error"
		}
		if resp.StatusCode == 404 && cfg.Code == "NoSuchBucketLoggingConfiguration" {
			return s, "disabled"
		}
		if resp.StatusCode != 200 {
			return s, "error"
		}
		if cfg.LoggingEnabled == nil {
			return s, "disabled"
		}
		s.target = cfg.LoggingEnabled.TargetBucket
		s.prefix = strings.TrimRight(cfg.LoggingEnabled.TargetPrefix, "/")
		if s.prefix != "" {
			s.prefix += "/"
		}
		s.prefix += bucket + "/"
	}
	if s.target == "" {
		return s, "disabled"
	}
	if s.target == ossBucket || s.target == bucket {
		return s, "error"
	}
	return s, "active"
}

type logObject struct {
	key, digest string
	size        int64
}

func (s logSource) list(ctx context.Context, token string) ([]logObject, string, error) {
	var objects []logObject
	add := func(key, etag string, n int64) {
		if n > 0 && strings.HasPrefix(key, s.prefix) {
			sum := sha256.Sum256([]byte(s.target + "\x00" + key + "\x00" + etag))
			objects = append(objects, logObject{key, fmt.Sprintf("%x", sum), n})
		}
	}
	if s.store.ali != nil {
		input := &oss.ListObjectsV2Request{Bucket: &s.target, Prefix: &s.prefix, MaxKeys: 500}
		if token != "" {
			input.ContinuationToken = &token
		}
		r, err := s.store.ali.client.ListObjectsV2(ctx, input)
		if err != nil {
			return nil, "", err
		}
		for _, f := range r.Contents {
			add(oss.ToString(f.Key), oss.ToString(f.ETag), f.Size)
		}
		if r.IsTruncated {
			return objects, oss.ToString(r.NextContinuationToken), nil
		}
	} else {
		r, err := s.store.client.ListObjectsType2(ctx, &tos.ListObjectsType2Input{Bucket: s.target, Prefix: s.prefix, MaxKeys: 500, ListOnlyOnce: true, ContinuationToken: token})
		if err != nil {
			return nil, "", err
		}
		for _, f := range r.Contents {
			add(f.Key, f.ETag, f.Size)
		}
		if r.IsTruncated {
			return objects, r.NextContinuationToken, nil
		}
	}
	return objects, "", nil
}
func (s logSource) open(ctx context.Context, key string) (io.ReadCloser, error) {
	if s.store.ali != nil {
		r, e := s.store.ali.client.GetObject(ctx, &oss.GetObjectRequest{Bucket: &s.target, Key: &key})
		if e != nil {
			return nil, e
		}
		return r.Body, nil
	}
	r, e := s.store.client.GetObjectV2(ctx, &tos.GetObjectV2Input{Bucket: s.target, Key: key})
	if e != nil {
		return nil, e
	}
	return r.Content, nil
}

type logReader interface {
	list(context.Context, string) ([]logObject, string, error)
	open(context.Context, string) (io.ReadCloser, error)
}

func importLogs(ctx context.Context, db *gorm.DB, source logReader, provider string) string {
	state := "active"
	count := 0
	token := ""
	// Re-list the retained window for late arrivals, skip completed objects in
	// one index lookup per page and limit new downloads per run.
	for {
		files, next, err := source.list(ctx, token)
		if err != nil {
			return "error"
		}
		ids := make([]string, 0, len(files))
		for _, obj := range files {
			ids = append(ids, obj.digest)
		}
		var done []string
		if len(ids) > 0 && db.Model(&model.MediaLogFile{}).Where("digest IN ?", ids).Pluck("digest", &done).Error != nil {
			return "error"
		}
		seen := make(map[string]bool, len(done))
		for _, id := range done {
			seen[id] = true
		}
		for _, obj := range files {
			if seen[obj.digest] {
				continue
			}
			if obj.size > maxLogBytes {
				state = "error"
				continue
			}
			if count >= 120 {
				if state == "error" {
					return state
				}
				return "catching_up"
			}
			src, e := source.open(ctx, obj.key)
			if e != nil {
				state = "error"
				continue
			}
			count++
			reader := &io.LimitedReader{R: src, N: obj.size}
			bad, e := scanAccessLog(reader, provider, func(rows []model.MediaCloudRead) error { return model.SaveMediaLogRows(db, rows) })
			closeErr := src.Close()
			if e != nil || closeErr != nil || reader.N != 0 {
				state = "error"
				continue
			}
			checkpoint := model.MediaLogFile{Digest: obj.digest, Provider: provider, Imported: time.Now().Unix(), Rejected: bad}
			if db.Clauses(clause.OnConflict{DoNothing: true}).Create(&checkpoint).Error != nil {
				return "error"
			}
			seen[obj.digest] = true
		}
		if next == "" {
			return state
		}
		if next == token || ctx.Err() != nil {
			return "error"
		}
		token = next
	}
}
func syncLogs(provider string) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	source, state := discoverLogs(ctx, provider)
	if state == "active" {
		state = importLogs(ctx, model.DB.WithContext(ctx), source, provider)
	}
	status := model.MediaLogSync{Provider: provider, Checked: time.Now().Unix(), State: state}
	fields := []string{"checked", "state"}
	if state == "active" {
		status.LastOK = status.Checked
		fields = append(fields, "last_ok")
	}
	err := model.DB.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "provider"}}, DoUpdates: clause.AssignmentColumns(fields)}).Create(&status).Error
	if err != nil || state == "error" {
		common.SysError(common.LogText("media access log sync failed for %s", provider))
	}
}
func RunLogSync() {
	for {
		for _, provider := range []string{"oss", "tos"} {
			syncLogs(provider)
		}
		time.Sleep(15 * time.Minute)
	}
}
