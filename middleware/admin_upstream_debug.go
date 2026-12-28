package middleware

import (
	"bufio"
	"bytes"
	"net"
	"net/http"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
	"golang.org/x/net/http/httpguts"
)

const maxAdminUpstreamBufferedJSONBytes = 8 << 20 // 8 MiB

const (
	HeaderAdminDebugUpstream     = common.HeaderAdminDebugUpstream
	HeaderAdminUpstreamCode      = "X-CXY-Upstream-Code"
	HeaderAdminUpstreamChannelID = "X-CXY-Upstream-Channel-Id"
	HeaderAdminUpstreamPassageID = "X-CXY-Upstream-Passage-Id"
	HeaderAdminUpstreamPlugin    = "X-CXY-Upstream-Plugin"
	HeaderAdminUpstreamModel     = "X-CXY-Upstream-Model"
	HeaderAdminUpstreamHost      = "X-CXY-Upstream-Host"
)

type adminUpstreamWriterMode int

const (
	adminWriterUndecided adminUpstreamWriterMode = iota
	adminWriterBufferingJSON
	adminWriterStreaming
)

type adminUpstreamResponseWriter struct {
	gin.ResponseWriter
	state         *common.AdminUpstreamState
	mode          adminUpstreamWriterMode
	status        int
	statusWritten bool
	headersSynced bool
	buf           bytes.Buffer
}

func runWithAdminUpstreamDebug(c *gin.Context) {
	state, newlyCreated := common.InitAdminUpstreamDebug(c)
	if state == nil || !newlyCreated {
		c.Next()
		return
	}
	writer := &adminUpstreamResponseWriter{
		ResponseWriter: c.Writer,
		state:          state,
	}
	c.Writer = writer
	defer writer.finalize()
	c.Next()
}

