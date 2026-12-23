package arkmedia

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss"
	"github.com/tcolgate/mp3"
	"github.com/volcengine/ve-tos-golang-sdk/v2/tos"
	_ "golang.org/x/image/webp"
)

var mediaFormats = map[string]struct {
	kind, ext string
	limit     int64
}{
	"image/jpeg":      {"image", "jpg", 30_000_000},
	"image/png":       {"image", "png", 30_000_000},
	"image/webp":      {"image", "webp", 30_000_000},
	"audio/mpeg":      {"audio", "mp3", 15_000_000},
	"audio/wav":       {"audio", "wav", 15_000_000},
	"video/mp4":       {"video", "mp4", MaxBytes},
	"video/quicktime": {"video", "mov", MaxBytes},
	"video/webm":      {"video", "webm", MaxBytes},
}

func storeFor(a model.MediaAsset) *Library {
	if a.Provider == "oss" {
		return aliyun()
	}
	return Default()
}
func objectKey(a model.MediaAsset) string {
	dir := prefix
	if a.Provider == "oss" {
		dir = ossPrefix
	}
	if a.GrantID != 0 {
		dir = "chaoxinyun/library-paid-v1/"
	}
	return fmt.Sprintf("%s%d/%d/%s", dir, a.UserID, a.TokenID, a.ID)
}
func NewAsset(a *model.MediaAsset, modelName string) (Upload, error) {
	f, ok := mediaFormats[a.MIME]
	if !ok || a.Size <= 0 || a.Size > f.limit || a.UserID <= 0 || a.TokenID < 0 || (a.Kind != "" && a.Kind != f.kind) {
		return Upload{}, ErrInvalid
	}
	if (modelName == "" || IsSeedance(modelName)) && a.MIME == "video/webm" {
		return Upload{}, ErrInvalid
	}
	a.Kind = f.kind
	a.Provider = "oss"
	tag := map[string]string{"video": "vid_", "audio": "aud_", "image": "img_"}[f.kind]
	if modelName == "" || IsSeedance(modelName) {
		a.Provider = "tos"
	} else {
		tag += "oss_"
	}
	l := storeFor(*a)
	if l == nil {
		return Upload{}, ErrUnavailable
	}
	var nonce [16]byte
	rand.Read(nonce[:])
	now := time.Now()
	a.Created = now.Unix()
	a.ID = fmt.Sprintf("%s%d_%x.%s", tag, a.Created, nonce, f.ext)
	if a.Name == "" {
		a.Name = a.ID
	}
	// Sign first. No URL leaves the service until the shared reservation commits.
	ticket, err := signAsset(l, *a, now)
	if err != nil {
		return Upload{}, err
	}
	if err := model.ReserveMedia(a); err != nil {
		return Upload{}, err
	}
	ticket.Expires = a.Expires
	return ticket, nil
}
func signAsset(l *Library, a model.MediaAsset, now time.Time) (Upload, error) {
	key := objectKey(a)
	if l.ali != nil {
		return l.ali.upload(key, a.ID, a.MIME, a.Size, now, a.Expires)
	}
	headers := map[string]string{"Content-Type": a.MIME, "Content-Length": strconv.FormatInt(a.Size, 10), "X-Tos-Forbid-Overwrite": "true"}
	res, err := l.client.PreSignedURL(&tos.PreSignedURLInput{Bucket: bucket, Key: key, HTTPMethod: "PUT", Header: headers, IsSignedAllHeaders: true, Expires: 600})
	if err != nil {
		return Upload{}, ErrUnavailable
	}
	delete(headers, "Content-Length")
	return Upload{ID: a.ID, URL: res.SignedUrl, Headers: headers, UploadExpires: a.Created + 600, Expires: a.Expires}, nil
}

// ObjectRead exposes only the provider request ID for reconciliation. Never persist signed URLs.
type ObjectRead struct {
	io.ReadCloser
	RequestID string
}

