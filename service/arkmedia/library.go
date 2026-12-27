// Package arkmedia manages private, short-lived video inputs. Clients upload
// directly to storage and cannot specify the bucket or object path.
package arkmedia

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/volcengine/ve-tos-golang-sdk/v2/tos"
)

const (
	bucket       = "aigc-ark"
	endpoint     = "https://tos-cn-beijing.volces.com"
	prefix       = "chaoxinyun/ark-ref-v1/"
	MaxBytes     = 50 << 20
	uploadTTL    = 10 * time.Minute
	referenceTTL = 24 * time.Hour
	readTTL      = time.Hour
)

var (
	ErrInvalid     = errors.New("invalid or expired video reference")
	ErrUnavailable = errors.New("video library is temporarily unavailable")
	ErrMissing     = errors.New("video upload not found")
	idPattern      = regexp.MustCompile(`^vid_(?:oss_)?([0-9]{10})_[0-9a-f]{32}\.(mp4|mov|webm)$`)
	extensions     = map[string]string{"video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm"}
)

type Library struct {
	client *tos.ClientV2
	check  *tos.ClientV2
	ali    *ossStore
}

// Existing vid_<epoch> IDs always belong to TOS. Storage is fixed by the
// model for uploads and selected independently from the ID for inspection.
// Note: doubao-seedance-2.0-lite / seedance-2.0-lite run exclusively on Alibaba
// Cloud Yike (passage #3, Wonder-Standard), which requires OSS (vid_oss_/img_oss_/aud_oss_).
func IsSeedance(name string) bool {
	name = strings.ToLower(strings.TrimSpace(name))
	if name == "doubao-seedance-2.0-lite" || name == "seedance-2.0-lite" {
		return false
	}
	return strings.HasPrefix(name, "doubao-seedance-") || strings.HasPrefix(name, "tcs-seedance-") || strings.HasPrefix(name, "seedance-")
}

func ProviderForModel(name string) string {
	if name == "" || IsSeedance(name) {
		return "tos"
	}
	return "oss"
}

func ForModel(name string) *Library {
	if ProviderForModel(name) == "tos" {
		return Default()
	}
	return aliyun()
}

func ForID(id string) *Library {
	if strings.HasPrefix(id, "vid_oss_") {
		return aliyun()
	}
	return Default()
}

var Default = sync.OnceValue(func() *Library {
	id, secret := os.Getenv("CXY_TOS_ACCESS_KEY_ID"), os.Getenv("CXY_TOS_SECRET_ACCESS_KEY")
	if id == "" || secret == "" {
		return nil
	}
	client, err := tos.NewClientV2(endpoint, tos.WithRegion("cn-beijing"), tos.WithCredentials(tos.NewStaticCredentials(id, secret)))
	if err != nil {
		return nil
	}
	check, err := tos.NewClientV2(endpoint, tos.WithRegion("cn-beijing"), tos.WithCredentials(tos.NewStaticCredentials(id, secret)), tos.WithUserAgentSuffix(verificationAgent))
	if err != nil {
		return nil
	}
	return &Library{client: client, check: check}
})

type Upload struct {
	ID            string            `json:"id"`
	URL           string            `json:"upload_url"`
	Headers       map[string]string `json:"headers"`
	UploadExpires int64             `json:"upload_expires_at"`
	Expires       int64             `json:"expires_at"`
}

type Video struct {
	ID      string  `json:"id"`
	Seconds float64 `json:"duration"`
	Width   int     `json:"width"`
	Height  int     `json:"height"`
	Expires int64   `json:"expires_at"`
}

// Bind the object to the account and API key. Even a known ID cannot be
// used to sign a different key, an absolute path, or another tenant's input.
type Owner struct{ UserID, TokenID int }

func (o Owner) object(id string, now time.Time) (string, int64, error) {
	parts := idPattern.FindStringSubmatch(id)
	if o.UserID <= 0 || o.TokenID <= 0 || parts == nil {
		return "", 0, ErrInvalid
	}
	created, _ := strconv.ParseInt(parts[1], 10, 64)
	expires := created + int64(referenceTTL/time.Second)
	if now.Unix() < created || now.Unix() >= expires {
		return "", 0, ErrInvalid
	}
	dir := prefix
	if strings.HasPrefix(id, "vid_oss_") {
		dir = ossPrefix
	}
	return fmt.Sprintf("%s%d/%d/%s", dir, o.UserID, o.TokenID, id), expires, nil
}