func (w *adminUpstreamResponseWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

func (w *adminUpstreamResponseWriter) WriteHeader(code int) {
	if w.mode == adminWriterStreaming {
		w.syncUpstreamHeaders(code)
		w.ResponseWriter.WriteHeader(code)
		return
	}
	w.status = code
	w.statusWritten = true
}

func (w *adminUpstreamResponseWriter) WriteHeaderNow() {
	if w.mode == adminWriterUndecided {
		w.decideMode()
	}
	if w.mode == adminWriterBufferingJSON {
		return
	}
	status := w.effectiveStatus()
	w.syncUpstreamHeaders(status)
	if w.statusWritten {
		w.ResponseWriter.WriteHeader(status)
		w.statusWritten = false
	}
	w.ResponseWriter.WriteHeaderNow()
}

func (w *adminUpstreamResponseWriter) Write(data []byte) (int, error) {
	if w.mode == adminWriterUndecided {
		w.decideMode()
	}
	if w.mode == adminWriterBufferingJSON {
		if w.buf.Len()+len(data) > maxAdminUpstreamBufferedJSONBytes {
			// Spill oversized JSON bodies transparently into streaming mode.
			if err := w.switchToStreaming(); err != nil {
				return 0, err
			}
			return w.ResponseWriter.Write(data)
		}
		return w.buf.Write(data)
	}
	status := w.effectiveStatus()
	w.syncUpstreamHeaders(status)
	if w.statusWritten {
		w.ResponseWriter.WriteHeader(status)
		w.statusWritten = false
	}
	return w.ResponseWriter.Write(data)
}

func (w *adminUpstreamResponseWriter) WriteString(s string) (int, error) {
	return w.Write([]byte(s))
}

func (w *adminUpstreamResponseWriter) Flush() {
	if w.mode == adminWriterUndecided {
		w.decideMode()
	}
	if w.mode == adminWriterBufferingJSON {
		return
	}
	status := w.effectiveStatus()
	w.syncUpstreamHeaders(status)
	if w.statusWritten {
		w.ResponseWriter.WriteHeader(status)
		w.statusWritten = false
	}
	w.ResponseWriter.Flush()
}

func (w *adminUpstreamResponseWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	w.mode = adminWriterStreaming
	return w.ResponseWriter.Hijack()
}

func (w *adminUpstreamResponseWriter) Status() int {
	if w.status != 0 {
		return w.status
	}
	return w.ResponseWriter.Status()
}

func (w *adminUpstreamResponseWriter) Size() int {
	if w.mode == adminWriterBufferingJSON {
		return w.buf.Len()
	}
	return w.ResponseWriter.Size()
}

func (w *adminUpstreamResponseWriter) Written() bool {
	return w.ResponseWriter.Written() || w.statusWritten || w.buf.Len() > 0
}

func (w *adminUpstreamResponseWriter) effectiveStatus() int {
	if w.status != 0 {
		return w.status
	}
	if s := w.ResponseWriter.Status(); s != 0 {
		return s
	}
	return http.StatusOK
}

func (w *adminUpstreamResponseWriter) decideMode() {
	header := w.ResponseWriter.Header()
	encoding := strings.ToLower(strings.TrimSpace(header.Get("Content-Encoding")))
	if encoding != "" && encoding != "identity" {
		w.mode = adminWriterStreaming
		return
	}
	mediaType := strings.ToLower(strings.TrimSpace(strings.Split(header.Get("Content-Type"), ";")[0]))
	if mediaType == "application/json" || strings.HasSuffix(mediaType, "+json") {
		w.mode = adminWriterBufferingJSON
		return
	}
	w.mode = adminWriterStreaming
}

func (w *adminUpstreamResponseWriter) switchToStreaming() error {
	w.mode = adminWriterStreaming
	status := w.effectiveStatus()
	w.syncUpstreamHeaders(status)
	if w.statusWritten {
		w.ResponseWriter.WriteHeader(status)
		w.statusWritten = false
	}
	if w.buf.Len() > 0 {
		buffered := w.buf.Bytes()
		w.buf.Reset()
		_, err := w.ResponseWriter.Write(buffered)
		return err
	}
	return nil
}

func (w *adminUpstreamResponseWriter) syncUpstreamHeaders(status int) {
	if w.headersSynced || w.ResponseWriter.Written() {
		return
	}
	w.headersSynced = true
	info, _ := w.state.Snapshot(status)
	if info == nil {
		return
	}
	header := w.ResponseWriter.Header()
	setSafeASCIIHeader(header, HeaderAdminUpstreamCode, info.Code)
	if info.ChannelID > 0 {
		header.Set(HeaderAdminUpstreamChannelID, strconv.Itoa(info.ChannelID))
	}
	if info.PassageID > 0 {
		header.Set(HeaderAdminUpstreamPassageID, strconv.Itoa(info.PassageID))
	}
	setSafeASCIIHeader(header, HeaderAdminUpstreamPlugin, info.Plugin)
	setSafeASCIIHeader(header, HeaderAdminUpstreamModel, info.UpstreamModel)
	setSafeASCIIHeader(header, HeaderAdminUpstreamHost, info.UpstreamHost)
}

func (w *adminUpstreamResponseWriter) finalize() {
	if w.mode == adminWriterStreaming {
		return
	}
	if w.ResponseWriter.Written() && w.buf.Len() == 0 && !w.statusWritten {
		return
	}
	status := w.effectiveStatus()
	info, skipBody := w.state.Snapshot(status)
	w.syncUpstreamHeaders(status)

	body := w.buf.Bytes()
	if len(body) > 0 && info != nil && !skipBody {
		if enriched, ok := common.InjectAdminUpstreamJSON(body, info); ok {
			body = enriched
			if w.ResponseWriter.Header().Get("Content-Length") != "" {
				w.ResponseWriter.Header().Set("Content-Length", strconv.Itoa(len(body)))
			}
		}
	}
	if w.statusWritten || len(body) > 0 {
		w.ResponseWriter.WriteHeader(status)
		w.statusWritten = false
	}
	if len(body) > 0 {
		_, _ = w.ResponseWriter.Write(body)
		w.buf.Reset()
	}
}

func setSafeASCIIHeader(header http.Header, key, value string) {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return
	}
	for i := 0; i < len(trimmed); i++ {
		if trimmed[i] >= 0x80 {
			return
		}
	}
	if !httpguts.ValidHeaderFieldValue(trimmed) {
		return
	}
	header.Set(key, trimmed)
}
