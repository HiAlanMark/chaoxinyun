package arkmedia

import (
	"net/url"
	"strings"
	"testing"
	"time"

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
