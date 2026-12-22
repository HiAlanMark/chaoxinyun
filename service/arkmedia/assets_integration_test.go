package arkmedia

import (
	"bytes"
	"crypto/rand"
	"fmt"
	"image"
	"image/png"
	"io"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/require"
)

// Opt in only on an authorized host. All operations use a new random PNG
// fixture outside customer account paths. Never print signed URLs or headers.
func TestMediaLiveStores(t *testing.T) {
	if os.Getenv("CXY_MEDIA_LIVE_TEST") != "1" {
		t.Skip("live object store test not enabled")
	}
	var data bytes.Buffer
	require.NoError(t, png.Encode(&data, image.NewRGBA(image.Rect(0, 0, 9, 7))))
	client := http.Client{Timeout: 15 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
	for _, provider := range []string{"tos", "oss"} {
		t.Run(provider, func(t *testing.T) {
			for _, grant := range []int64{0, 1} {
				now := time.Now()
				var nonce [16]byte
				rand.Read(nonce[:])
				a := model.MediaAsset{ID: fmt.Sprintf("fixture_%x.png", nonce), UserID: 0, TokenID: 0, GrantID: grant, Kind: "image", MIME: "image/png", Provider: provider, Size: int64(data.Len()), Created: now.Unix(), Expires: now.Unix() + 3600}
				l := storeFor(a)
				require.NotNil(t, l)
				ticket, err := signAsset(l, a, now)
				require.NoError(t, err)
				req, err := http.NewRequestWithContext(t.Context(), "PUT", ticket.URL, bytes.NewReader(data.Bytes()))
				require.True(t, err == nil)
				for key, v := range ticket.Headers {
					req.Header.Set(key, v)
				}
				req.Header.Set("Origin", "https://chaoxinyun.com")
				res, err := client.Do(req)
				require.True(t, err == nil, "upload transport failed")
				res.Body.Close()
				require.Equal(t, 200, res.StatusCode)
				cleanup := func(x model.MediaAsset) {
					require.True(t, DeleteObject(t.Context(), x) == nil, "could not delete %s", objectKey(x))
					require.ErrorIs(t, verifyHeader(t.Context(), l, x), ErrMissing)
				}
				defer cleanup(a)
				require.Equal(t, "https://chaoxinyun.com", res.Header.Get("Access-Control-Allow-Origin"))
				require.NoError(t, verifyHeader(t.Context(), l, a))
				wrong := a
				wrong.Size++
				require.ErrorIs(t, verifyHeader(t.Context(), l, wrong), ErrInvalid)
				if grant == 0 {
					a.GrantID = 1
					require.True(t, CopyPaid(t.Context(), a) == nil, "server copy failed")
					defer cleanup(a)
				}
				require.NoError(t, verifyHeader(t.Context(), l, a))
				rd, err := ReadObject(t.Context(), a, 2, 6)
				require.NoError(t, err)
				part, err := io.ReadAll(rd)
				rd.Close()
				require.NoError(t, err)
				require.Equal(t, data.Bytes()[2:8], part)
			}
		})
	}
}