func (l *Library) NewUpload(o Owner, mime string, size int64) (Upload, error) {
	ext := extensions[mime]
	if size <= 0 || size > MaxBytes || ext == "" {
		return Upload{}, ErrInvalid
	}
	if l == nil {
		return Upload{}, ErrUnavailable
	}
	now := time.Now()
	var nonce [16]byte
	rand.Read(nonce[:])
	tag := "vid_"
	if l.ali != nil {
		tag = "vid_oss_"
	}
	id := fmt.Sprintf("%s%d_%s.%s", tag, now.Unix(), hex.EncodeToString(nonce[:]), ext)
	key, expires, err := o.object(id, now)
	if err != nil {
		return Upload{}, err
	}
	if l.ali != nil {
		return l.ali.upload(key, id, mime, size, now, expires)
	}
	headers := map[string]string{"Content-Type": mime, "Content-Length": strconv.FormatInt(size, 10), "X-Tos-Forbid-Overwrite": "true"}
	res, err := l.client.PreSignedURL(&tos.PreSignedURLInput{Bucket: bucket, Key: key, HTTPMethod: "PUT", Header: headers, IsSignedAllHeaders: true, Expires: int64(uploadTTL / time.Second)})
	if err != nil {
		return Upload{}, ErrUnavailable
	}
	// A browser sets the signed Content-Length automatically for a File body.
	delete(headers, "Content-Length")
	return Upload{ID: id, URL: res.SignedUrl, Headers: headers, UploadExpires: now.Add(uploadTTL).Unix(), Expires: expires}, nil
}

func (l *Library) Inspect(ctx context.Context, o Owner, id string) (Video, error) {
	key, expires, err := o.object(id, time.Now())
	if err != nil {
		return Video{}, err
	}
	if l == nil {
		return Video{}, ErrUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if (l.ali != nil) != strings.HasPrefix(id, "vid_oss_") {
		return Video{}, ErrInvalid
	}
	if l.ali != nil {
		video, err := l.ali.inspect(ctx, key)
		if err != nil {
			return Video{}, err
		}
		video.ID, video.Expires = id, expires
		return video, nil
	}
	result, err := l.client.GetObjectV2(ctx, &tos.GetObjectV2Input{Bucket: bucket, Key: key, Process: "video/info"})
	if err != nil {
		var server *tos.TosServerError
		if errors.As(err, &server) {
			switch server.StatusCode {
			case 404:
				return Video{}, ErrMissing
			case 400, 415, 422:
				return Video{}, ErrInvalid
			}
		}
		return Video{}, ErrUnavailable
	}
	defer result.Content.Close()
	video, err := parseInfo(result.Content)
	if err != nil {
		return Video{}, err
	}
	video.ID = id
	video.Expires = expires
	return video, nil
}

func parseInfo(reader io.Reader) (Video, error) {
	var data struct {
		Format struct {
			Duration json.Number `json:"duration"`
		} `json:"format"`
		Streams []struct {
			Type        string      `json:"codec_type"`
			Width       int         `json:"width"`
			Height      int         `json:"height"`
			Duration    json.Number `json:"duration"`
			Disposition struct {
				Attached int `json:"attached_pic"`
			} `json:"disposition"`
		} `json:"streams"`
	}
	if common.DecodeJsonBody(io.LimitReader(reader, 256<<10), &data) != nil {
		return Video{}, ErrInvalid
	}
	// Prefer the video track over a padded audio/container duration. Some
	// containers (WebM) only report the latter. Reject audio and cover art.
	for _, s := range data.Streams {
		if s.Type != "video" || s.Disposition.Attached != 0 {
			continue
		}
		duration := s.Duration
		if duration == "" {
			duration = data.Format.Duration
		}
		seconds, err := duration.Float64()
		if err != nil || math.IsNaN(seconds) || math.IsInf(seconds, 0) || seconds < 2 || seconds > 30 || s.Width <= 0 || s.Height <= 0 || s.Width > 16384 || s.Height > 16384 {
			return Video{}, ErrInvalid
		}
		return Video{Seconds: seconds, Width: s.Width, Height: s.Height}, nil
	}
	return Video{}, ErrInvalid
}

// resolve is called just before the upstream request is built. Never include
// the presigned read URL in the customer's request, stored task or logs.
func (l *Library) resolve(ctx context.Context, o Owner, id string) (string, float64, error) {
	if o.TokenID <= 0 || o.UserID <= 0 {
		return "", 0, ErrInvalid
	}
	a, err := model.FindMedia(o.UserID, o.TokenID, id)
	if err != nil || (a.Provider == "oss") != (l.ali != nil) {
		return "", 0, ErrInvalid
	}
	if err := InspectAsset(ctx, &a); err != nil {
		return "", 0, err
	}
	link, err := DeliveryURL(a, "model")
	return link, a.Seconds, err
}

// ResolveReferences verifies a single task's references within a shared
// deadline. Repeated IDs count towards the limits but only need one read.
func (l *Library) ResolveReferences(ctx context.Context, owner Owner, ids []any) (map[string]any, error) {
	if l == nil {
		return nil, ErrUnavailable
	}
	if len(ids) > 50 {
		return nil, ErrInvalid
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	resolved := make(map[string]any, len(ids))
	for _, item := range ids {
		id, ok := item.(string)
		if !ok || len(id) > 100 {
			return nil, ErrInvalid
		}
		if _, exists := resolved[id]; exists {
			continue
		}
		link, seconds, err := l.resolve(ctx, owner, id)
		if err != nil {
			return nil, err
		}
		resolved[id] = map[string]any{"url": link, "seconds": seconds}
	}
	return resolved, nil
}
