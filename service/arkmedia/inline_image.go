package arkmedia

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"image"
	"strings"
	"sync"
	"time"

	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss"
	"github.com/volcengine/ve-tos-golang-sdk/v2/tos"
)

const (
	inlinePrefix              = "chaoxinyun/inline-ref-v1/"
	MaxInlineImageBytes       = 10 << 20
	MaxInlineImagesPerRequest = 16
	maxInlineDimension        = 8192
)

type ValidatedInlineImage struct {
	MIME   string
	Ext    string
	SHA256 string
	Data   []byte
}

func (img *ValidatedInlineImage) PlaceholderURL() string {
	return "https://inline-media.chaoxinyun.com/" + img.SHA256 + "." + img.Ext
}

// StagedInlineObject holds the presigned read URL and the provider-prefixed
// object reference ("oss:<key>" or "tos:<key>") for immediate cleanup once the
// consuming task finishes.
type StagedInlineObject struct {
	URL string
	Ref string
}

var (
	inlineStageHookMu  sync.RWMutex
	inlineStageHook    func(ctx context.Context, modelName string, img *ValidatedInlineImage) (string, error)
	inlineDeleteHookMu sync.RWMutex
	inlineDeleteHook   func(ctx context.Context, ref string) error
	inlineCleanupMu    sync.Mutex
	lastInlineCleanup  time.Time
)

// SetInlineImageStagerForTest overrides StageInlineImage in unit tests and
// returns a restore function.
func SetInlineImageStagerForTest(fn func(ctx context.Context, modelName string, img *ValidatedInlineImage) (string, error)) func() {
	inlineStageHookMu.Lock()
	prev := inlineStageHook
	inlineStageHook = fn
	inlineStageHookMu.Unlock()
	return func() {
		inlineStageHookMu.Lock()
		inlineStageHook = prev
		inlineStageHookMu.Unlock()
	}
}

// SetInlineImageDeleterForTest overrides DeleteStagedInlineObject in unit tests
// and returns a restore function.
func SetInlineImageDeleterForTest(fn func(ctx context.Context, ref string) error) func() {
	inlineDeleteHookMu.Lock()
	prev := inlineDeleteHook
	inlineDeleteHook = fn
	inlineDeleteHookMu.Unlock()
	return func() {
		inlineDeleteHookMu.Lock()
		inlineDeleteHook = prev
		inlineDeleteHookMu.Unlock()
	}
}