func ReadObject(ctx context.Context, a model.MediaAsset, offset, length int64) (io.ReadCloser, error) {
	return readMediaObject(ctx, storeFor(a), a, offset, length)
}
func readMediaObject(ctx context.Context, l *Library, a model.MediaAsset, offset, length int64) (io.ReadCloser, error) {
	if l == nil {
		return nil, ErrUnavailable
	}
	if length <= 0 || offset < 0 || length > a.Size || offset > a.Size-length {
		return nil, ErrInvalid
	}
	span := fmt.Sprintf("bytes=%d-%d", offset, offset+length-1)
	key := objectKey(a)
	if l.ali != nil {
		r, err := l.ali.client.GetObject(ctx, &oss.GetObjectRequest{Bucket: oss.Ptr(ossBucket), Key: &key, Range: &span})
		if err != nil {
			return nil, ossError(err)
		}
		if r.ContentLength != length {
			r.Body.Close()
			return nil, ErrInvalid
		}
		return &ObjectRead{ReadCloser: r.Body, RequestID: r.Headers.Get(oss.HeaderOssRequestID)}, nil
	}
	r, err := l.client.GetObjectV2(ctx, &tos.GetObjectV2Input{Bucket: bucket, Key: key, Range: span})
	if err != nil {
		var e *tos.TosServerError
		if errors.As(err, &e) && e.StatusCode == 404 {
			return nil, ErrMissing
		}
		return nil, ErrUnavailable
	}
	if r.ContentLength != length {
		r.Content.Close()
		return nil, ErrInvalid
	}
	return &ObjectRead{ReadCloser: r.Content, RequestID: r.RequestID}, nil
}
func DeleteObject(ctx context.Context, a model.MediaAsset) error {
	l := storeFor(a)
	if l == nil {
		return ErrUnavailable
	}
	key := objectKey(a)
	if l.ali != nil {
		_, err := l.ali.client.DeleteObject(ctx, &oss.DeleteObjectRequest{Bucket: oss.Ptr(ossBucket), Key: &key})
		return err
	}
	_, err := l.client.DeleteObjectV2(ctx, &tos.DeleteObjectV2Input{Bucket: bucket, Key: key})
	return err
}
func CopyPaid(ctx context.Context, a model.MediaAsset) error {
	l := storeFor(a)
	if l == nil {
		return ErrUnavailable
	}
	dest := objectKey(a)
	a.GrantID = 0
	src := objectKey(a)
	if l.ali != nil {
		_, err := l.ali.client.CopyObject(ctx, &oss.CopyObjectRequest{Bucket: oss.Ptr(ossBucket), Key: &dest, SourceKey: &src, SourceBucket: oss.Ptr(ossBucket)})
		return err
	}
	_, err := l.client.CopyObject(ctx, &tos.CopyObjectInput{Bucket: bucket, Key: dest, SrcBucket: bucket, SrcKey: src})
	return err
}
func audioLength(r io.Reader, mime string, size int64) (float64, error) {
	if mime == "audio/mpeg" {
		d := mp3.NewDecoder(io.LimitReader(r, size))
		var total time.Duration
		var frame mp3.Frame
		skip := 0
		for {
			err := d.Decode(&frame, &skip)
			if err == io.EOF {
				break
			}
			if err != nil || frame.Duration() <= 0 {
				return 0, ErrInvalid
			}
			total += frame.Duration()
			if total > time.Hour {
				return 0, ErrInvalid
			}
		}
		if total <= 0 {
			return 0, ErrInvalid
		}
		return total.Seconds(), nil
	}
	var h [12]byte
	if _, err := io.ReadFull(r, h[:]); err != nil || string(h[:4]) != "RIFF" || string(h[8:]) != "WAVE" {
		return 0, ErrInvalid
	}
	le := binary.LittleEndian
	rate := int64(0)
	remain := size - 12
	for range 256 {
		if _, err := io.ReadFull(r, h[:8]); err != nil {
			return 0, ErrInvalid
		}
		remain -= 8
		n := int64(le.Uint32(h[4:]))
		if n > remain {
			return 0, ErrInvalid
		}
		remain -= n + n%2
		switch string(h[:4]) {
		case "fmt ":
			var b [16]byte
			if n < 16 {
				return 0, ErrInvalid
			}
			if _, err := io.ReadFull(r, b[:]); err != nil {
				return 0, ErrInvalid
			}
			rate = int64(le.Uint32(b[8:]))
			if le.Uint16(b[:]) != 1 || rate <= 0 || rate != int64(le.Uint32(b[4:]))*int64(le.Uint16(b[12:])) {
				return 0, ErrInvalid
			}
			n -= 16
		case "data":
			if rate <= 0 || n <= 0 || n > 3600*rate {
				return 0, ErrInvalid
			}
			return float64(n) / float64(rate), nil
		}
		if _, err := io.CopyN(io.Discard, r, n+n%2); err != nil {
			return 0, ErrInvalid
		}
	}
	return 0, ErrInvalid
}

