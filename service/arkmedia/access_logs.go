package arkmedia

import (
	"bufio"
	"compress/gzip"
	"encoding/csv"
	"io"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/model"
)

const verificationAgent = "CXY-Media-Check/1"
const maxLogBytes = 128 << 20

var (
	logAsset   = regexp.MustCompile(`^(vid|img|aud)_(oss_)?[0-9]{10}_[0-9a-f]{32}\.(mp4|mov|webm|png|jpg|webp|wav|mp3)$`)
	logRequest = regexp.MustCompile(`^[a-zA-Z0-9._:+/=-]{1,160}$`)
	// Ignore the tail. OSS can add fields to the end of a record. Quoted
	// referers, requests and agents may contain whitespace or escaped quotes.
	ossField = regexp.MustCompile(`^(?:"((?:[^"\\]|\\.)*)"|\[([^\]]*)\]|([^"\[ \t][^ \t]*))(?:[ \t]+|$)`)
)

// Only retain successful reads from the application's own material paths.
// An ignored line has an empty request ID. Never log a raw provider record.
func parseMediaAccess(provider, line string) (model.MediaCloudRead, error) {
	var none model.MediaCloudRead
	var request, key, size, agent, stamp, layout string
	switch provider {
	case "oss":
		var f [17]string
		for i := range f {
			token := ossField.FindStringSubmatch(line)
			if token == nil {
				return none, ErrInvalid
			}
			f[i] = token[1] + token[2] + token[3]
			line = line[len(token[0]):]
		}
		if f[15] != ossBucket || f[14] != "GetObject" || !strings.HasPrefix(f[4], "GET ") || (f[5] != "200" && f[5] != "206") {
			return none, nil
		}
		request, key, size, agent, stamp, layout = f[11], f[16], f[6], f[9], f[3], "02/Jan/2006:15:04:05 -0700"
	case "tos":
		f, err := csv.NewReader(strings.NewReader(line)).Read()
		if err != nil || len(f) < 21 {
			return none, ErrInvalid
		}
		if f[2] != bucket || f[6] != "GetObject" || f[11] != "GET" || (f[12] != "200" && f[12] != "206") {
			return none, nil
		}
		request, key, size, agent, stamp, layout = f[3], f[1], f[15], f[20], f[0], time.RFC3339Nano
	default:
		return none, ErrInvalid
	}
	decoded, err := url.PathUnescape(key)
	if err != nil {
		return none, ErrInvalid
	}
	root := prefix
	if provider == "oss" {
		root = ossPrefix
	}
	tail, ok := strings.CutPrefix(decoded, root)
	if !ok {
		tail, ok = strings.CutPrefix(decoded, "chaoxinyun/library-paid-v1/")
	}
	if !ok {
		return none, nil
	}
	parts := strings.SplitN(tail, "/", 3)
	if len(parts) != 3 || !logAsset.MatchString(parts[2]) || strings.Contains(parts[2], "_oss_") != (provider == "oss") {
		return none, nil
	}
	uid, e1 := strconv.Atoi(parts[0])
	token, e2 := strconv.Atoi(parts[1])
	n, e3 := strconv.ParseInt(size, 10, 64)
	ts, e4 := time.Parse(layout, stamp)
	if uid < 1 || token < 0 || e1 != nil || e2 != nil || e3 != nil || e4 != nil || n < 0 || n > model.MediaGB || !logRequest.MatchString(request) || request == "-" {
		return none, ErrInvalid
	}
	return model.MediaCloudRead{Provider: provider, RequestID: request, Day: model.MediaDate(ts), Started: ts.Unix(), UserID: uid, AssetID: parts[2], Bytes: n, Verification: strings.Contains(agent, verificationAgent)}, nil
}

// Stream bounded batches. Committed rows are keyed by provider and request ID,
// so a failed read can retry from the beginning before checkpointing the file.
func scanAccessLog(src io.Reader, provider string, save func([]model.MediaCloudRead) error) (int64, error) {
	b := bufio.NewReader(src)
	var input io.Reader = b
	if magic, _ := b.Peek(2); len(magic) == 2 && magic[0] == 0x1f && magic[1] == 0x8b {
		zr, err := gzip.NewReader(b)
		if err != nil {
			return 0, err
		}
		defer zr.Close()
		input = zr
	}
	limited := &io.LimitedReader{R: input, N: maxLogBytes + 1}
	sc := bufio.NewScanner(limited)
	sc.Buffer(make([]byte, 64<<10), 1<<20)
	rows := make([]model.MediaCloudRead, 0, 200)
	var rejected int64
	for sc.Scan() {
		if len(sc.Bytes()) == 0 {
			continue
		}
		r, err := parseMediaAccess(provider, sc.Text())
		if err != nil {
			rejected++
			continue
		}
		if r.RequestID == "" {
			continue
		}
		rows = append(rows, r)
		if len(rows) == cap(rows) {
			if err := save(rows); err != nil {
				return rejected, err
			}
			rows = rows[:0]
		}
	}
	if err := sc.Err(); err != nil {
		return rejected, err
	}
	if limited.N == 0 {
		return rejected, ErrInvalid
	}
	if len(rows) > 0 {
		return rejected, save(rows)
	}
	return rejected, nil
}
