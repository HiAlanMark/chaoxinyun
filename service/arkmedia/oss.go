package arkmedia

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss"
	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss/credentials"
)

const (
	ossBucket = "aliaigc"
	ossPrefix = "chaoxinyun/oss-ref-v1/"
)

type ossStore struct{ client, check, plain *oss.Client }

var aliyun = sync.OnceValue(func() *Library {
	id, secret, token := os.Getenv("CXY_OSS_ACCESS_KEY_ID"), os.Getenv("CXY_OSS_ACCESS_KEY_SECRET"), os.Getenv("CXY_OSS_SECURITY_TOKEN")
	// Reuse is an explicit deployment choice. Never combine two identities.
	if id == "" && secret == "" && token == "" && os.Getenv("CXY_OSS_USE_SMS_CREDENTIALS") == "true" {
		id, secret, token = os.Getenv("CXY_SMS_ACCESS_KEY_ID"), os.Getenv("CXY_SMS_ACCESS_KEY_SECRET"), os.Getenv("CXY_SMS_SECURITY_TOKEN")
	}
	if id == "" || secret == "" {
		return nil
	}
	return &Library{ali: newOSSStore(id, secret, token)}
})

func newOSSStore(id, secret, token string) *ossStore {
	baseCfg := oss.LoadDefaultConfig().WithRegion("cn-beijing").WithEndpoint("https://oss-cn-beijing.aliyuncs.com").
		WithCredentialsProvider(credentials.NewStaticCredentialsProvider(id, secret, token)).
		WithRetryMaxAttempts(2)
	uploadCfg := *baseCfg
	uploadCfg.WithAdditionalHeaders([]string{"content-length"})
	verify := uploadCfg
	verify.WithUserAgent(verificationAgent)
	return &ossStore{client: oss.NewClient(&uploadCfg), check: oss.NewClient(&verify), plain: oss.NewClient(baseCfg)}
}

func (s *ossStore) upload(key, id, mime string, size int64, now time.Time, expires int64) (Upload, error) {
	deadline := now.Add(uploadTTL)
	r, err := s.client.Presign(context.Background(), &oss.PutObjectRequest{Bucket: oss.Ptr(ossBucket), Key: &key, ContentLength: &size, ContentType: &mime, ForbidOverwrite: oss.Ptr("true")}, oss.PresignExpiration(deadline))
	if err != nil {
		return Upload{}, ErrUnavailable
	}
	delete(r.SignedHeaders, "Content-Length") // supplied automatically by the HTTP client
	return Upload{ID: id, URL: r.URL, Headers: r.SignedHeaders, UploadExpires: deadline.Unix(), Expires: expires}, nil
}

func (s *ossStore) readURL(ctx context.Context, key string, expires time.Time) (string, error) {
	now := time.Now()
	if !expires.After(now) {
		return "", ErrInvalid
	}
	if latest := now.Add(readTTL); expires.After(latest) {
		expires = latest
	}
	presigner := s.plain
	if presigner == nil {
		presigner = s.client
	}
	r, err := presigner.Presign(ctx, &oss.GetObjectRequest{Bucket: oss.Ptr(ossBucket), Key: &key}, oss.PresignExpiration(expires))
	if err != nil {
		return "", ErrUnavailable
	}
	return r.URL, nil
}

func ossError(err error) error {
	var se *oss.ServiceError
	if errors.As(err, &se) {
		if se.StatusCode == 404 && se.Code != "NoSuchBucket" {
			return ErrMissing
		}
		switch se.Code {
		case "NoSuchKey":
			return ErrMissing
		case "InvalidRange", "PreconditionFailed":
			return ErrInvalid
		}
	}
	return ErrUnavailable
}

// This bucket does not require a linked IMM project. Read bounded byte ranges
// for container metadata, skipping the media data even for a trailing moov.
func (s *ossStore) inspect(ctx context.Context, key string) (Video, error) {
	head, err := s.client.HeadObject(ctx, &oss.HeadObjectRequest{Bucket: oss.Ptr(ossBucket), Key: &key})
	if err != nil {
		return Video{}, ossError(err)
	}
	size := head.ContentLength
	if size < 16 || size > MaxBytes || oss.ToString(head.ETag) == "" || extensions[oss.ToString(head.ContentType)] == "" || !strings.HasSuffix(key, "."+extensions[oss.ToString(head.ContentType)]) {
		return Video{}, ErrInvalid
	}
	read := func(start, n int64) ([]byte, error) {
		if start < 0 || n <= 0 || n > maxMetadata || start > size-n {
			return nil, ErrInvalid
		}
		span := fmt.Sprintf("bytes=%d-%d", start, start+n-1)
		r, err := s.check.GetObject(ctx, &oss.GetObjectRequest{Bucket: oss.Ptr(ossBucket), Key: &key, Range: &span, IfMatch: head.ETag})
		if err != nil {
			return nil, ossError(err)
		}
		defer r.Body.Close()
		if r.ContentLength != n || (n != size && oss.ToString(r.ContentRange) != fmt.Sprintf("bytes %d-%d/%d", start, start+n-1, size)) {
			return nil, ErrInvalid
		}
		buf := make([]byte, n)
		if _, err := io.ReadFull(r.Body, buf); err != nil {
			return nil, ErrUnavailable
		}
		return buf, nil
	}
	return inspectContainer(size, strings.HasSuffix(key, ".webm"), read)
}
