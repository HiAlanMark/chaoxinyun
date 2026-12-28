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

	// HeaderAdminDebugGroup is the opt-in request header an administrator API key
	// must send (e.g. "X-CXY-Debug-Group: 1" or "true") to receive cxy_user_group
	// diagnostics showing the account user_group, token_group, and effective using_group.
	// Regular users never receive this field even if they send this header.
	HeaderAdminDebugGroup = "X-CXY-Debug-Group"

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

// AdminUserGroupDebugInfo is attached under "cxy_user_group" ONLY when a relay API
// endpoint is accessed via an administrator's API key with X-CXY-Debug-Group enabled.
type AdminUserGroupDebugInfo struct {
	UserGroup  string `json:"user_group"`
	UsingGroup string `json:"using_group"`
	TokenGroup string `json:"token_group,omitempty"`
}

// AdminUpstreamState collects upstream routing, error, and user-group diagnostics
// across retries, inner plugin-router dispatches, and protocol observation bridges
// for a single administrator API key request.
type AdminUpstreamState struct {
	mu           sync.Mutex
	wantUpstream bool
	wantGroup    bool
	involved     bool
	skipBody     bool
	secrets      []string
	info         AdminUpstreamDebugInfo
	groupInfo    AdminUserGroupDebugInfo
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

func consumeAdminDebugToggleHeader(c *gin.Context, headerName string) bool {
	if c == nil || c.Request == nil {
		return false
	}
	values := c.Request.Header.Values(headerName)
	if len(values) == 0 {
		return false
	}
	// Strip gateway-internal diagnostic toggle header so it never leaks to upstream vendors.
	c.Request.Header.Del(headerName)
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

func resolveContextGroupInfo(c *gin.Context) AdminUserGroupDebugInfo {
	userGroup := strings.TrimSpace(GetContextKeyString(c, constant.ContextKeyUserGroup))
	if userGroup == "" {
		userGroup = "default"
	}
	tokenGroup := strings.TrimSpace(GetContextKeyString(c, constant.ContextKeyTokenGroup))
	usingGroup := strings.TrimSpace(GetContextKeyString(c, constant.ContextKeyUsingGroup))
	if usingGroup == "" {
		if tokenGroup != "" {
			usingGroup = tokenGroup
		} else {
			usingGroup = userGroup
		}
	}
	return AdminUserGroupDebugInfo{
		UserGroup:  userGroup,
		UsingGroup: usingGroup,
		TokenGroup: tokenGroup,
	}
}

func (s *AdminUpstreamState) WantUpstream() bool {
	if s == nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.wantUpstream
}

func (s *AdminUpstreamState) WantGroup() bool {
	if s == nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.wantGroup
}

// IsAdminTokenRequest returns true strictly when the request is authenticated via an
// administrator's API key on a relay route AND explicitly opted into upstream diagnostics
// via the X-CXY-Debug-Upstream request header. Regular users and default admin requests
// without the header always return false.
func IsAdminTokenRequest(c *gin.Context) bool {
	if !isAdminRelayToken(c) {
		return false
	}
	state := GetAdminUpstreamState(c)
	return state != nil && state.WantUpstream()
}

// IsAdminGroupDebugRequest returns true strictly when the request is authenticated via an
// administrator's API key on a relay route AND explicitly opted into user-group diagnostics
// via the X-CXY-Debug-Group request header.
func IsAdminGroupDebugRequest(c *gin.Context) bool {
	if !isAdminRelayToken(c) {
		return false
	}
	state := GetAdminUpstreamState(c)
	return state != nil && state.WantGroup()
}

// InitAdminUpstreamDebug consumes both X-CXY-Debug-Upstream and X-CXY-Debug-Group headers
// (always stripping them from c.Request.Header) and, only when authenticated with an admin
// API key AND at least one diagnostic toggle is enabled, attaches or reuses a shared
// *AdminUpstreamState on both c and c.Request.Context().
func InitAdminUpstreamDebug(c *gin.Context) (*AdminUpstreamState, bool) {
	wantUpstream := consumeAdminDebugToggleHeader(c, HeaderAdminDebugUpstream)
	wantGroup := consumeAdminDebugToggleHeader(c, HeaderAdminDebugGroup)
	if !isAdminRelayToken(c) {
		return nil, false
	}
	if existing := GetAdminUpstreamState(c); existing != nil {
		existing.mu.Lock()
		if wantUpstream {
			existing.wantUpstream = true
		}
		if wantGroup {
			existing.wantGroup = true
		}
		if existing.groupInfo.UserGroup == "" {
			existing.groupInfo = resolveContextGroupInfo(c)
		}
		existing.mu.Unlock()
		c.Set(adminUpstreamGinKey, existing)
		return existing, false
	}
	if !wantUpstream && !wantGroup {
		return nil, false
	}
	state := &AdminUpstreamState{
		wantUpstream: wantUpstream,
		wantGroup:    wantGroup,
		groupInfo:    resolveContextGroupInfo(c),
	}
	c.Set(adminUpstreamGinKey, state)
	if c.Request != nil {
		c.Request = c.Request.WithContext(context.WithValue(c.Request.Context(), adminUpstreamCtxKey{}, state))
	}
	return state, true
}

// RecordAdminUsingGroup updates the effective using_group on the diagnostic state
// (for example when an "auto" token resolves to a concrete group during channel selection).
func RecordAdminUsingGroup(c *gin.Context, usingGroup string) {
	state := GetAdminUpstreamState(c)
	if state == nil {
		return
	}
	trimmed := strings.TrimSpace(usingGroup)
	if trimmed == "" {
		return
	}
	state.mu.Lock()
	defer state.mu.Unlock()
	if !state.wantGroup {
		return
	}
	state.groupInfo.UsingGroup = trimmed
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
	if state == nil || !state.WantUpstream() {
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
	if state == nil || !state.WantUpstream() {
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
	if state == nil || !state.WantUpstream() {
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
	if state == nil || !state.WantUpstream() {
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
	if state == nil || !state.WantUpstream() {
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

// Snapshot returns the finalized AdminUpstreamDebugInfo and AdminUserGroupDebugInfo
// to emit for the response, plus skipUpstreamBody indicating whether top-level
// cxy_upstream body injection is suppressed (e.g. on list endpoints).
func (s *AdminUpstreamState) Snapshot(httpStatus int) (*AdminUpstreamDebugInfo, bool, *AdminUserGroupDebugInfo) {
	if s == nil {
		return nil, false, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	var upstreamOut *AdminUpstreamDebugInfo
	skipUpstreamBody := false
	if s.wantUpstream {
		hasTarget := s.info.ChannelID > 0 || len(s.info.TriedChannels) > 0 || s.info.UpstreamTaskID != ""
		if s.involved || hasTarget {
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
			upstreamOut = &out
			skipUpstreamBody = s.skipBody && httpStatus < 400
		}
	}

	var groupOut *AdminUserGroupDebugInfo
	if s.wantGroup {
		g := s.groupInfo
		if g.UserGroup == "" {
			g.UserGroup = "default"
		}
		if g.UsingGroup == "" {
			g.UsingGroup = g.UserGroup
		}
		groupOut = &g
	}
	return upstreamOut, skipUpstreamBody, groupOut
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

// InjectAdminDebugJSON injects "cxy_upstream" and/or "cxy_user_group" into a top-level
// JSON object without reordering or reformatting any existing fields in body.
func InjectAdminDebugJSON(body []byte, upstreamInfo *AdminUpstreamDebugInfo, groupInfo *AdminUserGroupDebugInfo) ([]byte, bool) {
	if (upstreamInfo == nil && groupInfo == nil) || len(body) == 0 {
		return body, false
	}
	trimmed := strings.TrimSpace(string(body))
	if len(trimmed) < 2 || trimmed[0] != '{' || trimmed[len(trimmed)-1] != '}' {
		return body, false
	}
	if !gjson.ValidBytes(body) || !gjson.ParseBytes(body).IsObject() {
		return body, false
	}
	updated := body
	changed := false
	if upstreamInfo != nil && !gjson.GetBytes(updated, "cxy_upstream").Exists() {
		if encoded, err := Marshal(upstreamInfo); err == nil {
			if next, err := sjson.SetRawBytes(updated, "cxy_upstream", encoded); err == nil {
				updated = next
				changed = true
			}
		}
	}
	if groupInfo != nil && !gjson.GetBytes(updated, "cxy_user_group").Exists() {
		if encoded, err := Marshal(groupInfo); err == nil {
			if next, err := sjson.SetRawBytes(updated, "cxy_user_group", encoded); err == nil {
				updated = next
				changed = true
			}
		}
	}
	return updated, changed
}

// InjectAdminUpstreamJSON injects "cxy_upstream" into a top-level JSON object.
func InjectAdminUpstreamJSON(body []byte, info *AdminUpstreamDebugInfo) ([]byte, bool) {
	return InjectAdminDebugJSON(body, info, nil)
}
