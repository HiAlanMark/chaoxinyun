package arkmedia

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"math"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/require"
	"github.com/volcengine/ve-tos-golang-sdk/v2/tos"
)

func TestPrivateUploadScope(t *testing.T) {
	c, err := tos.NewClientV2(endpoint, tos.WithRegion("cn-beijing"), tos.WithCredentials(tos.NewStaticCredentials("test-id", "test-only-secret")))
	require.NoError(t, err)
	l := &Library{client: c}
	owner := Owner{7, 51}
	for _, bad := range []struct {
		mime string
		size int64
	}{{"video/mp4", 0}, {"video/mp4", -1}, {"video/mp4", MaxBytes + 1}, {"text/html", 1}, {"video/mp4\r\nX-test: 1", 1}} {
		_, err = l.NewUpload(owner, bad.mime, bad.size)
		require.ErrorIs(t, err, ErrInvalid)
	}
	u, err := l.NewUpload(owner, "video/mp4", MaxBytes)
	require.NoError(t, err)
	parsed, err := url.Parse(u.URL)
	require.NoError(t, err)
	require.Equal(t, "https", parsed.Scheme)
	require.Equal(t, bucket+".tos-cn-beijing.volces.com", parsed.Host)
	require.NotContains(t, u.URL, "test-only-secret")
	require.Equal(t, "content-length;content-type;host;x-tos-forbid-overwrite", parsed.Query().Get("X-Tos-SignedHeaders"))
	require.Equal(t, "600", parsed.Query().Get("X-Tos-Expires"))
	require.Equal(t, "true", u.Headers["X-Tos-Forbid-Overwrite"])
	now := time.Now()
	a, _, err := owner.object(u.ID, now)
	require.NoError(t, err)
	require.Equal(t, "/"+a, parsed.Path)
	for _, other := range []Owner{{8, 51}, {7, 52}} {
		k, _, err := other.object(u.ID, now)
		require.NoError(t, err)
		require.NotEqual(t, a, k)
	}
	for _, id := range []string{"", u.ID + "?versionId=foo", "../" + u.ID, strings.Replace(u.ID, ".mp4", "%2F", 1)} {
		_, _, err = owner.object(id, now)
		require.ErrorIs(t, err, ErrInvalid)
	}
	_, _, err = owner.object(u.ID, time.Unix(u.Expires, 0))
	require.ErrorIs(t, err, ErrInvalid)
	_, _, err = owner.object(u.ID, now.Add(-time.Minute))
	require.ErrorIs(t, err, ErrInvalid)
}

func TestVideoInfoOnlyUsesValidTracks(t *testing.T) {
	info, err := parseInfo(strings.NewReader(`{"streams":[{"codec_type":"audio","duration":"6"},{"codec_type":"video","duration":"5.25","width":1280,"height":720}],"format":{"duration":"6"}}`))
	require.NoError(t, err)
	require.Equal(t, 5.25, info.Seconds)
	info, err = parseInfo(strings.NewReader(`{"streams":[{"codec_type":"video","width":720,"height":1280}],"format":{"duration":4.5}}`))
	require.NoError(t, err)
	require.Equal(t, 4.5, info.Seconds)
	for _, bad := range []string{`{"streams":[{"codec_type":"audio","duration":"4"}]}`, `{"streams":[{"codec_type":"video","duration":"5","width":1,"height":2,"disposition":{"attached_pic":1}}]}`, `{}`, `{"streams":[{"codec_type":"video","width":640,"height":360,"duration":"1e100"}]}`, `{"streams":[{"codec_type":"video","width":640,"height":360,"duration":"30.1"}]}`} {
		_, err = parseInfo(strings.NewReader(bad))
		require.ErrorIs(t, err, ErrInvalid)
	}
}

