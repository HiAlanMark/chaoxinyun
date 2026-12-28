package common

import (
	"context"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/constant"
	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
	"github.com/tidwall/sjson"
)

const (
	// HeaderAdminDebugUpstream is the opt-in request header an administrator API key
	// must send (e.g. "X-CXY-Debug-Upstream: 1" or "true") to receive cxy_upstream
	// diagnostics. Regular users never receive upstream diagnostics even if they send
	// this header, and the header is always stripped before forwarding upstream.
	HeaderAdminDebugUpstream = "X-CXY-Debug-Upstream"

	adminUpstreamGinKey      = "admin_upstream_debug_state"
	adminUpstreamRelayTag    = "relay"
	adminUpstreamRouteTagKey = "route_tag"
	maxAdminUpstreamErrRunes = 512
)

type adminUpstreamCtxKey struct{}

var (
	adminBearerTokenPattern = regexp.MustCompile(`(?i)\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}`)
	adminSecretKeyPattern   = regexp.MustCompile(`\b(sk-[A-Za-z0-9_-]{8,}|cxy_[A-Za-z0-9_-]{8,})\b`)
)

// AdminUpstreamDebugInfo is attached under "cxy_upstream" ONLY when a relay API
// endpoint is accessed via an administrator's API key (RoleAdminUser / RoleRootUser).
// Regular users never receive this object or its HTTP headers.
type AdminUpstreamDebugInfo struct {
	Code           string `json:"code"`
	ChannelID      int    `json:"channel_id,omitempty"`
	ChannelName    string `json:"channel_name,omitempty"`
	ChannelType    int    `json:"channel_type,omitempty"`
	PassageID      int    `json:"passage_id,omitempty"`
	PassageName    string `json:"passage_name,omitempty"`
	Plugin         string `json:"plugin,omitempty"`
	OriginModel    string `json:"origin_model,omitempty"`
	UpstreamModel  string `json:"upstream_model,omitempty"`
	UpstreamHost   string `json:"upstream_host,omitempty"`
	UpstreamTaskID string `json:"upstream_task_id,omitempty"`
	TriedChannels  []int  `json:"tried_channels,omitempty"`
	UpstreamStatus int    `json:"upstream_status,omitempty"`
	UpstreamError  string `json:"upstream_error,omitempty"`
}

// AdminUpstreamState collects upstream routing and error diagnostics across
// retries, inner plugin-router dispatches, and protocol observation bridges
// for a single administrator API key request.
type AdminUpstreamState struct {
	mu       sync.Mutex
	involved bool
	skipBody bool
	secrets  []string
	info     AdminUpstreamDebugInfo
}

func isAdminRelayToken(c *gin.Context) bool {
	if c == nil || c.GetInt("token_id") <= 0 {
		return false
	}
	if c.GetString(adminUpstreamRouteTagKey) != adminUpstreamRelayTag {
		return false
	}
	return GetContextKeyInt(c, constant.ContextKeyTokenUserRole) >= RoleAdminUser
}

func consumeAdminDebugUpstreamHeader(c *gin.Context) bool {
	if c == nil || c.Request == nil {
		return false
	}
	values := c.Request.Header.Values(HeaderAdminDebugUpstream)
	if len(values) == 0 {
		return false
	}
	// Strip gateway-internal diagnostic toggle header so it never leaks to upstream vendors.
	c.Request.Header.Del(HeaderAdminDebugUpstream)
	if len(values) != 1 {
		return false
	}
	switch strings.ToLower(strings.TrimSpace(values[0])) {
	case "1", "true", "yes", "on":
		return true
	default:
		return false
	}
}

// IsAdminTokenRequest returns true strictly when the request is authenticated via an
// administrator's API key on a relay route AND explicitly opted into upstream diagnostics
// via the X-CXY-Debug-Upstream request header. Regular users and default admin requests
// without the header always return false.
func IsAdminTokenRequest(c *gin.Context) bool {
	return isAdminRelayToken(c) && GetAdminUpstreamState(c) != nil
}

// InitAdminUpstreamDebug consumes the X-CXY-Debug-Upstream header and, only when
// authenticated with an admin API key AND opted in, attaches or reuses a shared
// *AdminUpstreamState on both c and c.Request.Context().
func InitAdminUpstreamDebug(c *gin.Context) (*AdminUpstreamState, bool) {
	requested := consumeAdminDebugUpstreamHeader(c)
	if !isAdminRelayToken(c) {
		return nil, false
	}
	if existing := GetAdminUpstreamState(c); existing != nil {
		c.Set(adminUpstreamGinKey, existing)
		return existing, false
	}
	if !requested {
		return nil, false
	}
	state := &AdminUpstreamState{}
	c.Set(adminUpstreamGinKey, state)
	if c.Request != nil {
		c.Request = c.Request.WithContext(context.WithValue(c.Request.Context(), adminUpstreamCtxKey{}, state))
	}
	return state, true
}