// ParseInlineImageDataURI validates a data:image/(png|jpeg|jpg|webp);base64,...
// string, bounding decoded size (<= 10 MiB) and image dimensions (<= 8192x8192)
// and verifying that the decoded bytes match the declared image format.
func ParseInlineImageDataURI(raw string) (*ValidatedInlineImage, error) {
	trimmed := strings.TrimSpace(raw)
	if len(trimmed) < len("data:image/png;base64,A") {
		return nil, fmt.Errorf("invalid inline image data URI")
	}
	header, payload, ok := strings.Cut(trimmed, ",")
	if !ok {
		return nil, fmt.Errorf("invalid inline image data URI")
	}
	lowerHeader := strings.ToLower(strings.TrimSpace(header))
	if !strings.HasPrefix(lowerHeader, "data:") {
		return nil, fmt.Errorf("invalid inline image data URI")
	}
	metaPart := strings.TrimPrefix(lowerHeader, "data:")
	mimePart, encPart, ok := strings.Cut(metaPart, ";")
	if !ok || strings.TrimSpace(encPart) != "base64" {
		return nil, fmt.Errorf("inline image must use data:image/<png|jpeg|webp>;base64,<data>")
	}
	mimeType := strings.TrimSpace(mimePart)
	if mimeType == "image/jpg" {
		mimeType = "image/jpeg"
	}
	var expectedFormat, ext string
	switch mimeType {
	case "image/png":
		expectedFormat, ext = "png", "png"
	case "image/jpeg":
		expectedFormat, ext = "jpeg", "jpg"
	case "image/webp":
		expectedFormat, ext = "webp", "webp"
	default:
		return nil, fmt.Errorf("unsupported inline image MIME type %q (allowed: image/png, image/jpeg, image/webp)", mimeType)
	}

	maxEncodedLen := ((MaxInlineImageBytes * 4) / 3) + 4096
	if len(payload) == 0 || len(payload) > maxEncodedLen {
		return nil, fmt.Errorf("inline image exceeds maximum size of 10 MiB")
	}
	cleanPayload := strings.Map(func(r rune) rune {
		switch r {
		case ' ', '\t', '\r', '\n':
			return -1
		default:
			return r
		}
	}, payload)
	if len(cleanPayload) == 0 {
		return nil, fmt.Errorf("inline image payload is empty")
	}

	decoded, err := base64.StdEncoding.DecodeString(cleanPayload)
	if err != nil {
		decoded, err = base64.RawStdEncoding.DecodeString(strings.TrimRight(cleanPayload, "="))
		if err != nil {
			return nil, fmt.Errorf("invalid base64 encoding in inline image")
		}
	}
	if len(decoded) == 0 || len(decoded) > MaxInlineImageBytes {
		return nil, fmt.Errorf("inline image exceeds maximum size of 10 MiB")
	}

	cfg, actualFormat, err := image.DecodeConfig(bytes.NewReader(decoded))
	if err != nil || actualFormat != expectedFormat {
		return nil, fmt.Errorf("inline image payload does not match declared %s format", mimeType)
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > maxInlineDimension || cfg.Height > maxInlineDimension {
		return nil, fmt.Errorf("inline image dimensions %dx%d are out of range", cfg.Width, cfg.Height)
	}

	sum := sha256.Sum256(decoded)
	return &ValidatedInlineImage{
		MIME:   mimeType,
		Ext:    ext,
		SHA256: hex.EncodeToString(sum[:]),
		Data:   decoded,
	}, nil
}

// StageInlineImage uploads an already-validated inline image to ephemeral
// object storage (Aliyun OSS or Volcengine TOS matching modelName) and returns
// a short-lived presigned HTTPS GET URL. Must only be called after quota
// pre-consumption succeeds.
func StageInlineImage(ctx context.Context, modelName string, img *ValidatedInlineImage) (string, error) {
	staged, err := StageInlineImageWithRef(ctx, modelName, img)
	if err != nil {
		return "", err
	}
	return staged.URL, nil
}

// StageInlineImageWithRef uploads an already-validated inline image to a
// per-request ephemeral object key and returns both the presigned HTTPS GET URL
// and the provider-qualified object reference ("oss:<key>" or "tos:<key>") so
// the staged object can be deleted immediately once the task finishes.
func StageInlineImageWithRef(ctx context.Context, modelName string, img *ValidatedInlineImage) (StagedInlineObject, error) {
	if img == nil || len(img.Data) == 0 {
		return StagedInlineObject{}, ErrInvalid
	}
	var nonce [8]byte
	_, _ = rand.Read(nonce[:])
	now := time.Now().UTC()
	key := fmt.Sprintf("%s%s/%x_%s.%s", inlinePrefix, now.Format("2006-01-02"), nonce, img.SHA256, img.Ext)

	inlineStageHookMu.RLock()
	hook := inlineStageHook
	inlineStageHookMu.RUnlock()
	if hook != nil {
		urlStr, err := hook(ctx, modelName, img)
		if err != nil {
			return StagedInlineObject{}, err
		}
		provider := ProviderForModel(modelName)
		if provider != "tos" {
			provider = "oss"
		}
		return StagedInlineObject{URL: urlStr, Ref: provider + ":" + key}, nil
	}

	lib := ForModel(modelName)
	if lib == nil {
		lib = aliyun()
	}
	if lib == nil {
		lib = Default()
	}
	if lib == nil {
		return StagedInlineObject{}, ErrUnavailable
	}

	stageCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	contentLength := int64(len(img.Data))

	if lib.ali != nil {
		_, err := lib.ali.plain.PutObject(stageCtx, &oss.PutObjectRequest{
			Bucket:        oss.Ptr(ossBucket),
			Key:           &key,
			Body:          bytes.NewReader(img.Data),
			ContentLength: &contentLength,
			ContentType:   &img.MIME,
		})
		if err != nil {
			return StagedInlineObject{}, ErrUnavailable
		}
		urlStr, err := lib.ali.readURL(stageCtx, key, now.Add(readTTL))
		if err != nil {
			return StagedInlineObject{}, err
		}
		return StagedInlineObject{URL: urlStr, Ref: "oss:" + key}, nil
	}

	_, err := lib.client.PutObjectV2(stageCtx, &tos.PutObjectV2Input{
		PutObjectBasicInput: tos.PutObjectBasicInput{
			Bucket:        bucket,
			Key:           key,
			ContentLength: contentLength,
			ContentType:   img.MIME,
		},
		Content: bytes.NewReader(img.Data),
	})
	if err != nil {
		return StagedInlineObject{}, ErrUnavailable
	}
	res, err := lib.client.PreSignedURL(&tos.PreSignedURLInput{
		Bucket:     bucket,
		Key:        key,
		HTTPMethod: "GET",
		Expires:    int64(readTTL / time.Second),
	})
	if err != nil {
		return StagedInlineObject{}, ErrUnavailable
	}
	return StagedInlineObject{URL: res.SignedUrl, Ref: "tos:" + key}, nil
}

// DeleteStagedInlineObject deletes a staged inline-ref-v1 object identified by
// "oss:<key>" or "tos:<key>". Any key outside inlinePrefix is rejected.
func DeleteStagedInlineObject(ctx context.Context, ref string) error {
	provider, key, ok := strings.Cut(strings.TrimSpace(ref), ":")
	if !ok || (provider != "oss" && provider != "tos") || !strings.HasPrefix(key, inlinePrefix) || strings.Contains(key, "..") {
		return ErrInvalid
	}
	inlineDeleteHookMu.RLock()
	hook := inlineDeleteHook
	inlineDeleteHookMu.RUnlock()
	if hook != nil {
		return hook(ctx, provider+":"+key)
	}

	cleanCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if provider == "oss" {
		aliLib := aliyun()
		if aliLib == nil || aliLib.ali == nil {
			return ErrUnavailable
		}
		_, err := aliLib.ali.plain.DeleteObject(cleanCtx, &oss.DeleteObjectRequest{
			Bucket: oss.Ptr(ossBucket),
			Key:    &key,
		})
		return err
	}
	tosLib := Default()
	if tosLib == nil || tosLib.client == nil {
		return ErrUnavailable
	}
	_, err := tosLib.client.DeleteObjectV2(cleanCtx, &tos.DeleteObjectV2Input{
		Bucket: bucket,
		Key:    key,
	})
	return err
}

// CleanupExpiredInlineImages deletes staged inline-ref-v1 objects from UTC
// dates older than 24 hours. Safe to call periodically from maintenance loops.
func CleanupExpiredInlineImages(ctx context.Context, now time.Time) {
	inlineCleanupMu.Lock()
	if !lastInlineCleanup.IsZero() && now.Sub(lastInlineCleanup) < time.Hour {
		inlineCleanupMu.Unlock()
		return
	}
	lastInlineCleanup = now
	inlineCleanupMu.Unlock()

	cutoffDay := now.UTC().Add(-24 * time.Hour).Format("2006-01-02")
	isExpiredKey := func(key string) bool {
		rest, ok := strings.CutPrefix(key, inlinePrefix)
		if !ok {
			return false
		}
		day, _, ok := strings.Cut(rest, "/")
		return ok && len(day) == 10 && day < cutoffDay
	}

	if aliLib := aliyun(); aliLib != nil && aliLib.ali != nil {
		cleanCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		listed, err := aliLib.ali.plain.ListObjectsV2(cleanCtx, &oss.ListObjectsV2Request{
			Bucket:  oss.Ptr(ossBucket),
			Prefix:  oss.Ptr(inlinePrefix),
			MaxKeys: 200,
		})
		if err == nil && listed != nil {
			for _, obj := range listed.Contents {
				k := oss.ToString(obj.Key)
				if isExpiredKey(k) {
					_, _ = aliLib.ali.plain.DeleteObject(cleanCtx, &oss.DeleteObjectRequest{
						Bucket: oss.Ptr(ossBucket),
						Key:    &k,
					})
				}
			}
		}
		cancel()
	}

	if tosLib := Default(); tosLib != nil && tosLib.client != nil {
		cleanCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		listed, err := tosLib.client.ListObjectsType2(cleanCtx, &tos.ListObjectsType2Input{
			Bucket:  bucket,
			Prefix:  inlinePrefix,
			MaxKeys: 200,
		})
		if err == nil && listed != nil {
			for _, obj := range listed.Contents {
				if isExpiredKey(obj.Key) {
					_, _ = tosLib.client.DeleteObjectV2(cleanCtx, &tos.DeleteObjectV2Input{
						Bucket: bucket,
						Key:    obj.Key,
					})
				}
			}
		}
		cancel()
	}
}