func TestOSSPrivateUpload(t *testing.T) {
	l := &Library{ali: newOSSStore("example", "test-only-secret", "")}
	o := Owner{7, 51}
	ticket, err := l.NewUpload(o, "video/mp4", MaxBytes)
	require.NoError(t, err)
	u, err := url.Parse(ticket.URL)
	require.NoError(t, err)
	require.Equal(t, "aliaigc.oss-cn-beijing.aliyuncs.com", u.Host)
	require.Equal(t, "https", u.Scheme)
	require.NotContains(t, ticket.URL, "test-only-secret")
	require.Contains(t, u.Query().Get("x-oss-additional-headers"), "content-length")
	require.Equal(t, "/"+ossPrefix+"7/51/"+ticket.ID, u.Path)
	require.True(t, strings.HasPrefix(ticket.ID, "vid_oss_"))
	require.NotContains(t, ticket.Headers, "Content-Length")
	var overwrite string
	for k, v := range ticket.Headers {
		if strings.EqualFold(k, "x-oss-forbid-overwrite") {
			overwrite = v
		}
	}
	require.Equal(t, "true", overwrite)
	_, _, err = o.object(ticket.ID, time.Unix(ticket.Expires, 0))
	require.ErrorIs(t, err, ErrInvalid)
	for _, other := range []Owner{{8, 51}, {7, 52}} {
		key, _, err := other.object(ticket.ID, time.Now())
		require.NoError(t, err)
		require.NotEqual(t, u.Path, "/"+key)
	}
	_, err = l.Inspect(t.Context(), o, strings.Replace(ticket.ID, "vid_oss_", "vid_", 1))
	require.ErrorIs(t, err, ErrInvalid)
	_, err = (&Library{}).Inspect(t.Context(), o, ticket.ID)
	require.ErrorIs(t, err, ErrInvalid)
	_, err = l.ResolveReferences(t.Context(), o, make([]any, 11))
	require.ErrorIs(t, err, ErrInvalid)
}

func TestOSSContainer(t *testing.T) {
	atom := func(kind string, parts ...[]byte) []byte {
		b := append(make([]byte, 4), kind...)
		for _, part := range parts {
			b = append(b, part...)
		}
		be.PutUint32(b, uint32(len(b)))
		return b
	}
	tk := make([]byte, 84)
	be.PutUint16(tk[76:], 640)
	be.PutUint16(tk[80:], 360)
	md := make([]byte, 20)
	be.PutUint32(md[12:], 1000)
	be.PutUint32(md[16:], 5250)
	timing := make([]byte, 16)
	be.PutUint32(timing[4:], 1)
	be.PutUint32(timing[8:], 105)
	be.PutUint32(timing[12:], 50)
	movie := func() []byte {
		return atom("moov", atom("trak", atom("tkhd", tk), atom("mdia", atom("hdlr", make([]byte, 8), []byte("vide")), atom("mdhd", md), atom("minf", atom("stbl", atom("stts", timing))))))
	}
	media := atom("mdat", make([]byte, 2<<20))
	check := func(b []byte, webm, ok bool) {
		t.Helper()
		var bytesRead, calls int64
		v, err := inspectContainer(int64(len(b)), webm, func(i, n int64) ([]byte, error) { calls++; bytesRead += n; return b[i : i+n], nil })
		require.LessOrEqual(t, bytesRead, int64(maxMetadata))
		require.LessOrEqual(t, calls, int64(8))
		if !ok {
			require.ErrorIs(t, err, ErrInvalid)
			return
		}
		require.NoError(t, err)
		require.LessOrEqual(t, bytesRead, int64(65536))
		require.Equal(t, Video{Width: 640, Height: 360, Seconds: 5.25}, v)
	}
	check(append(movie(), media...), false, true)
	check(append(media, movie()...), false, true)
	check(movie(), false, false)
	be.PutUint32(md[16:], 500)
	check(append(movie(), media...), false, false)
	check(append(atom("moov", make([]byte, maxMetadata+1)), media...), false, false)
	web := []byte{0x1a, 0x45, 0xdf, 0xa3, 0x80, 0x18, 0x53, 0x80, 0x67, 0xff, 0x15, 0x49, 0xa9, 0x66, 0x8b, 0x44, 0x89, 0x88}
	web = be.AppendUint64(web, math.Float64bits(5250))
	web = append(web, 0x16, 0x54, 0xae, 0x6b, 0x8f, 0xae, 0x8d, 0x83, 0x81, 1, 0xe0, 0x88, 0xb0, 0x82, 2, 128, 0xba, 0x82, 1, 104, 0x1f, 0x43, 0xb6, 0x75, 0x81, 1)
	check(web, true, true)
	be.PutUint64(web[18:], math.Float64bits(math.NaN()))
	check(web, true, false)
	for i := range len(web) {
		check(web[:i], true, false)
		check(web[:i], false, false)
	}
}