func GetAdminUpstreamState(c *gin.Context) *AdminUpstreamState {
	if c == nil {
		return nil
	}
	if val, ok := c.Get(adminUpstreamGinKey); ok {
		if state, ok := val.(*AdminUpstreamState); ok && state != nil {
			return state
		}
	}
	if c.Request != nil {
		return GetAdminUpstreamStateFromContext(c.Request.Context())
	}
	return nil
}

func GetAdminUpstreamStateFromContext(ctx context.Context) *AdminUpstreamState {
	if ctx == nil {
		return nil
	}
	if ginCtx, ok := ctx.(*gin.Context); ok {
		return GetAdminUpstreamState(ginCtx)
	}
	if state, ok := ctx.Value(adminUpstreamCtxKey{}).(*AdminUpstreamState); ok {
		return state
	}
	return nil
}

// MarkAdminUpstreamInvolved marks the request as an upstream/task relay operation
// so even pre-channel failures (e.g. "no available channel") emit cxy_upstream.
func MarkAdminUpstreamInvolved(c *gin.Context, originModel, plugin string) {
	state := GetAdminUpstreamState(c)
	if state == nil {
		return
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	state.involved = true
	if trimmed := strings.TrimSpace(originModel); trimmed != "" && state.info.OriginModel == "" {
		state.info.OriginModel = trimmed
	}
	if trimmed := strings.TrimSpace(plugin); trimmed != "" && state.info.Plugin == "" {
		state.info.Plugin = trimmed
	}
}

// SetAdminUpstreamSkipBody disables top-level body injection (used by multi-task
// list endpoints where each task item carries its own per-item cxy_upstream, unless
// the list endpoint itself returns an error response).
func SetAdminUpstreamSkipBody(c *gin.Context, skip bool) {
	state := GetAdminUpstreamState(c)
	if state == nil {
		return
	}
	state.mu.Lock()
	state.skipBody = skip
	state.mu.Unlock()
}

// RecordAdminUpstreamSecret registers an upstream channel credential so diagnostic
// error snippets always redact it even if an upstream echoes it back.
func RecordAdminUpstreamSecret(ctx context.Context, secret string) {
	state := GetAdminUpstreamStateFromContext(ctx)
	if state == nil {
		return
	}
	trimmed := strings.TrimSpace(secret)
	if len(trimmed) < 6 {
		return
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	if !slices.Contains(state.secrets, trimmed) {
		state.secrets = append(state.secrets, trimmed)
	}
}

// RecordAdminUpstreamChannel records the currently selected or resolved upstream
// channel onto the request's diagnostic state and appends it to TriedChannels.
func RecordAdminUpstreamChannel(c *gin.Context, update AdminUpstreamDebugInfo) {
	state := GetAdminUpstreamState(c)
	if state == nil {
		return
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	state.involved = true
	if update.ChannelID > 0 {
		state.info.ChannelID = update.ChannelID
		state.info.Code = fmt.Sprintf("ch_%d", update.ChannelID)
		if !slices.Contains(state.info.TriedChannels, update.ChannelID) {
			state.info.TriedChannels = append(state.info.TriedChannels, update.ChannelID)
		}
		// Reset prior retry attempt's transient error when moving to a new channel;
		// task query paths pass update.UpstreamError directly below if failed.
		state.info.UpstreamStatus = 0
		state.info.UpstreamError = ""
	} else if update.Code != "" {
		state.info.Code = update.Code
	}
	if update.ChannelName != "" {
		state.info.ChannelName = update.ChannelName
	}
	if update.ChannelType > 0 {
		state.info.ChannelType = update.ChannelType
	}
	if update.PassageID > 0 {
		state.info.PassageID = update.PassageID
	}
	if update.PassageName != "" {
		state.info.PassageName = update.PassageName
	}
	if update.Plugin != "" {
		state.info.Plugin = update.Plugin
	}
	if update.OriginModel != "" {
		state.info.OriginModel = update.OriginModel
	}
	if update.UpstreamModel != "" {
		state.info.UpstreamModel = update.UpstreamModel
	}
	if update.UpstreamHost != "" {
		state.info.UpstreamHost = update.UpstreamHost
	}
	if update.UpstreamTaskID != "" {
		state.info.UpstreamTaskID = update.UpstreamTaskID
	}
	if update.UpstreamStatus > 0 {
		state.info.UpstreamStatus = update.UpstreamStatus
	}
	if update.UpstreamError != "" {
		state.info.UpstreamError = sanitizeAdminUpstreamTextLocked(update.UpstreamError, state.secrets)
	}
}

func RecordAdminUpstreamModel(c *gin.Context, originModel, upstreamModel string) {
	state := GetAdminUpstreamState(c)
	if state == nil {
		return
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	state.involved = true
	if trimmed := strings.TrimSpace(originModel); trimmed != "" {
		state.info.OriginModel = trimmed
	}
	if trimmed := strings.TrimSpace(upstreamModel); trimmed != "" {
		state.info.UpstreamModel = trimmed
	}
}

func RecordAdminUpstreamTaskID(c *gin.Context, upstreamTaskID string) {
	state := GetAdminUpstreamState(c)
	if state == nil {
		return
	}
	trimmed := strings.TrimSpace(upstreamTaskID)
	if trimmed == "" {
		return
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	state.involved = true
	state.info.UpstreamTaskID = trimmed
}

func RecordAdminUpstreamError(ctx context.Context, statusCode int, rawErr string) {
	state := GetAdminUpstreamStateFromContext(ctx)
	if state == nil {
		return
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	state.involved = true
	if statusCode > 0 && state.info.UpstreamStatus == 0 {
		state.info.UpstreamStatus = statusCode
	}
	cleaned := sanitizeAdminUpstreamTextLocked(rawErr, state.secrets)
	if cleaned == "" {
		return
	}
	// Prefer the most detailed upstream body/reason captured during the attempt
	// (e.g. RelayErrorHandler raw body before generic wrapper text replaces it).
	if state.info.UpstreamError == "" {
		state.info.UpstreamError = cleaned
	}
}

// Snapshot returns the finalized AdminUpstreamDebugInfo to emit for the response,
// plus skipBody indicating whether top-level JSON body injection is suppressed.
func (s *AdminUpstreamState) Snapshot(httpStatus int) (*AdminUpstreamDebugInfo, bool) {
	if s == nil {
		return nil, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	hasTarget := s.info.ChannelID > 0 || len(s.info.TriedChannels) > 0 || s.info.UpstreamTaskID != ""
	if !s.involved && !hasTarget {
		return nil, false
	}
	out := s.info
	if len(s.info.TriedChannels) > 0 {
		out.TriedChannels = append([]int(nil), s.info.TriedChannels...)
	}
	if out.Code == "" {
		if out.ChannelID > 0 {
			out.Code = fmt.Sprintf("ch_%d", out.ChannelID)
		} else {
			out.Code = "unrouted"
		}
	}
	if out.UpstreamModel == "" && out.OriginModel != "" && out.ChannelID > 0 {
		out.UpstreamModel = out.OriginModel
	}
	skipBody := s.skipBody && httpStatus < 400
	return &out, skipBody
}

// ExtractSafeUpstreamHost extracts only the hostname[:port] from a channel base URL,
// stripping any userinfo, path, query parameters, or fragments.
func ExtractSafeUpstreamHost(rawURL string) string {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return ""
	}
	if !strings.Contains(trimmed, "://") {
		trimmed = "https://" + trimmed
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed == nil {
		return ""
	}
	return strings.TrimSpace(parsed.Host)
}

// SanitizeAdminUpstreamText scrubs credentials (registered channel keys, Bearer/Basic
// headers, sk-* keys, URL query secrets/userinfo) while keeping upstream domain names,
// HTTP codes, and vendor error codes intact for admin troubleshooting.
func SanitizeAdminUpstreamText(raw string, secrets ...string) string {
	return sanitizeAdminUpstreamTextLocked(raw, secrets)
}

func sanitizeAdminUpstreamTextLocked(raw string, secrets []string) string {
	text := strings.TrimSpace(raw)
	if text == "" {
		return ""
	}
	for _, secret := range secrets {
		if len(secret) >= 6 {
			text = strings.ReplaceAll(text, secret, "***")
		}
	}
	// MaskSensitiveInfo with no upstreamURLs masks API keys, URL userinfo, and
	// URL query parameter values while leaving upstream hostnames readable.
	text = MaskSensitiveInfo(text)
	text = adminBearerTokenPattern.ReplaceAllString(text, "$1 ***")
	text = adminSecretKeyPattern.ReplaceAllString(text, "***")
	text = strings.Join(strings.Fields(text), " ")
	if utf8.RuneCountInString(text) > maxAdminUpstreamErrRunes {
		runes := []rune(text)
		text = string(runes[:maxAdminUpstreamErrRunes]) + "..."
	}
	return text
}

// InjectAdminUpstreamJSON injects "cxy_upstream" into a top-level JSON object
// without reordering or reformatting any existing fields in body.
func InjectAdminUpstreamJSON(body []byte, info *AdminUpstreamDebugInfo) ([]byte, bool) {
	if info == nil || len(body) == 0 {
		return body, false
	}
	trimmed := strings.TrimSpace(string(body))
	if len(trimmed) < 2 || trimmed[0] != '{' || trimmed[len(trimmed)-1] != '}' {
		return body, false
	}
	if !gjson.ValidBytes(body) || !gjson.ParseBytes(body).IsObject() {
		return body, false
	}
	if gjson.GetBytes(body, "cxy_upstream").Exists() {
		return body, false
	}
	encoded, err := Marshal(info)
	if err != nil {
		return body, false
	}
	updated, err := sjson.SetRawBytes(body, "cxy_upstream", encoded)
	if err != nil {
		return body, false
	}
	return updated, true
}