// Both providers must confirm the byte count and MIME type before making a
// user-declared object available or recording its upload.
func verifyHeader(ctx context.Context, l *Library, a model.MediaAsset) error {
	key := objectKey(a)
	if l.ali != nil {
		head, err := l.ali.client.HeadObject(ctx, &oss.HeadObjectRequest{Bucket: oss.Ptr(ossBucket), Key: &key})
		if err != nil {
			return ossError(err)
		}
		if head.ContentLength != a.Size || oss.ToString(head.ContentType) != a.MIME {
			return ErrInvalid
		}
		return nil
	}
	head, err := l.client.HeadObjectV2(ctx, &tos.HeadObjectV2Input{Bucket: bucket, Key: key})
	if err != nil {
		var se *tos.TosServerError
		if errors.As(err, &se) && se.StatusCode == 404 {
			return ErrMissing
		}
		return ErrUnavailable
	}
	if head.ContentLength != a.Size || head.ContentType != a.MIME {
		return ErrInvalid
	}
	return nil
}
func InspectAsset(ctx context.Context, a *model.MediaAsset) error {
	if a.Expires <= time.Now().Unix() {
		return ErrInvalid
	}
	if a.State == "ready" {
		return nil
	}
	if a.State != "pending" {
		return ErrInvalid
	}
	l := storeFor(*a)
	if l == nil {
		return ErrUnavailable
	}
	key := objectKey(*a)
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err := verifyHeader(ctx, l, *a); err != nil {
		return err
	}
	if a.Kind == "video" {
		var v Video
		var err error
		if l.ali != nil {
			v, err = l.ali.inspect(ctx, key)
		} else {
			r, e := l.check.GetObjectV2(ctx, &tos.GetObjectV2Input{Bucket: bucket, Key: key, Process: "video/info"})
			if e != nil {
				var se *tos.TosServerError
				if errors.As(e, &se) && se.StatusCode == 404 {
					return ErrMissing
				}
				return ErrUnavailable
			}
			defer r.Content.Close()
			v, err = parseInfo(r.Content)
		}
		if err != nil {
			return err
		}
		a.Width, a.Height, a.Seconds = v.Width, v.Height, v.Seconds
	} else {
		n := a.Size
		if a.Kind == "image" {
			n = min(n, 1<<20)
		}
		checker := &Library{client: l.check}
		if l.ali != nil {
			checker.ali = &ossStore{client: l.ali.check}
		}
		r, err := readMediaObject(ctx, checker, *a, 0, n)
		if err != nil {
			return err
		}
		defer r.Close()
		if a.Kind == "image" {
			cfg, format, e := image.DecodeConfig(io.LimitReader(r, n))
			if e != nil || a.MIME != "image/"+format || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > 16384 || cfg.Height > 16384 {
				return ErrInvalid
			}
			a.Width, a.Height = cfg.Width, cfg.Height
		} else {
			a.Seconds, err = audioLength(r, a.MIME, n)
			if err != nil {
				return err
			}
		}
	}
	return model.FinishMedia(a, time.Now())
}

// Only a short-lived purpose-bound URL leaves the gateway. Never use Host
// from an incoming request to construct a vendor callback.
func deliveryMAC(id, kind, deadline string) []byte {
	h := hmac.New(sha256.New, []byte(common.CryptoSecret))
	fmt.Fprintf(h, "cxy-media/v1/%s/%s/%s", id, kind, deadline)
	return h.Sum(nil)
}
func DeliveryURL(a model.MediaAsset, kind string) (string, error) {
	base := strings.TrimRight(system_setting.ServerAddress, "/")
	ttl := int64(600)
	now := time.Now().Unix()
	if kind == "model" {
		ttl = 3600
		u, err := url.Parse(base)
		if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || a.Expires-now < 600 {
			return "", ErrInvalid
		}
	} else {
		base = ""
	}
	if a.State != "ready" || a.Expires <= now {
		return "", ErrInvalid
	}
	deadline := strconv.FormatInt(min(a.Expires, now+ttl), 10)
	return fmt.Sprintf("%s/api/media/read/%s?purpose=%s&until=%s&sig=%x", base, a.ID, kind, deadline, deliveryMAC(a.ID, kind, deadline)), nil
}
func ValidDelivery(id, kind, until, sig string, now int64) bool {
	exp, err := strconv.ParseInt(until, 10, 64)
	if err != nil || exp <= now || exp > now+3600 || len(sig) != 64 || len(id) > 100 || (kind != "model" && kind != "download" && kind != "preview") {
		return false
	}
	mac, err := hex.DecodeString(sig)
	return err == nil && hmac.Equal(mac, deliveryMAC(id, kind, until))
}