func TestMediaDeliveryLinks(t *testing.T) {
	now := time.Now().Unix()
	a := model.MediaAsset{ID: "img_example.jpg", UserID: 2, Kind: "image", Provider: "oss", Expires: now + 70, State: "ready"}
	link, err := DeliveryURL(a, "preview")
	require.NoError(t, err)
	u, err := url.Parse(link)
	require.NoError(t, err)
	q := u.Query()
	sign := q.Get("sig")
	deadline := q.Get("until")
	require.True(t, ValidDelivery(a.ID, "preview", deadline, sign, now))
	require.False(t, ValidDelivery(a.ID, "model", deadline, sign, now))
	require.False(t, ValidDelivery(a.ID, "preview", deadline, sign, now+70))
	require.False(t, ValidDelivery("img_other.jpg", "preview", deadline, sign, now))
	temp := objectKey(a)
	a.GrantID = 4
	require.NotEqual(t, temp, objectKey(a))
	require.NotContains(t, objectKey(a), ossPrefix)
}

func TestMediaRejectsIncorrectFormats(t *testing.T) {
	for _, a := range []model.MediaAsset{
		{UserID: 3, Size: 15, Kind: "video", MIME: "image/jpeg"},
		{UserID: 3, Size: 15, Kind: "image", MIME: "image/svg+xml"},
		{UserID: 3, Size: 30000001, Kind: "image", MIME: "image/png"},
		{UserID: 3, Size: 15, Kind: "video", MIME: "video/webm"},
		{UserID: 3, Size: 15000001, Kind: "audio", MIME: "audio/wav"},
	} {
		_, err := NewAsset(&a, "tos")
		require.ErrorIs(t, err, ErrInvalid)
	}
}

func TestParseInlineImageDataURIAndOSSReadURL(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 16, 12))
	img.Set(0, 0, color.RGBA{R: 12, G: 34, B: 56, A: 255})
	var pngBuf, jpgBuf bytes.Buffer
	require.NoError(t, png.Encode(&pngBuf, img))
	require.NoError(t, jpeg.Encode(&jpgBuf, img, nil))

	pngURI := "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngBuf.Bytes())
	parsedPNG, err := ParseInlineImageDataURI(pngURI)
	require.NoError(t, err)
	require.Equal(t, "image/png", parsedPNG.MIME)
	require.Equal(t, "png", parsedPNG.Ext)
	require.Len(t, parsedPNG.SHA256, 64)
	require.True(t, strings.HasPrefix(parsedPNG.PlaceholderURL(), "https://inline-media.chaoxinyun.com/"))

	jpgURI := "data:image/jpg;base64,\n" + base64.StdEncoding.EncodeToString(jpgBuf.Bytes())
	parsedJPG, err := ParseInlineImageDataURI(jpgURI)
	require.NoError(t, err)
	require.Equal(t, "image/jpeg", parsedJPG.MIME)
	require.Equal(t, "jpg", parsedJPG.Ext)

	for _, bad := range []string{
		"",
		"https://example.com/a.png",
		"data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString([]byte("<svg/>")),
		"data:video/mp4;base64," + base64.StdEncoding.EncodeToString([]byte("0000ftyp")),
		"data:image/png;base64,not-valid-base64!!!",
		"data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(pngBuf.Bytes()),
	} {
		_, err = ParseInlineImageDataURI(bad)
		require.Error(t, err, "expected rejection for %q", bad)
	}

	store := newOSSStore("example-ak", "test-only-secret", "")
	readLink, err := store.readURL(t.Context(), "chaoxinyun/inline-ref-v1/2026-12-24/abc.png", time.Now().Add(30*time.Minute))
	require.NoError(t, err)
	parsedRead, err := url.Parse(readLink)
	require.NoError(t, err)
	require.Equal(t, "https", parsedRead.Scheme)
	require.Empty(t, parsedRead.Query().Get("x-oss-additional-headers"))
}
